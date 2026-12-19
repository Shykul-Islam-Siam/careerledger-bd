# Running locally

CareerLedger BD has no build step and no dependencies to install. You serve the folder as static files and open it in a browser.

## What you need

- **Python 3.10 or newer**, for the local web server and the feed script. On Windows, the `py` launcher comes with the python.org installer.
- **A Supabase project**, for logging in. Without one the site loads but stops at the login screen with "Supabase is not configured yet". See [Supabase setup](../deployment/supabase.md).
- **Git**, to clone the repository and push changes.
- Optional: **Node.js**, only so you can use `npx supabase` to deploy the email reminder function.

## 1. Configure Supabase

Open [assets/js/config.js](../../assets/js/config.js) and put in your project's URL and anon (publishable) key:

```js
window.CAREERLEDGER_CONFIG = {
  supabaseUrl: 'https://abcdefgh.supabase.co',
  supabaseKey: 'sb_publishable_...',
};
```

This key is designed to be public. **Never** put the `service_role` or secret key here.

In Supabase, go to **Authentication → URL Configuration → Redirect URLs** and add `http://localhost:8000/`. Without it, confirmation and password-reset links won't come back to your local copy.

## 2. Start the server

From the project folder:

```powershell
py -m http.server 8000
```

On macOS or Linux, use `python3 -m http.server 8000`.

Open <http://localhost:8000>. Use `localhost`: opening `index.html` directly (`file://`) does not work, because the browser blocks loading `data/jobs.json` and Supabase sign-in needs a real origin.

## 3. Try it

1. Register with an email address you can open, confirm it, then log in.
2. Open **Government jobs**, pick a circular and click **+ Track**.
3. Open the site in a second browser or a private window, log in as the same user, and check that the application appears there too.

## Refreshing the job feed yourself

The daily GitHub Action normally does this. To run it by hand (it needs internet access):

```powershell
py scripts/update_feeds.py
```

This rewrites `data/jobs.json`. To try the script without touching the committed file, send the output somewhere else:

```powershell
$env:CAREERLEDGER_FEED_OUTPUT = "$env:TEMP\jobs.json"; py scripts/update_feeds.py
```

## Working on the code

| To change… | Edit |
|---|---|
| Page layout and markup | [index.html](../../index.html) |
| Behaviour, rendering, saving | [assets/js/](../../assets/js/) (see [Frontend structure](../architecture/overview.md#frontend-structure)) |
| Text and translations | [assets/js/i18n/en.js](../../assets/js/i18n/en.js), [bn.js](../../assets/js/i18n/bn.js) |
| Look and feel, theme colours | [assets/css/](../../assets/css/), colours in [tokens.css](../../assets/css/tokens.css) |
| Feed fetching and parsing | [scripts/update_feeds.py](../../scripts/update_feeds.py) |
| Database tables and access rules | [supabase/setup.sql](../../supabase/setup.sql) |
| Email reminder content and rules | [supabase/functions/send-reminders/reminders.ts](../../supabase/functions/send-reminders/reminders.ts) |

Refresh the browser to see frontend changes; there is nothing to rebuild. If an edit doesn't show, do a hard refresh (Ctrl+F5).

There are no automated tests or linters yet, so check your change by clicking through the affected pages. Keep the browser developer console open (F12) to catch errors.

## Common problems

| Symptom | Cause |
|---|---|
| "Supabase is not configured yet" | `assets/js/config.js` still has the placeholder values. |
| "The Supabase library did not load" | No internet connection, or jsDelivr is blocked. The library loads from a CDN. |
| "Feed unavailable" | The page was opened through `file://`, or `data/jobs.json` is missing. |
| A confirmation link opens the live site, not localhost | `http://localhost:8000/` is missing from Supabase's redirect URLs. |
| "Confirm your email first" | The account exists but its email hasn't been confirmed. Check spam. |
| No emails arrive at all | Supabase's built-in email sender allows only a few emails an hour. Wait, or set up custom SMTP. |
| VS Code shows "Cannot find name 'Deno'" in `supabase/functions/` | The edge function is Deno code, and VS Code's built-in TypeScript checker treats it as Node. Install the Deno CLI and the Deno extension (`denoland.vscode-deno`). `.vscode/settings.json` already enables it for that folder. |
