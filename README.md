# CareerLedger BD

A GitHub Pages website for tracking Bangladesh government and private job circulars, personal applications, exam seat plans, CV versions, and career statistics.

## Important: what GitHub Pages can and cannot do

This is a **GitHub Pages-only** edition. GitHub Pages serves static files; it is not a database or an authentication server. To avoid pretending that a client-only login is a real cloud account system, this edition works as follows:

- Each person can create a separate email/password profile **inside their own browser**.
- The personal workspace is encrypted with AES-GCM using a key derived from the password (PBKDF2/SHA-256).
- Personal applications, exam details, CV files and settings are stored in that browser's IndexedDB and are not uploaded to this repository.
- Accounts do **not** sync across devices or browsers automatically. Use **Settings & backup → Export encrypted backup** and import it on the other browser. The same password is required.
- The login email is a local profile label, not an email-verified online identity. Resetting a forgotten password is not possible without a recovery backup.
- Browser notifications are checked when the website is opened. The browser may show a notification if permission is enabled. The GitHub Pages-only edition cannot send scheduled email reminders or reliably wake itself while closed.
- CV files are encrypted in the local browser database. The website does not upload them to GitHub.

For real multi-device accounts and scheduled email delivery, a backend/authentication/database service or a server would be required. That is intentionally not included in this GitHub-only project.

## Features

- Separate Government jobs and Private jobs pages.
- Public circular feed seeded with current entries from BD Govt Jobs.
- GitHub Actions refreshes the Government category and the separate Private, Bank, NGO and Pharmaceutical source categories daily from the public WordPress REST API, with RSS fallback. Bank, NGO and Pharmaceutical listings are grouped under the Private section in the app.
- Search, sort, save and track circulars.
- Personal application pipeline with post, organisation, sector, applied date, deadline, status, source URL and notes.
- Exam and seat-plan records: date, time, centre, room, seat, roll and admit-card URL.
- Encrypted CV file vault (PDF, DOC, DOCX; up to 6 MB per file).
- Public GitHub repository review and evidence-based draft CV bullet suggestions.
- Application statistics, failed-application count, selections and success rate.
- Browser reminders for upcoming application deadlines and exams.
- Encrypted backup and restore.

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

Then open `http://localhost:8000` in your browser. Use `localhost`, not `file://`, because Web Crypto and IndexedDB require a secure context (localhost is treated as secure by modern browsers).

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
- Never add CVs, passwords, private application records, or an exported backup to the Git repository.
- A browser profile reset or clearing site data can erase local records. Export backups regularly and store them somewhere private.
- This app does not contain analytics or a remote data collection endpoint.
