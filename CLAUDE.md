# CLAUDE.md

Guidance for working in this repository. User-facing setup instructions live in [README.md](README.md). Fuller documentation is in [docs/](docs/README.md): `getting-started/`, `architecture/`, `deployment/` and `planning/`. When you change behaviour described there, update the matching doc as well. This file covers how the code fits together.

## What this is

CareerLedger BD is a job-application tracker for Bangladesh job seekers. It is a **static site** on GitHub Pages, with no build step and no package manager. It has four parts:

| Part | Files | Runs where |
|---|---|---|
| Frontend (single-page app) | `index.html`, `assets/app.js`, `assets/styles.css`, `assets/config.js` | Browser |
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

## Frontend (`assets/app.js`)

Plain ES2020+ JavaScript in one file, with no framework or modules. It loads in this order (see the bottom of `index.html`): Supabase UMD from jsDelivr (pinned `@supabase/supabase-js@2.120.1`), then `config.js` (sets `window.CAREERLEDGER_CONFIG`), then `app.js`.

**Rendering.** Every view is built from template strings and assigned with `innerHTML`. Any user or feed value in a template **must** go through `escapeHTML()`. Helpers `$` and `$$` wrap `querySelector` and `querySelectorAll`. Pages are `<section class="page" id="page-<name>">` elements, and `navigateTo(name)` switches between them. The page names are `overview`, `government`, `private`, `applications`, `exams`, `cv`, `analytics` and `settings`. `renderAll()` re-renders everything.

**Events.** `bindEvents()` wires up fixed elements by id. Dynamic buttons use one delegated `document` click handler keyed on `data-*` attributes: `data-save-job`, `data-apply-job`, `data-view-app`, `data-edit-app`, `data-edit-exam`, `data-show-more`, `data-download-cv`, `data-delete-cv` and `data-copy-suggestion`. A new dynamic action needs a branch in that handler.

**State: the `vault`.** All of a user's data is one JSON object, stored as `workspaces.data` in Supabase:

```js
{ profile:{name,email,githubUsername}, privateJobs:[], savedJobs:[/*job ids*/], applications:[], exams:[], cvs:[],
  settings:{deadlineReminders, examReminders, emailReminders}, reminderSent:[/*keys*/] }
```

`defaultVault()` and `normalizeVault()` set the shape. When you add a field, give it a default in `defaultVault` so older rows still load. An application links to a feed job through `jobId`, and it also keeps its own copy of title, company and URL, because feed jobs drop out of `jobs.json` over time.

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

- **Status values.** Application statuses (`Pending`, `Applied`, `Admit card`, `Exam completed`, `Interview`, `Selected`, `Failed`, `Withdrawn`, `Draft`) are listed in `applicationModal`, `statusPill`, `renderAnalytics` and `CLOSED_APPLICATION` in `reminders.ts`. Exam statuses are listed in `examModal` and `FINISHED_EXAM`.
- **Two reminder systems that behave differently.** Browser reminders (`checkReminders` in `app.js`) cover government jobs that are saved or tracked, with deadlines 0–3 days away, and exams 0–1 days away. They are deduplicated with `vault.reminderSent` keys (`gov-deadline:…` and `exam:…`). Email reminders (`dueReminders`) cover all tracked applications that aren't closed (3-day window) and exams that aren't finished (1-day window). They are deduplicated in `reminder_log` with `email-deadline:…` and `email-exam:…` keys.
- **Vault field names.** The edge function reads `vault.applications[].{id,title,company,deadline,status}`, `vault.exams[].{id,title,date,time,centre,room,seat,roll,status}` and `vault.profile.name`. Renaming any of these breaks emails.
- **CV limits.** `MAX_CV_BYTES` and the accepted extensions in `app.js` must match the bucket's `file_size_limit` and `allowed_mime_types` in `setup.sql`.

## Security and privacy rules

- `assets/config.js` holds only the Supabase URL and the **anon/publishable** key, which is safe to publish. Never commit the `service_role` key, the Resend key, the cron secret, CVs, backups or personal records. The whole repo is deployed publicly.
- Data is not end-to-end encrypted. Access control relies entirely on the RLS policies in `setup.sql`, so be careful when changing them.
- The app has no analytics. It talks only to Supabase, jsDelivr and the GitHub API. Don't add third-party services without good reason.

## Style

- Match the existing compact style. `app.js` has many dense one-line handlers, and `styles.css` is minified-style with CSS custom properties in `:root` (`--teal`, `--ink` and so on).
- User-facing text uses British spelling ("organisation", "centre") and `en-GB` date formatting.
- Commit messages follow conventional prefixes (`feat:`, `chore:` and so on).
