# Publish CareerLedger BD from Windows

This project is ready for GitHub Pages. The connected GitHub account shown in this session is `Shykul-Islam-Siam`; the intended new repository name is `careerledger-bd`.

## 1. Create the repository

On GitHub, create a **new public repository** named `careerledger-bd`. Do not initialise it with a README, licence or `.gitignore` because this project already includes those files.

## 2. Upload this project

Extract `CareerLedger-BD.zip`. Open PowerShell in the extracted `career-ledger-bd` folder (the folder that contains `index.html`), then run:

```powershell
git init
git add .
git commit -m "Initial CareerLedger BD website"
git branch -M main
git remote add origin https://github.com/Shykul-Islam-Siam/careerledger-bd.git
git push -u origin main
```

Git may ask you to sign in through your browser. Do not paste a GitHub password or personal access token into the project files.

## 3. Enable Pages

In the new repository, open **Settings → Pages → Build and deployment** and choose **GitHub Actions** as the source.

Open the **Actions** tab and confirm the `Deploy CareerLedger BD to GitHub Pages` workflow succeeds. The website address will appear in Settings → Pages.

The `Refresh government and private circulars` workflow refreshes Government, Private, Bank, NGO and Pharmaceutical categories (bank/NGO/pharmaceutical jobs appear in the Private section) and is scheduled for 06:15 Bangladesh time every day. You can also run it manually from Actions → Refresh government and private circulars → Run workflow.

## 4. Local test

Before publishing, run this in PowerShell from the project folder:

```powershell
py -m http.server 8000
```

Open `http://localhost:8000` in your browser. Before accounts work, set up Supabase as described in README.md ("Set up Supabase") and fill in `assets/js/config.js`. Then create an account and test the application tracker; your records sync to every device you log in on.
