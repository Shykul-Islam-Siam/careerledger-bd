# CareerLedger BD

A GitHub Pages website for tracking Bangladesh government and private job circulars, personal applications, exam seat plans, CV versions, and career statistics.

The interface is available in **English and Bengali (বাংলা)**, with **light, dark or automatic** themes. Both choices are made from the top bar or **Settings → Appearance & language** and are remembered on each device.

Besides the job feeds and tracker there is a **calendar** of deadlines and exams (exportable to Google Calendar or a phone as an `.ics` file), **saved searches** that count new matching circulars, and a **document checklist and fee record** on each application.

It can be **installed as an app**: on Android or desktop Chrome/Edge use **Settings → Install app on this device** (or the browser's install menu); on iPhone open it in Safari and choose **Share → Add to Home Screen**. The installed app opens without a connection, showing the job feed and your data as of the last sync; changes made offline are saved when the connection returns.

Full documentation (running locally, architecture, deployment, project and future plans) is in [`docs/`](docs/README.md).

## How accounts and sync work

The website is static (GitHub Pages). Accounts and personal data are handled by [Supabase](https://supabase.com) (free tier is enough):

- Sign up with email and password, confirm the email, then log in on any phone or computer and see the same data.
- "Forgot password?" emails a reset link.
- Each user's workspace (applications, exams, saved and private jobs, settings) is one row in the `workspaces` table. CV files are in a private `cvs` storage bucket. Row level security means a user can only read or change their own data.
- Data is **not** end-to-end encrypted. It is protected by your Supabase login and Supabase's security, and the owner of the Supabase project can see it in the dashboard.
- Changes save automatically. Another device's changes are picked up when you switch back to the tab and every two minutes. If two devices edit at the same time, the app asks which version to keep instead of silently overwriting.
- Accounts from the older browser-only version, and its encrypted backup files, can be imported in **Settings & backup**. Imports only add records.
- Browser notifications are checked while the website is open. Optional email reminders arrive every morning even when it is closed (see "Email reminders" below).

## Set up Supabase (once)

1. Create a free project at https://supabase.com.
2. Open **SQL Editor → New query**, paste the contents of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**. This creates the `workspaces` table, the private `cvs` bucket, their access rules and the account-deletion function.
3. Open **Authentication → URL Configuration**:
   - **Site URL**: your GitHub Pages address, for example `https://<user>.github.io/careerledger-bd/`.
   - **Redirect URLs**: add the same address and `http://localhost:8000/` for local testing.
   These are where confirmation and password-reset links send people.
4. Open **Project Settings → API** (or the **Connect** button) and copy the **Project URL** and the **anon / publishable key** into [`assets/js/config.js`](assets/js/config.js). This key is designed to be public. Never put the `service_role` / secret key in the website.
5. Commit and push. The site redeploys automatically.

Supabase's built-in email sender is rate-limited to a few emails per hour, which is fine for personal use. For many users, set up custom SMTP under **Authentication → Emails**.

## Email reminders (optional)

Each user can turn on **Settings & backup → Email reminders**. Every day at 08:00 Bangladesh time, a Supabase Edge Function emails them tracked applications whose deadline is within three days and exams that are today or tomorrow. Each reminder is sent once. Emails go out through [Resend](https://resend.com) (free tier: 3,000 emails a month).

1. Create a Resend account and an **API key**. Without your own domain, Resend only delivers to the email address you signed up to Resend with, which is enough if you are the only user. To email other people, add and verify a domain in Resend.
2. Deploy the function in [`supabase/functions/send-reminders`](supabase/functions/send-reminders). With the Supabase CLI, from this folder:
   ```powershell
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase functions deploy send-reminders --no-verify-jwt
   ```
   Or in the dashboard: **Edge Functions → Deploy a new function → Via editor**, name it `send-reminders`, paste in `index.ts`, add a second file `reminders.ts` with that file's contents, and turn **off** "Verify JWT".
3. In **Edge Functions → Secrets**, add:
   - `RESEND_API_KEY`: the Resend key.
   - `CRON_SECRET`: a long random string you make up.
   - `REMINDER_FROM` (optional): the sender, e.g. `CareerLedger BD <reminders@your-domain.com>`. Leave it out to use Resend's test sender.
   - `APP_URL` (optional): your site address, linked in the email.
4. Open [`supabase/reminders.sql`](supabase/reminders.sql), replace the two `CHANGE ME` values (your Project URL and the same `CRON_SECRET`), and run it in the **SQL Editor**. It creates the `reminder_log` table and the daily schedule.
5. To check it without waiting for the morning, turn on email reminders in the app, track an application with a deadline in the next three days, and run this in the SQL Editor. It shows what would be sent without sending anything:
   ```sql
   select net.http_post(
     url := (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_project_url') || '/functions/v1/send-reminders?dry=1',
     headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'careerledger_cron_secret'))
   );
   -- wait a few seconds, then:
   select status_code, content from net._http_response order by created desc limit 1;
   ```

## Features

- Separate Government jobs and Private jobs pages.
- Public circular feed seeded with current entries from BD Govt Jobs.
- GitHub Actions refreshes the Government category and the separate Private, Bank, NGO and Pharmaceutical source categories daily from the public WordPress REST API, with RSS fallback. Bank, NGO and Pharmaceutical listings are grouped under the Private section in the app.
- The feed keeps only current circulars: open ones, ones that closed in the last 30 days, and ones posted in the last 60 days without a listed deadline. Older circulars drop out. Applications you tracked keep their own copy of the title, organisation and link.
- Job lists show 30 at a time, with a "Show more" button.
- Search, sort, save and track circulars.
- Personal application pipeline with post, organisation, sector, applied date, deadline, status, source URL and notes.
- Exam and seat-plan records: date, time, centre, room, seat, roll and admit-card URL.
- Private CV file storage (PDF, DOC, DOCX; up to 6 MB per file).
- Public GitHub repository review and evidence-based draft CV bullet suggestions.
- Application statistics, failed-application count, selections and success rate.
- Browser reminders for upcoming application deadlines and exams.
- Email/password accounts synced across devices, with password reset.
- JSON backup export and import, including import from the old browser-only version.

## Publish using GitHub Pages

1. Create a **new public repository** in your GitHub account, for example `careerledger-bd`.
2. Upload the complete contents of this project to the repository root (keep the `.github` folder; do not upload the parent folder as an extra nesting level).
3. Make sure the default branch is named `main`.
4. Open the repository's **Settings → Pages**.
5. Under **Build and deployment**, select **GitHub Actions** as the source.
6. Open the **Actions** tab. The `Deploy CareerLedger BD to GitHub Pages` workflow will publish the site after the first push. If it does not start automatically, run it manually once.
7. The website URL will be shown in **Settings → Pages** and in the deployment workflow.

After each push to `main`, the deployment workflow republishes the site. The circular refresh workflow is scheduled for 06:15 Bangladesh time (00:15 UTC), and can also be run manually from Actions. Each successful refresh publishes the updated feed to GitHub Pages. GitHub may delay scheduled workflow starts during periods of high load.

## Test locally on Windows

Open PowerShell in this project folder and run:

```powershell
py -m http.server 8000
```

Then open `http://localhost:8000` in your browser. Use `localhost`, not `file://`. Add `http://localhost:8000/` to the Supabase redirect URLs so confirmation and reset links work locally.

## Circular feed source and verification

The shared job feed is sourced from:

- Government: https://bdgovtjobs.com/category/govt-jobs/
- Private: https://bdgovtjobs.com/category/private-job/
- Bank (shown under Private): https://bdgovtjobs.com/category/bank-jobs-2019/
- NGO (shown under Private): https://bdgovtjobs.com/category/ngo-jobs/
- Pharmaceutical (shown under Private): https://bdgovtjobs.com/category/pharma-jobs/

The website is an aggregator, not the employer. Verify the final deadline, eligibility, vacancy and application portal from the official circular/agency portal before applying. A missing deadline is shown as **Deadline not listed** rather than being guessed. Some private posts use interview dates rather than an application closing date.

## Privacy reminders

- The repository is intended to contain only public website code and public circular data.
- Never add CVs, passwords, private application records, an exported backup, or the Supabase `service_role` key to the Git repository. The anon/publishable key in `assets/js/config.js` is safe to commit.
- Your data lives in your Supabase project. Export a backup now and then and store it somewhere private.
- This app does not contain analytics. The only services it talks to are your Supabase project, the GitHub API (for the optional repository review) and the jsDelivr CDN that serves the Supabase library.
