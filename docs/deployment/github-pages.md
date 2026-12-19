# Deploying to GitHub Pages

GitHub Pages hosts the website and GitHub Actions publishes it. Two workflows do the work:

| Workflow | File | Runs when | Does |
|---|---|---|---|
| Deploy CareerLedger BD to GitHub Pages | `.github/workflows/deploy.yml` | Every push to `main`, or by hand | Publishes the repository root as the site |
| Refresh government and private circulars | `.github/workflows/refresh-circulars.yml` | Daily at 00:15 UTC (06:15 Dhaka), by hand, or on a push to `main` that changes the feed script or this workflow | Runs `scripts/update_feeds.py`, commits `data/jobs.json` if it changed, then publishes |

## First-time setup

1. Create a **public** repository on GitHub, for example `careerledger-bd`, with no README, licence or `.gitignore`.
2. Push this project to it, with `index.html` at the repository root:
   ```powershell
   git remote add origin https://github.com/<your-user>/careerledger-bd.git
   git push -u origin main
   ```
3. In the repository, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
4. Open the **Actions** tab and check that the deploy workflow succeeds. If it didn't start, run it once by hand.
5. The site address appears in **Settings → Pages**, usually `https://<your-user>.github.io/careerledger-bd/`.
6. Set up [Supabase](supabase.md) and put that address in Supabase's **Site URL** and **Redirect URLs**.

The empty `.nojekyll` file at the root tells GitHub not to run Jekyll on the files. Keep it.

## Branches

- Work on `dev`.
- Merge to `main` when you're ready. Every push to `main` goes live within a minute or two.
- The refresh workflow commits to `main` every day as `github-actions[bot]` (`chore: refresh job circular feeds`). Pull `main` before you push, or your push will be rejected.

## Daily feed refresh

- To run it now, go to **Actions → Refresh government and private circulars → Run workflow**.
- If nothing changed, it doesn't commit, but it still redeploys.
- If the source site is down, the script fails and leaves the existing `jobs.json` alone, so the site keeps showing the previous feed. The failed run appears in the Actions tab.
- GitHub may start scheduled runs late when it is busy. It also turns off scheduled workflows in repositories with no activity for 60 days; re-enable them from the Actions tab.

## What gets published

The **entire repository** is uploaded as the site (`path: .`). That means:

- Everything committed can be downloaded by anyone, including this `docs/` folder and the `supabase/` SQL.
- Never commit secrets, CVs, backups or personal records. The anon/publishable key in `assets/js/config.js` is the only key that belongs in the repository.

## Service worker and caching

The site registers a service worker (`sw.js`). It fetches from the network first, so a deploy is visible on the next page load; the cache only matters offline. If you add a file under `assets/`, add it to the `SHELL` list in `sw.js` so it is available offline from the first visit. If you remove or rename one, also bump `CACHE_VERSION` so old copies are cleared.

## Checking a deployment

1. Open the site and do a hard refresh (Ctrl+F5).
2. The header should show "Feed updated <date>".
3. Log in and check that your data loads.
4. If you changed anything under `assets/js/`, open the browser console (F12) and look for errors.
5. To check the installed app, open DevTools → **Application**: **Manifest** should show no errors and **Service workers** should list `sw.js` as activated.
