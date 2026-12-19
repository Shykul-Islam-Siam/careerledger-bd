# Data model

There are three kinds of data, each stored in a different place:

| Data | Where | Who can see it |
|---|---|---|
| Public job circulars | `data/jobs.json` in the repository | Everyone |
| A user's workspace (applications, exams, settings and so on) | Supabase table `workspaces`, one row per user | That user, plus the Supabase project owner |
| CV files | Supabase Storage bucket `cvs` | That user, plus the Supabase project owner |

## The workspace ("vault")

All of a user's data is a single JSON document. In the browser it is the `vault` variable in `assets/js/data/workspace.js`; in the database it is `workspaces.data`.

```jsonc
{
  "profile":   { "name": "…", "email": "…", "githubUsername": "…" },
  "applications": [ /* Application */ ],
  "exams":        [ /* Exam */ ],
  "privateJobs":  [ /* Job, added by the user */ ],
  "savedJobs":    [ "feed-govt-jobs-1910", "local-…" ],   // starred job ids
  "savedSearches": [ { "id": "…", "query": "LGED", "createdAt": "YYYY-MM-DD", "lastSeen": "YYYY-MM-DD" } ],
  "cvs":          [ /* CV */ ],
  "settings": { "deadlineReminders": true, "examReminders": true, "emailReminders": false },
  "reminderSent": [ "gov-deadline:…", "exam:…" ]           // browser reminders already shown
}
```

`defaultVault()` defines the starting shape. `normalizeVault()` fills in missing parts whenever a row is loaded. **When you add a field, give it a default in `defaultVault()`** so older workspaces keep loading.

`profile.email` always comes from the login account, not from the stored JSON.

### Application

| Field | Notes |
|---|---|
| `id` | UUID |
| `jobId` | The feed or private job it came from, or `null` if entered by hand |
| `title`, `company`, `sector` | Copied from the job when tracked. Copying matters because feed jobs drop out of `jobs.json` after a while. `sector` is `Government` or `Private`. |
| `appliedOn`, `deadline` | `YYYY-MM-DD`. `deadline` may be `null`. |
| `status` | One of `Pending`, `Applied`, `Admit card`, `Exam completed`, `Interview`, `Selected`, `Failed`, `Withdrawn`, `Draft` |
| `sourceUrl`, `notes` | Free text |
| `documents` | Optional checklist: `{photo, signature, certificates, nid}`, each `true` or `false` |
| `fee` | Optional: `{amount, method, paid, paidOn}`. `amount` is whole taka or `null` (unknown); `0` means no fee. `method` is `Teletalk`, `bKash`, `Nagad`, `Rocket`, `Bank`, `Card`, `Other` or empty. `paidOn` is `YYYY-MM-DD` or `null`. Never store payment PINs or passwords. |

### Saved search

`query` is matched word by word (every word must appear) against a circular's title, organisation and category, on both feeds. A circular counts as new for a search when its `publishedAt` is after `lastSeen`, which is set to today when the search is opened. Backup import adds searches whose query isn't already saved.

### Exam

`id`, `title`, `organisation`, `date` (`YYYY-MM-DD`), `time` (`HH:MM`), `centre`, `room`, `seat`, `roll`, `admitUrl`, `notes`, and `status`, which is one of `Scheduled`, `Admit card`, `Completed`, `Result pending`, `Passed` or `Failed`.

### CV

`id`, `label`, `name` (the original file name), `size`, `addedAt` (ISO timestamp), `mime`, and `path` (the object path in the `cvs` bucket). CVs imported from the old browser-only version may also have `importedFrom`. Very old records may hold the file inline as base64 in `data` instead of having a `path`.

### Private job

This has the same shape as a feed job (below), plus `personal: true` and an optional `description`. Its id starts with `local-`.

## Database tables

Created by [supabase/setup.sql](../../supabase/setup.sql) and [supabase/reminders.sql](../../supabase/reminders.sql).

### `public.workspaces`

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` PK | References `auth.users(id)` with `on delete cascade` |
| `data` | `jsonb` | The vault |
| `version` | `bigint` | Increased by a trigger on every update; used to detect edits from two devices at once |
| `updated_at` | `timestamptz` | Set by the same trigger |

Row level security lets an authenticated user select, insert, update and delete only the row where `user_id = auth.uid()`.

### `public.reminder_log`

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` | References `auth.users(id)`, cascading |
| `key` | `text` | Such as `email-deadline:<app id>:<date>` |
| `sent_at` | `timestamptz` | |

The primary key is `(user_id, key)`. Row level security is on with no policies, so only the edge function, using the service role, can read or write this table.

### Storage bucket `cvs`

The bucket is private, with a 6 MB limit, and accepts PDF, DOC and DOCX. Objects are stored at `<user id>/<cv id>/<cleaned file name>`. The storage policies allow access only when the first folder in the path equals the user's id.

### Function `public.delete_my_account()`

A `security definer` function that deletes the calling user from `auth.users`. The workspace row and the reminder log go with it through the cascade. The app deletes the user's CV files before calling it.

## Feed file: `data/jobs.json`

```jsonc
{
  "source": "BD Govt Jobs",
  "sourceWebsite": "https://bdgovtjobs.com",
  "lastUpdated": "2026-12-14T13:57:10Z",
  "feedMode": "github-actions-auto-refresh",
  "jobCount": 1280,
  "jobs": [ /* Job, newest first, one per line */ ]
}
```

### Job

| Field | Notes |
|---|---|
| `id` | `feed-<source category>-<post id>` |
| `sector` | `Government` or `Private`. Missing is treated as Government. |
| `category` | Such as `Government`, `Company`, `Bank`, `NGO`, `Pharmaceutical`, `Other` |
| `title` | Often in Bengali |
| `company` | Usually empty for feed jobs |
| `publishedAt`, `deadline` | `YYYY-MM-DD`. `deadline` is `null` when the post doesn't state one. |
| `positions` | Such as `"263 posts"` or `"Not specified"` |
| `sourceUrl`, `source`, `sourceCategory` | Where it came from |

## Backup file

**Settings & backup → Export** downloads:

```json
{ "format": "careerledger-backup", "version": 2, "exportedAt": "…", "vault": { … } }
```

The backup is not encrypted and doesn't include the CV files themselves. Importing adds only records that aren't already present. Encrypted backups from the old browser-only version (`"format": "careerledger-encrypted-backup"`) can still be imported with their old password.
