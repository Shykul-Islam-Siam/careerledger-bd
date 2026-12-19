# CLAUDE.md

Guidance for working in this repository. User-facing setup instructions live in [README.md](README.md). Fuller documentation is in [docs/](docs/README.md): `getting-started/`, `architecture/`, `deployment/` and `planning/`. When you change behaviour described there, update the matching doc as well. This file covers how the code fits together.

## What this is

CareerLedger BD is a job-application tracker for Bangladesh job seekers. It is a **static site** on GitHub Pages, with no build step and no package manager. It has four parts:

| Part | Files | Runs where |
|---|---|---|
| Frontend (single-page app) | `index.html`, `assets/js/**`, `assets/css/*.css`, `assets/js/config.js` | Browser |
| Public job feed | `data/jobs.json`, written by `scripts/update_feeds.py` | GitHub Actions, daily |
| Accounts and personal data | `supabase/setup.sql` (tables, RLS, storage, RPC) | Supabase |
| Email reminders (optional) | `supabase/functions/send-reminders/*`, `supabase/reminders.sql` | Supabase Edge Function + pg_cron |

## Commands

```powershell
py -m http.server 8000                 # serve locally; open http://localhost:8000 (file:// does not work)
python scripts/update_feeds.py         # refresh data/jobs.json from bdgovtjobs.com (network required)
$env:CAREERLEDGER_FEED_OUTPUT="C:/tmp/jobs.json"; python scripts/update_feeds.py   # write the feed elsewhere
npx supabase functions deploy send-reminders --no-verify-jwt   # deploy the edge function
```

There are no tests, linters, or build tools. To check a change, run the site locally and click through it. You need a configured Supabase project for anything past the login screen.

## Deployment and branches

- Day-to-day work happens on `dev`; `main` is what gets published.
- `.github/workflows/deploy.yml`: every push to `main` uploads the whole repo root as the Pages artifact. Anything committed is public.
- `.github/workflows/refresh-circulars.yml`: runs daily at 00:15 UTC (06:15 Dhaka), on manual dispatch, and on pushes to `main` that touch the script or the workflow. It runs the script, commits `data/jobs.json` as `github-actions[bot]` with the message `chore: refresh job circular feeds`, and redeploys. Expect these bot commits on `main`, and pull before you push.

## Frontend (`assets/js/`, `assets/css/`)

Plain ES2020+ JavaScript with no framework, split into classic (non-module) scripts that share one global scope. Order matters (see the bottom of `index.html`): Supabase UMD from jsDelivr (pinned `@supabase/supabase-js@2.120.1`), `js/config.js` (sets `window.CAREERLEDGER_CONFIG`), `js/i18n/{en,bn}.js`, `js/core/{utils,i18n,theme,motion,pwa,empty-art}.js`, `js/data/{workspace,auth,legacy-import}.js`, `js/features/*.js`, then `js/main.js` (shell, `bindEvents`, `init`). Files before `main.js` only define state and functions. The file map is in [docs/architecture/overview.md](docs/architecture/overview.md#frontend-structure).

**Localisation.** English and Bengali. Never hard-code visible text: add a key to **both** `js/i18n/en.js` and `bn.js`, then use `data-i18n` / `data-i18n-attr` in HTML or `t('key', {param})` in JS (`tn()` for plurals, `tv('status', value)` for labels of stored values). Stored values (statuses, sectors, categories) stay in English; selects use `value=` with translated labels. Dates and numbers go through `fmtDate()` / `num()` (`en-GB` / `bn-BD`). `t()` and `tv()` take an optional last argument, a language code, for output that isn't the screen (the CSV export). Anything rendered from JS must re-render in `onLanguageChange()` (`main.js`); keep status messages as keys, not translated strings, if they persist on screen.

**Themes.** `tokens.css` defines every colour as a variable for `:root` (light) and `[data-theme="dark"]`. Use the variables (`--surface`, `--text`, `--accent`, `--danger` and so on), never fixed hex, except in the sidebar and exam banner (dark in both themes). The preference (`system`/`light`/`dark`) is in `localStorage` (`careerledger-theme`), applied by an inline `<head>` script before paint and by `js/core/theme.js`.

**Motion.** `js/core/motion.js` adds optional Web Animations (page reveal, count-up, bar growth, pop-ins). Every function is a no-op under `prefers-reduced-motion`; never put logic there that the app depends on.

**Installable app and offline.** `manifest.webmanifest` and `sw.js` sit at the repo root (the worker's scope must cover the site). `js/core/pwa.js` registers the worker and shows Settings' "Install app" button when the browser offers `beforeinstallprompt`. The worker is network first: online, every request goes to the network and the response is cached; offline, the cached copy is served. It only handles the site's own files and the pinned Supabase script, never Supabase API or GitHub calls. So the app also opens offline past the login, `workspace.js` keeps a copy of the vault in `localStorage` (`careerledger-offline`: `{userId, version, pending, data}`), written on load and around each save. `startSession()` opens that copy when the account can't be reached, and sends it on the next start if `pending` is set (through the normal version check, so a newer cloud version still raises the conflict dialog). `endSession()` removes it on sign-out.

**Rendering.** Every view is built from template strings and assigned with `innerHTML`. Any user or feed value in a template **must** go through `escapeHTML()`. Helpers `$` and `$$` wrap `querySelector` and `querySelectorAll`. Pages are `<section class="page" id="page-<name>">` elements, and `navigateTo(name)` switches between them (and calls `revealPage`). The page names are `overview`, `government`, `private`, `applications`, `exams`, `calendar`, `cv`, `analytics` and `settings`. Empty states use `emptyArt(name)` from `js/core/empty-art.js` (inline SVG coloured by `.ea-*` classes), and the feed shows skeleton placeholders while `feedState.status` is `loading`. `renderAll()` re-renders everything.

**Events.** `bindEvents()` wires up fixed elements by id. Dynamic buttons use one delegated `document` click handler keyed on `data-*` attributes: `data-save-job`, `data-apply-job`, `data-view-app`, `data-edit-app`, `data-edit-exam`, `data-show-more`, `data-download-cv`, `data-delete-cv`, `data-copy-suggestion`, `data-advance-app` (the one-tap next status, `nextStatus()` in `applications.js`), `data-cal-event` (calendar items, `kind:id`), and `data-run-search`, `data-save-search` and `data-remove-search` (saved searches in `jobs.js`). A new dynamic action needs a branch in that handler.

**State: the `vault`.** All of a user's data is one JSON object, stored as `workspaces.data` in Supabase:

```js
{ profile:{name,email,githubUsername}, privateJobs:[], savedJobs:[/*job ids*/], savedSearches:[{id,query,createdAt,lastSeen}], applications:[], exams:[], cvs:[],
  settings:{deadlineReminders, examReminders, emailReminders}, reminderSent:[/*keys*/] }
```

`defaultVault()` and `normalizeVault()` set the shape. When you add a field, give it a default in `defaultVault` so older rows still load. Each application may also carry `documents:{photo,signature,certificates,nid}` (booleans) and `fee:{amount,method,paid,paidOn}` (`method` is one of `FEE_METHODS`, stored in English). An application links to a feed job through `jobId`, and it also keeps its own copy of title, company and URL, because feed jobs drop out of `jobs.json` over time.

**Saving and sync (optimistic concurrency).** Never write to Supabase directly. Change `vault`, then call:
- `scheduleSave()`: debounced by 450 ms, for toggles and minor edits.
- `await forceSave()`: saves immediately, for form submits and before destructive or export actions. It returns `false` on failure.

Saves run one at a time through `saveChain`. `persistVault()` updates the row only `where version = workspaceVersion`. A DB trigger bumps `version` on every update. When zero rows come back, another device saved first, and `handleConflict()` asks the user which version to keep. `syncFromCloud()` pulls remote changes when the tab gains focus, when the browser comes back online, and every 2 minutes. It skips the pull while local changes are pending.

**Auth.** Supabase email and password. `onAuthStateChange` defers to `handleAuthChange` through `setTimeout`, because Supabase advises against awaiting its calls inside the callback. Password recovery is detected from `type=recovery` in the URL before the client reads it (`recoveryMode`). Account deletion removes the user's CV objects first, then calls the `delete_my_account()` RPC, and the workspace row goes with the cascade.

**CVs.** Stored in the private `cvs` bucket at `<user_id>/<cv_id>/<safe_name>`. The RLS policies depend on the first path segment being the user id. Files must be PDF, DOC or DOCX and at most 6 MB; `MAX_CV_BYTES` and the bucket's `file_size_limit` must agree. Legacy CVs may hold inline base64 in `cv.data` instead of `cv.path`.

**Legacy import.** An older browser-only version kept AES-GCM-encrypted accounts in IndexedDB (`careerledger-bd-v1`, PBKDF2 with 310k iterations). That code exists only to import old data. `mergeIntoWorkspace()` only adds records and never overwrites. Backup files use `format: 'careerledger-backup'` (plain, version 2) or `'careerledger-encrypted-backup'` (legacy).

**Job feed in the UI.** `loadPublicJobs()` fetches `data/jobs.json` and skips the cache. `allJobs()` returns the feed plus `vault.privateJobs` (user-added, with id prefix `local-`). `isGovernment()` treats a missing `sector` as Government. Lists show 30 jobs at a time (`FEED_PAGE_SIZE` / `feedLimit`).

**Other external calls.** The GitHub public REST API, without auth, for the CV-bullet repository review, so it is rate-limited.

## Feed script (`scripts/update_feeds.py`)

Standard library only (Python 3.10+ syntax). For each source category in `CATEGORIES` it tries the WordPress REST API (`/wp-json/wp/v2/posts`) first and falls back to paged category RSS. It stops paging once posts are older than `FETCH_MAX_AGE_DAYS` (180).

- `CATEGORIES` maps a source slug to `(sector, category)`. Bank, NGO and Pharma are their own source categories, but get `sector: "Private"`.
- Deadlines and position counts are pulled from free text with regexes that handle English and Bengali digits and month names (`find_deadline`, `to_iso_date`). If no deadline is found the field stays `null`. Never guess a date.
- Retention (`is_current`): keep a job if its deadline is at most 30 days past, or if it has no deadline and was posted at most 60 days ago.
- Jobs are deduplicated by `sourceUrl` and sorted newest first. Dates use Bangladesh time (UTC+6).
- Safety: if every category fails, or nothing survives filtering, the script raises an error and leaves the existing `jobs.json` alone.
- Output format: a header object, then one job per line. This keeps daily diffs small, so keep that layout. Each job has `id` (`feed-<slug>-<postId>`), `sector`, `category`, `title`, `company`, `publishedAt`, `deadline`, `positions`, `sourceUrl`, `source` and `sourceCategory`.

## Supabase

- `setup.sql` is idempotent and safe to re-run. It creates `public.workspaces` (`user_id` PK, `data jsonb`, `version`, `updated_at`), the version-bump trigger, RLS limiting each user to their own row, the `cvs` bucket with per-user folder policies, and the `delete_my_account()` security-definer RPC.
- `reminders.sql` creates `reminder_log` (RLS on with no policies, so only the service role can use it), turns on `pg_cron` and `pg_net`, stores the project URL and cron secret in Vault, and schedules a daily POST at 02:00 UTC (08:00 Dhaka).
- **Edge function** (Deno, TypeScript): `index.ts` handles the HTTP side. It checks the `x-cron-secret` header, reads workspaces where `data->settings->>emailReminders = 'true'`, skips users whose email is unconfirmed, sends through Resend and logs the sent keys. `?dry=1` returns what would be sent without sending or logging anything. `reminders.ts` holds only pure logic (`dueReminders`, `renderEmail`, `dhakaToday`), with no Deno or network calls. Keep it that way so it stays testable.
- `config.toml` sets `verify_jwt = false` for `send-reminders`, because cron calls it with the shared secret, not a user JWT.

## Things that must stay in sync

- **Status values.** Application statuses (`Pending`, `Applied`, `Admit card`, `Exam completed`, `Interview`, `Selected`, `Failed`, `Withdrawn`, `Draft`) are listed in `APPLICATION_STATUSES` (`js/features/applications.js`), `statusPill`, `renderAnalytics` and `CLOSED_APPLICATION` in `reminders.ts`. Exam statuses are listed in `EXAM_STATUSES` (`js/features/exams.js`) and `FINISHED_EXAM`. Each status also needs a `status.<value>` label in both dictionaries.
- **Two reminder systems that behave differently.** Browser reminders (`checkReminders` in `js/features/reminders.js`) cover government jobs that are saved or tracked, with deadlines 0–3 days away, and exams 0–1 days away. They are deduplicated with `vault.reminderSent` keys (`gov-deadline:…` and `exam:…`). Email reminders (`dueReminders`) cover all tracked applications that aren't closed (3-day window) and exams that aren't finished (1-day window). They are deduplicated in `reminder_log` with `email-deadline:…` and `email-exam:…` keys.
- **Vault field names.** The edge function reads `vault.applications[].{id,title,company,deadline,status}`, `vault.exams[].{id,title,date,time,centre,room,seat,roll,status}` and `vault.profile.name`. Renaming any of these breaks emails.
- **Service worker cache list.** `SHELL` in `sw.js` lists every file the app loads, so the first offline open works. Add new files under `assets/` there, and bump `CACHE_VERSION` when you remove one. A new pinned Supabase version must change both `index.html` and `SUPABASE_JS` in `sw.js`.
- **CV limits.** `MAX_CV_BYTES` and the accepted extensions in `js/features/cv.js` must match the bucket's `file_size_limit` and `allowed_mime_types` in `setup.sql`.

## Security and privacy rules

- `assets/js/config.js` holds only the Supabase URL and the **anon/publishable** key, which is safe to publish. Never commit the `service_role` key, the Resend key, the cron secret, CVs, backups or personal records. The whole repo is deployed publicly.
- Data is not end-to-end encrypted. Access control relies entirely on the RLS policies in `setup.sql`, so be careful when changing them.
- The app has no analytics. It talks only to Supabase, jsDelivr and the GitHub API. Don't add third-party services without good reason.

## Style

- Match the existing compact style: dense one-line handlers in the JS, and minified-style CSS (one rule per line) using the variables from `tokens.css`. The old names (`--teal`, `--ink` and so on) remain as aliases. Bengali text uses the self-hosted `CareerLedger Bengali` face (Noto Sans Bengali, `assets/fonts/`, OFL licence) first in `--font-sans`, limited by `unicode-range` so Latin keeps the system font. Give font sizes in `rem` (16px = 1rem), never `px`: `html` in `base.css` sets the root size to 100% up to 1280px wide, growing to 120% at 2560px, so text scales with the screen.
- English text uses British spelling ("organisation", "centre"). Bengali text goes in `bn.js`; keep both dictionaries complete.
- Commit messages follow conventional prefixes (`feat:`, `chore:` and so on).
