# CareerLedger BD documentation

| Folder | Read this when you want to… |
|---|---|
| [getting-started/](getting-started/) | Run the site on your own computer and work on it |
| [architecture/](architecture/) | Understand how the parts fit together and where data lives |
| [deployment/](deployment/) | Publish the site, set up Supabase, and turn on email reminders |
| [planning/](planning/) | See what is built, and what could come next |

## Contents

- **Getting started**
  - [Running locally](getting-started/running-locally.md)
- **Architecture**
  - [Overview](architecture/overview.md): the components, how a page load works, and external services
  - [Data model](architecture/data-model.md): the workspace JSON, the database tables, the feed format
  - [Sync and saving](architecture/sync-and-saving.md): how devices stay in step without overwriting each other
  - [Job feed](architecture/job-feed.md): how circulars are fetched, parsed and trimmed
  - [Reminders](architecture/reminders.md): browser notifications and email reminders
- **Deployment**
  - [GitHub Pages](deployment/github-pages.md): publishing the site and the daily feed refresh
  - [Vercel](deployment/vercel.md): hosting on Vercel instead of (or as well as) GitHub Pages
  - [Supabase](deployment/supabase.md): accounts, database and CV storage
  - [Email reminders](deployment/email-reminders.md): the optional daily email
- **Planning**
  - [Project plan](planning/project-plan.md): goals, scope, and what is done
  - [Future plan](planning/future-plan.md): ideas for what to build next

The project [README](../README.md) is the short user-facing introduction. [CLAUDE.md](../CLAUDE.md) is a condensed version of these docs for AI coding assistants.
