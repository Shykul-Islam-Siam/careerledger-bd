# Job feed

The public list of circulars comes from [bdgovtjobs.com](https://bdgovtjobs.com), a WordPress site. [scripts/update_feeds.py](../../scripts/update_feeds.py) copies post metadata and links, never full articles, into `data/jobs.json`. The website then reads that file directly.

## Sources

| Source category | Shown in the app as |
|---|---|
| `govt-jobs` | Government |
| `private-job` | Private → Company (or a category guessed from the text) |
| `bank-jobs-2019` | Private → Bank |
| `ngo-jobs` | Private → NGO |
| `pharma-jobs` | Private → Pharmaceutical |

These are set in `CATEGORIES` at the top of the script. To add a source category, add a line there: `"slug": ("Government" | "Private", "Category label")`.

## How a refresh works

1. **Fetch**: for each category, the script tries the WordPress REST API (`/wp-json/wp/v2/posts`, 100 per page). If that fails or returns nothing, it falls back to the category's RSS feed. It stops paging once posts are older than 180 days (`FETCH_MAX_AGE_DAYS`), and pauses briefly between pages to be polite to the source site.
2. **Parse**: titles and text are stripped of HTML. The deadline and the number of posts are found with regular expressions that understand:
   - English and Bengali labels ("Last date", "Deadline", "আবেদনের শেষ তারিখ" and others)
   - Bengali digits (০–৯)
   - English and Bengali month names, and `YYYY-MM-DD`, `DD/MM/YYYY`, `DD Month YYYY` and `Month DD, YYYY` formats

   If no deadline is found, `deadline` stays `null`, and the app shows "Deadline not listed". **Dates are never guessed.**
3. **Deduplicate**: by `sourceUrl`, because a post can appear in several categories.
4. **Trim**: `is_current()` keeps a job only if:
   - its deadline is today or later, or passed at most 30 days ago (`KEEP_DAYS_AFTER_DEADLINE`); or
   - it has no deadline and was posted at most 60 days ago (`KEEP_DAYS_WITHOUT_DEADLINE`).
5. **Write**: sorted newest first, one job per line, so the daily Git diff shows only the jobs that changed.

All "today" calculations use Bangladesh time (UTC+6).

## Safety checks

The script exits with an error **and leaves the existing `jobs.json` untouched** if:

- every category failed to fetch, or
- nothing is left after trimming.

A single failing category is logged and skipped, and the others are still written.

## Running it

The daily schedule is described in [GitHub Pages deployment](../deployment/github-pages.md#daily-feed-refresh). To run it by hand, see [Running locally](../getting-started/running-locally.md#refreshing-the-job-feed-yourself). Set `CAREERLEDGER_FEED_OUTPUT` to write the result somewhere other than `data/jobs.json`.

## How the app uses it

- `loadPublicJobs()` fetches `data/jobs.json?v=<timestamp>` with caching turned off, so a new feed shows up straight after a deploy.
- The feed is combined with the user's own private jobs (`allJobs()`), then split into Government and Private pages.
- Lists show 30 jobs at a time with a **Show more** button.
- When a user tracks a job, the application copies its title, organisation, deadline and link. The tracked record survives after the job drops out of the feed.

## Caveat

The site is an aggregator. Parsed deadlines can be wrong or missing, and some private posts give an interview date instead of a closing date. Users are told to check the official circular before applying.
