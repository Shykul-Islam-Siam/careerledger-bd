# Project plan

## Goal

Give job seekers in Bangladesh one place to:

1. find current government and private job circulars;
2. track every application from "saw the circular" to the result;
3. keep exam seat plans, admit cards and CV versions together;
4. get reminded before deadlines and exams;
5. see honest statistics: how many applications, how many failed, how many succeeded.

The aim is to make it free to run and simple to maintain, with no paid servers, no build tools, and data that follows the user across devices.

## Principles

- **Static site and a hosted backend.** GitHub Pages and the Supabase free tier, with nothing to patch or keep running.
- **Don't guess.** Deadlines that the source doesn't state show as "Deadline not listed". Users are told to check the official circular.
- **Private by default.** Each user sees only their own data, enforced by the database, not by the website. There is no analytics or tracking.
- **Never silently lose work.** Saves are checked against the version each device last loaded, and conflicts are put to the user to decide.
- **Imports only add.** Backups and old-version imports never overwrite existing records.

## Scope

**In scope:** public circular feed (government, private, bank, NGO, pharmaceutical); application tracker; exam records; CV storage; GitHub-based CV suggestions; statistics; browser and email reminders; accounts with password reset; backup and restore.

**Out of scope for now:** applying to jobs through the site; scraping full circular text or PDFs; employer accounts; a native mobile app; any payment.

## Milestones

| Date | Milestone | Status |
|---|---|---|
| 2026-11-27 | **v1: browser-only.** Feed, tracker, exams, CVs, stats. Data encrypted in the browser's IndexedDB on one device. Daily feed refresh by GitHub Actions. | Done |
| 2026-11-27 | Tracked applications link back to their circular. | Done |
| 2026-12-15 | **v2: cloud accounts.** Supabase login, data synced between devices, checks that stop two devices overwriting each other, password reset, CVs in private storage, import from v1. | Done |
| 2026-12-16 | **Feed and reminders.** The feed keeps only current circulars, job lists load 30 at a time, and opted-in users get daily email reminders. | Done |

## Current features

| Area | Feature |
|---|---|
| Feed | Separate Government and Private pages; search, sort, filter by category; save (star); saved searches with a count of new matches; 30 per page with "Show more"; refreshed daily |
| Calendar | Month view of deadlines, saved circulars and exams; export to Google Calendar, Outlook or a phone as an `.ics` file |
| Applications | Post, organisation, sector, applied date, deadline, status (9 stages), link, notes; document checklist; application fee and payment method; search and filter; one-tap move to the next status; CSV export with English or Bengali headings |
| Exams | Date, time, centre, room, seat, roll, admit-card link, status; next exam highlighted on top with a countdown |
| CVs | Upload PDF, DOC or DOCX up to 6 MB, in labelled versions, stored privately |
| GitHub | Reviews recent public repositories and drafts CV bullet points from them |
| Statistics | Totals, outcomes by status, government vs private, success rate, fees paid and due, recent history |
| Reminders | Browser notifications while the site is open; daily email (optional) |
| Account | Register, confirm email, log in, reset password, edit name, delete account |
| Backup | JSON export and import; import from the v1 browser-only version |
| App | Installs on phones and computers; opens offline with the last synced data; English and Bengali; light and dark themes |

## Operating costs

| Service | Plan | Limits that matter |
|---|---|---|
| GitHub Pages and Actions | Free (public repo) | Scheduled runs may be late; they are turned off after 60 days without activity |
| Supabase | Free | Projects pause when inactive; the built-in sender allows a few auth emails an hour |
| Resend | Free | 3,000 emails a month; a verified domain is needed to email other people |

## Known limitations

- No automated tests.
- Feed deadlines come from free text and can be wrong.
- Two devices editing different records still conflict, because the whole workspace is saved as one document.
- Browser reminders only fire while a tab is open (the installed app has no push notifications yet).
- The GitHub review uses the public API without a login and hits rate limits easily.

[Future plan](future-plan.md) has ideas for addressing these.
