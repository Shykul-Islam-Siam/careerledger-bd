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
│ Browser: index.html + assets/app.js                             │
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

1. The browser loads `index.html`, then three scripts in order: the Supabase JS library from jsDelivr (pinned to version 2.120.1), `assets/config.js`, then `assets/app.js`.
2. `init()` creates the Supabase client. If `config.js` still has placeholder values, it shows an error and turns off the login forms.
3. If a saved session exists, Supabase restores it. `startSession()` then loads the user's row from `workspaces`, or creates one on first login.
4. `launchApp()` shows the app and fetches `data/jobs.json`. It renders every page, checks for due reminders, and runs the GitHub review if a username is saved.
5. From then on, changes save to Supabase automatically, and other devices' changes are pulled in. See [Sync and saving](sync-and-saving.md).

## Frontend structure

Everything is in `assets/app.js`, in this order:

| Section | Main functions |
|---|---|
| Helpers | `$`, `$$`, `escapeHTML`, `fmtDate`, `daysUntil`, `todayISO` |
| Auth screen | `register`, `login`, `requestPasswordReset`, `setNewPassword`, `handleAuthChange` |
| Cloud workspace | `startSession`, `persistVault`, `scheduleSave`, `forceSave`, `syncFromCloud`, `handleConflict` |
| Job feed | `loadPublicJobs`, `renderJobFeed`, `jobCard`, `governmentJobRow` |
| Pages | `renderOverview`, `renderApplications`, `renderExams`, `renderCVs`, `renderAnalytics`, `navigateTo` |
| Forms | `applicationModal`, `examModal`, `privateJobModal` |
| CVs and GitHub | `uploadCV`, `downloadCV`, `deleteCV`, `reviewGitHubUsername` |
| Reminders | `checkReminders`, `enableNotifications` |
| Backup and legacy import | `exportBackup`, `importBackup`, `mergeIntoWorkspace`, `importLegacyLocal` |
| Wiring | `bindEvents`, `init` |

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

- The anon/publishable key in `config.js` is public by design. Access control comes from **row level security** in `setup.sql`: each signed-in user can read and change only their own `workspaces` row and their own folder in the `cvs` bucket.
- Data is **not** end-to-end encrypted. Whoever owns the Supabase project can see it in the dashboard.
- The edge function uses the service role key, which Supabase provides only inside the function. It accepts a call only when the request carries the shared `CRON_SECRET`.
- The whole repository is published to GitHub Pages, so secrets and personal data must never be committed.

## Further reading

- [Data model](data-model.md)
- [Sync and saving](sync-and-saving.md)
- [Job feed](job-feed.md)
- [Reminders](reminders.md)
