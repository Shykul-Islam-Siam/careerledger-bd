# Deploying to Vercel

Vercel can host the site instead of GitHub Pages, or alongside it. There is nothing to build: Vercel serves the repository files as they are, exactly like Pages does. Once the repository is connected, **every merge or push to `live` goes live automatically**. Pushes to other branches, such as `dev`, are skipped, so nothing is deployed until it reaches `live`.

## One-time setup

1. Sign in at [vercel.com](https://vercel.com) with your GitHub account (the free Hobby plan is enough).
2. Choose **Add New… → Project**, then **Import** the `careerledger-bd` repository. If it isn't listed, choose **Adjust GitHub App Permissions** and give Vercel access to that repository.
3. On the **Configure Project** screen:
   - **Framework Preset**: `Other`
   - **Root Directory**: leave as `./`
   - **Build and Output Settings**: turn on **Override** next to **Build Command** and leave it empty, so there is no build. Leave **Output Directory** as it is: with `Other` it is the repository root, because there is no `public/` folder. No install command is needed (there is no `package.json`).
   - **Environment Variables**: none. The Supabase URL and anon key are already in `assets/js/config.js`.
4. Click **Deploy**. After about a minute you get an address such as `https://careerledger-bd.vercel.app`.
5. Make `live` the production branch: open **Settings → Environments → Production** and, under **Branch Tracking**, set the branch to `live`. Save.
6. Open **Settings → Build and Deployment**, find **Ignored Build Step**, choose **Only build production** and click **Save**. Vercel then builds only commits on the production branch (`live`); a push to any other branch is skipped and shows as **Canceled** on the Deployments page. Vercel counts canceled builds towards the plan's deployment quota, which is far above what this project needs.

## Tell Supabase about the new address

Login confirmation and password-reset emails only redirect to addresses Supabase knows. In Supabase, open **Authentication → URL Configuration**:

- **Site URL**: your main address, for example `https://careerledger-bd.vercel.app/`. Only change this if Vercel becomes the main site.
- **Redirect URLs**: add `https://careerledger-bd.vercel.app/**`.

## How deploys work

| You do | What happens |
|---|---|
| Merge `dev` into `live` and push | Production deploy; the live site updates within a minute or two |
| Push to `dev` or any other branch | Nothing: the Ignored Build Step skips it |
| The daily feed workflow commits `data/jobs.json` | It commits to `main`, so Vercel does **not** redeploy: point `refresh-circulars.yml` at `live` (its `ref` and push target) to keep the live feed current |

Each deploy shows on the project's **Deployments** page. To undo a bad release, open an earlier deployment and choose **Promote to Production** (instant rollback).

## Keep or turn off GitHub Pages

The two can run side by side: `deploy.yml` keeps publishing to Pages. If Vercel becomes the only site, either delete `.github/workflows/deploy.yml` or switch **Settings → Pages → Source** off in GitHub. **Keep `refresh-circulars.yml`**: it updates `data/jobs.json`, and its commit is what triggers the Vercel redeploy. (Its last step, which deploys to Pages, then fails harmlessly or can be removed.)

## Notes

- As with Pages, the whole repository is public on the site, including `docs/` and `supabase/`. Never commit secrets.
- The service worker (`sw.js`) works the same on Vercel. Vercel serves static files with `Cache-Control: public, max-age=0, must-revalidate`, so new deploys are picked up straight away and no `vercel.json` is needed.
- A custom domain can be added under **Settings → Domains**; add it to Supabase's Redirect URLs as well.
