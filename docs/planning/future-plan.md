# Future plan

> **Draft: these are suggestions, not decisions.** They come from reviewing the current code and its known limitations. Reorder, delete or add items to match where you want the project to go.

Each item has a rough size: **S** takes an hour or two, **M** a day or so, **L** several days.

## Priority 1: reliability

| Item | Why | Size |
|---|---|---|
| **Tests for the feed parser.** Add a `tests/` folder with sample English and Bengali post text and expected deadlines. Run it in the refresh workflow before writing `jobs.json`. | Deadline parsing is the part most likely to break silently when the source site changes its wording. | M |
| **Tests for `reminders.ts`.** Run with `deno test`. | The file is already pure functions, so it's easy to test, and a bug here sends wrong emails. | S |
| **Feed health alert.** Fail the workflow, or open an issue, if the job count drops sharply from the previous run. | Today a partial failure just produces a smaller feed. | S |
| **One list of statuses.** The app now defines them once (`APPLICATION_STATUSES` in `features/applications.js`, `EXAM_STATUSES` in `features/exams.js`), but `renderAnalytics` and `statusPill` still keep their own lists, and note the matching lists in `reminders.ts`. | A status added in one place but not another causes wrong reminders and analytics. | S |
| **Same rules for both reminder systems.** Decide whether browser reminders should also cover private jobs, and skip closed applications, as email does. | The two systems behave differently today (see [Reminders](../architecture/reminders.md)). | S |

## Priority 2: user experience

| Item | Why | Size |
|---|---|---|
| **Saved searches in the email reminder.** The morning email could list new circulars matching each saved search; the edge function would need to read `data/jobs.json` from the site. | Users hear about matching circulars without opening the site. | M |
| **Push notifications.** The site already installs and opens offline (service worker and manifest). Add Web Push so reminders arrive when it is closed; this needs VAPID keys and a sender, for example in the reminder edge function. | Most users are on phones, and browser reminders only work while the tab is open. | M |
| **Merge per record instead of all-or-nothing.** On a conflict, merge applications and exams by `id` and `updatedAt`, and ask only when the same record changed on both devices. | Today any two edits on two devices count as a conflict. | M |
| **Filter by deadline window.** For example "closing this week", plus a filter for the Bank, NGO and Pharma groups on the Private page. | Makes the feed easier to scan. | S |
| **Edit and delete private jobs.** Today they can only be added. | A missing basic action. | S |
| **Delete applications and exams**, with confirmation. Today they can only be edited. | A missing basic action; mistakes stay in the statistics. | S |
| **Calendar export (.ics)** for deadlines and exams. | Lets users use their phone's calendar reminders. | S |

## Priority 3: more sources and features

| Item | Why | Size |
|---|---|---|
| **More feed sources**, such as official sites like Teletalk-hosted portals or BPSC, or other aggregators, each in its own fetcher. | One source is a single point of failure. | M–L |
| **Read the deadline from the full article page** when the post text has none. | Fewer "Deadline not listed" entries. | M |
| **GitHub sign-in or a token** for the repository review. | Avoids the public API's limit of 60 requests an hour. | S |
| **More statistics**, such as success rate by sector and category, and time from application to result. | Turns the stats page into something the user can learn from. | M |
| **Shared read-only link** for a mentor or family member to see progress. | Requested often in trackers like this. | M |

## Housekeeping

| Item | Size |
|---|---|
| Rewrite `data/jobs.json` once in the one-job-per-line format by running the refresh. The committed file still uses the older pretty-printed layout. | S |
| Merge `PUBLISH-WINDOWS.md` into [deployment/github-pages.md](../deployment/github-pages.md). It refers to a specific GitHub account and a zip file, which no longer match how the project is shared. | S |
| Add a `LICENSE` file. | S |
| Move the split scripts in `assets/js/` to native ES modules (`type="module"`) so names stop sharing one global scope. | M |
| Add a lint check (for example ESLint and Ruff) to a GitHub Action. | S |
