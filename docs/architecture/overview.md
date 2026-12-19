# Architecture overview

CareerLedger BD is a static website with a hosted backend. Nothing runs on a server you manage. GitHub hosts the code and the public job feed, and Supabase hosts the accounts and each person's own data.

```
                        ┌──────────────────────────────┐
  bdgovtjobs.com ──────▶│ GitHub Actions (daily)       │
  (WordPress REST/RSS)  │ scripts/update_feeds.py      │
                        │ → commits data/jobs.json     │
                        │ → redeploys GitHub Pages     │
                        └──────────────┬───────────────┘
                                       │ static files
                                       ▼
┌─────────────────────────────────────────────────────────────────┐
│ Browser: index.html + assets/js/*.js                            │
│  • fetches data/jobs.json (public circulars)                    │
│  • signs in, reads/writes the user's workspace ─────────────┐   │
│  • uploads/downloads CVs ───────────────────────────────┐   │   │
│  • optional: GitHub public API for repository review    │   │   │
└─────────────────────────────────────────────────────────┼───┼───┘
                                                          ▼   ▼
                        ┌──────────────────────────────────────────┐
                        │ Supabase                                 │
                        │  Auth (email + password)                 │
                        │  Postgres: workspaces, reminder_log      │
                        │  Storage: private "cvs" bucket           │
                        │  pg_cron (08:00 Dhaka) ──▶ Edge Function │
                        │                 send-reminders ──▶ Resend│──▶ email
                        └──────────────────────────────────────────┘
```

## Components

| Component | Technology | Source |
|---|---|---|
| Web app | Plain HTML, CSS and JavaScript, with no framework or build step | `index.html`, `assets/` |
| Hosting | GitHub Pages, deployed by GitHub Actions | `.github/workflows/deploy.yml` |
| Public job feed | A Python 3 script (standard library only) run by a daily Action | `scripts/update_feeds.py`, `.github/workflows/refresh-circulars.yml` |
| Accounts | Supabase Auth | configured in the Supabase dashboard |
| Personal data | Supabase Postgres with row level security | `supabase/setup.sql` |
| CV files | Supabase Storage, private bucket | `supabase/setup.sql` |
| Email reminders | A Supabase Edge Function (Deno, TypeScript), pg_cron and Resend | `supabase/functions/send-reminders/`, `supabase/reminders.sql` |

## What happens on a page load

1. The browser loads `index.html`. A small inline script in `<head>` applies the saved theme and language before anything paints. Then the scripts load in order: the Supabase JS library from jsDelivr (pinned to version 2.120.1), `assets/js/config.js`, the translation dictionaries, and the app scripts, ending with `assets/js/main.js`.
2. `init()` applies translations, then creates the Supabase client. If `config.js` still has placeholder values, it shows an error and turns off the login forms.
3. If a saved session exists, Supabase restores it. `startSession()` then loads the user's row from `workspaces`, or creates one on first login.
4. `launchApp()` shows the app and fetches `data/jobs.json`. It renders every page, checks for due reminders, and runs the GitHub review if a username is saved.
5. From then on, changes save to Supabase automatically, and other devices' changes are pulled in. See [Sync and saving](sync-and-saving.md).
6. `init()` also registers the service worker (`sw.js`), which caches the site's files for the installed app and offline use. See [Installable app and offline](#installable-app-and-offline).

## Frontend structure

There is still no build step. The code is split into plain (non-module) scripts that share one global scope, so the order of the `<script>` tags in `index.html` matters: later files may call functions from earlier ones, and `main.js` goes last.

| File | Contents |
|---|---|
| `assets/js/config.js` | Supabase URL and anon key (`window.CAREERLEDGER_CONFIG`) |
| `assets/js/i18n/en.js`, `bn.js` | Translation dictionaries (English is the fallback) |
| `assets/js/core/utils.js` | `$`, `$$`, `escapeHTML`, `daysUntil`, `todayISO`, `debounce`, `downloadBlob` |
| `assets/js/core/i18n.js` | `t`, `tn`, `tv`, `fmtDate`, `num`, `applyTranslations`, `setLanguage` |
| `assets/js/core/theme.js` | `applyTheme`, `setTheme`, `toggleTheme` |
| `assets/js/core/motion.js` | Optional animations: `revealPage`, `countUp`, `popIn`, `pulse` |
| `assets/js/core/pwa.js` | `registerServiceWorker`, the "Install app" button (`installApp`) |
| `assets/js/core/empty-art.js` | `emptyArt(name)`: inline SVG illustrations for empty states |
| `assets/js/data/workspace.js` | Supabase client, `vault`, `defaultVault`, `persistVault`, `scheduleSave`, `forceSave`, `syncFromCloud`, conflicts, the offline copy (`rememberOffline`, `readOffline`) |
| `assets/js/data/auth.js` | `register`, `login`, `requestPasswordReset`, `setNewPassword`, `handleAuthChange`, `startSession`, `logout` |
| `assets/js/data/legacy-import.js` | Old IndexedDB accounts, `importBackup`, `mergeIntoWorkspace` |
| `assets/js/features/jobs.js` | `loadPublicJobs`, `renderJobFeed`, `jobCard`, `governmentJobRow`, `privateJobModal`, saved searches (`renderSavedSearches`, `matchesQuery`), skeleton placeholders |
| `assets/js/features/dashboard.js` | `renderOverview`, `renderAnalytics`, `exportModal` and `exportStats(lang)` (CSV in English or Bengali) |
| `assets/js/features/applications.js` | `APPLICATION_STATUSES`, `statusPill`, `nextStatus`, `advanceApplication`, `renderApplications`, `applicationModal`, the document checklist and fee (`DOC_ITEMS`, `FEE_METHODS`, `readiness`) |
| `assets/js/features/calendar.js` | `renderCalendar` (month grid and list), `calendarEvents`, `.ics` export (`buildICS`, `exportICS`) |
| `assets/js/features/exams.js` | `EXAM_STATUSES`, `renderExams`, the next-exam countdown (`countdownHTML`, `updateCountdown`), `examModal` |
| `assets/js/features/cv.js` | `uploadCV`, `downloadCV`, `deleteCV`, `reviewGitHubUsername` |
| `assets/js/features/reminders.js` | `checkReminders`, `enableNotifications` |
| `assets/js/features/settings.js` | `saveProfile`, `exportBackup`, `deleteAccount` |
| `assets/js/main.js` | `navigateTo`, `renderAll`, `modal`, `showAppAlert`, `bindEvents`, `init` |
| `sw.js`, `manifest.webmanifest` (repo root) | Service worker and web app manifest; icons are in `assets/img/` |

Styles are in `assets/css/`. `tokens.css` defines every colour as a CSS variable for the light and dark themes. `base`, `auth`, `layout`, `components`, `pages` and `responsive` hold the original styles. `preferences.css` styles the theme and language switches, and `polish.css` holds focus, hover and motion refinements.

### Languages

Visible text comes from the dictionaries. In `index.html`, `data-i18n="key"` sets an element's text, `data-i18n-html` sets markup (dictionary text only), and `data-i18n-attr="placeholder:key"` sets attributes. In JavaScript, `t('key', {name})` fills `{name}` placeholders, `tn()` picks the singular or plural form, and `tv('status', value)` gives the label for a stored value. Stored data (statuses, sectors, categories, the CV bullet text) stays in English, so the data and the email function don't depend on the language. Dates and numbers use `en-GB` or `bn-BD`. Switching language re-renders the pages (`onLanguageChange` in `main.js`). The choice is saved in `localStorage` as `careerledger-lang`. To add a key, add it to `en.js` and `bn.js`.

### Text size

Bengali characters use Noto Sans Bengali from `assets/fonts/` (variable weight 400–800, about 105 KB, SIL Open Font License in `assets/fonts/OFL.txt`). Its `@font-face` in `tokens.css` has a `unicode-range` covering Bengali only, so Latin text stays on the system font and the file is fetched only when Bengali is on screen; the `<head>` script preloads it when the saved language is Bengali.

Every font size in `assets/css/` is in `rem`. The root size in `base.css` is `clamp(100%, 80% + .25vw, 120%)`: the browser default (16px) on phones, tablets and laptops up to 1280px wide, then growing with the window to 120% (19.2px) at 2560px. It also follows the browser's own text-size setting. Spacing and widths stay in `px`, so only text grows.

### Themes

`<html data-theme="light|dark">` selects the colours in `tokens.css`. The preference (`system`, `light` or `dark`) is saved in `localStorage` as `careerledger-theme`; `system` follows the device. Use the variables (`--surface`, `--text`, `--accent` and so on) for any new colour, never a fixed hex value, except in the sidebar and exam banner, which are dark in both themes.

### Installable app and offline

`manifest.webmanifest` names the app and its icons (`assets/img/icon-*.png`, `apple-touch-icon.png`), so phones and desktop browsers can install it. `sw.js` is the service worker. It is **network first**: when online, every request goes to the network as usual, so a new deploy shows up straight away, and the response is also stored in the cache. When offline, the cached copy is served. On install it caches the whole app (the `SHELL` list), `data/jobs.json` and the pinned Supabase script. It never handles Supabase API requests or the GitHub API, so no personal data goes into that cache.

To open past the login without a connection, the app keeps a copy of the workspace in `localStorage` (`careerledger-offline`), updated on each load and save. If the account can't be reached at start-up, `startSession()` opens that copy and the sidebar says "Offline — showing this device's copy". Changes made offline are marked `pending` and saved when the connection returns, or on the next start, through the usual version check. The copy is deleted on sign-out. Logging in for the first time still needs a connection.

All pages are in `index.html` as `<section class="page" id="page-…">` elements, and `navigateTo()` shows one at a time. Content is built from template strings and set with `innerHTML`. That's why every value from users or the feed must pass through `escapeHTML()`.

Buttons inside lists (track, save, edit, download and so on) carry `data-*` attributes. One click handler on `document` dispatches them, so a new kind of list button needs a branch there.

## External services

| Service | Used for | Called from |
|---|---|---|
| Supabase | Login, data, CV files | Browser, edge function |
| jsDelivr | Serving the Supabase JS library | Browser |
| GitHub REST API | Optional public repository review on the CV page (no login, rate-limited) | Browser |
| bdgovtjobs.com | Source of public circulars | GitHub Actions |
| Resend | Sending reminder emails | Edge function |

The app has no analytics or tracking.

## Security model

- The anon/publishable key in `assets/js/config.js` is public by design. Access control comes from **row level security** in `setup.sql`: each signed-in user can read and change only their own `workspaces` row and their own folder in the `cvs` bucket.
- Data is **not** end-to-end encrypted. Whoever owns the Supabase project can see it in the dashboard.
- The edge function uses the service role key, which Supabase provides only inside the function. It accepts a call only when the request carries the shared `CRON_SECRET`.
- The whole repository is published to GitHub Pages, so secrets and personal data must never be committed.

## Further reading

- [Data model](data-model.md)
- [Sync and saving](sync-and-saving.md)
- [Job feed](job-feed.md)
- [Reminders](reminders.md)
