# Setting up Supabase

Supabase provides logins, the database for each user's workspace, and CV file storage. The free tier is enough for personal use.

## 1. Create the project

Create a project at <https://supabase.com>. Pick a region close to Bangladesh, for example Singapore or Mumbai.

## 2. Create the tables, storage and access rules

Open **SQL Editor → New query**, paste the whole of [supabase/setup.sql](../../supabase/setup.sql), and click **Run**. It creates:

- the `workspaces` table, its version trigger, and row level security policies;
- the private `cvs` storage bucket (6 MB, PDF/DOC/DOCX) and its per-user policies;
- the `delete_my_account()` function used by **Delete account**.

The script is safe to run again. After changing it, re-run the whole file.

## 3. Configure authentication

Under **Authentication → URL Configuration**:

| Setting | Value |
|---|---|
| Site URL | Your live address, for example `https://<user>.github.io/careerledger-bd/` |
| Redirect URLs | The same address, plus `http://localhost:8000/` for local testing |

Confirmation and password-reset emails link to these addresses. A missing entry is the usual reason a link "doesn't work".

Leave **Email** sign-in on, with "Confirm email" on. The app handles both the confirmation and the password-reset flows.

### Email sending limits

Supabase's built-in email sender allows only a few emails an hour. That is fine for one or two people, but not more. For more users, set up custom SMTP under **Authentication → Emails → SMTP Settings**. Resend, which also sends the reminder emails, can be used here too.

## 4. Connect the website

Under **Project Settings → API** (or the **Connect** button), copy:

- the **Project URL** into `supabaseUrl`, and
- the **anon** or **publishable** key into `supabaseKey`

in [assets/js/config.js](../../assets/js/config.js). Commit and push; the site redeploys automatically.

> **Never** put the `service_role` / secret key in `config.js` or anywhere else in the repository. It bypasses every access rule.

## 5. Check it works

1. Open the site, register, confirm the email, and log in.
2. Add an application.
3. In Supabase, open **Table Editor → workspaces**. You should see one row with your data in `data`.
4. Upload a CV and check that it appears under **Storage → cvs → <your user id>/**.

## Maintenance

- **Backups**: check what your Supabase plan includes under **Database → Backups**. Each user can also export their own data from **Settings & backup**. To keep your own copy of everything, export the `workspaces` table from the Table Editor from time to time.
- **Paused projects**: Supabase pauses free projects after a period of inactivity. Restore it from the dashboard. Data is kept.
- **Deleting a user** from the dashboard also deletes their workspace row (cascade), but **not** their CV files. Remove `cvs/<user id>/` by hand. The in-app **Delete account** button removes both.

## Next

- Optional: [Email reminders](email-reminders.md)
