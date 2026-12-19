# Reminders

There are two independent reminder systems. They use different rules, so read both before changing either.

| | Browser reminders | Email reminders |
|---|---|---|
| Code | `checkReminders()` in `assets/js/features/reminders.js` | `dueReminders()` in `supabase/functions/send-reminders/reminders.ts` |
| When it runs | When the app opens, after tracking or saving, and every 15 minutes while the site is open | Once a day at 08:00 Bangladesh time, even when the site is closed |
| Turned on by | **Deadline reminders** and **Exam reminders** toggles (on by default), plus browser notification permission | **Email reminders** toggle (off by default) |
| Deadlines covered | **Government** jobs that are saved (starred) or tracked as applications | **All** tracked applications except those marked `Failed`, `Withdrawn` or `Selected` |
| Deadline window | 0–3 days away | 0–3 days away |
| Exams covered | All exams | Exams not marked `Completed`, `Passed` or `Failed` |
| Exam window | Today or tomorrow | Today or tomorrow |
| "Already sent" record | `vault.reminderSent`, with keys `gov-deadline:<id>:<date>` and `exam:<id>:<date>` | Table `reminder_log`, with keys `email-deadline:<app id>:<date>` and `email-exam:<exam id>:<date>` |

The date is part of each key. If a user changes a deadline or exam date, the reminder fires again for the new date.

## Browser reminders

These show as a system notification when permission is granted, and as a banner inside the app either way. They work only while a tab with the site is open. Nothing runs in the background, because there is no service worker.

## Email reminders

```
pg_cron (02:00 UTC daily)
  └─▶ POST /functions/v1/send-reminders   header x-cron-secret
        ├─ select workspaces where data.settings.emailReminders = true
        ├─ for each user: dueReminders(vault, today)
        ├─ drop keys already in reminder_log
        ├─ skip users whose email is unconfirmed
        ├─ send one email through Resend
        └─ record the sent keys in reminder_log
```

- `index.ts` does the I/O: it checks the secret, queries the database, sends through Resend and writes the log.
- `reminders.ts` contains only pure functions (`dhakaToday`, `daysBetween`, `dueReminders`, `renderEmail`) and has no Deno or network calls, so it can be tested on its own.
- Calling with `?dry=1` returns what would be sent, without sending or logging anything.
- A failure for one user is recorded in the response and doesn't stop the others.

Setup steps are in [Email reminders deployment](../deployment/email-reminders.md).

## Keep in sync

The edge function reads the vault directly. Renaming any of these fields breaks the emails:

- `applications[].id`, `title`, `company`, `deadline`, `status`
- `exams[].id`, `title`, `date`, `time`, `centre`, `room`, `seat`, `roll`, `status`
- `profile.name`, `settings.emailReminders`

If you add or rename an application or exam status, also update `CLOSED_APPLICATION` and `FINISHED_EXAM` in `reminders.ts`.
