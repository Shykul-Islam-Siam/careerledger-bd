#!/usr/bin/env python3
"""Refresh public government/private circular listings from BD Govt Jobs.

The script first tries the site's public WordPress REST API. If REST access is
unavailable, it falls back to paginated category RSS feeds. It only copies
public post metadata and article links; application dates are not guessed.
"""
from __future__ import annotations
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(os.environ.get("CAREERLEDGER_FEED_OUTPUT") or ROOT / "data" / "jobs.json")
BANGLADESH_TZ = timezone(timedelta(hours=6))
# Keep circulars whose deadline passed at most this many days ago...
KEEP_DAYS_AFTER_DEADLINE = 30
# ...and circulars without a deadline that were posted at most this many days ago.
KEEP_DAYS_WITHOUT_DEADLINE = 60
# Stop paging through a category once its posts are older than this.
FETCH_MAX_AGE_DAYS = 180
BASE = "https://bdgovtjobs.com"
CATEGORIES = {
    "govt-jobs": ("Government", "Government"),
    "private-job": ("Private", "Company"),
    # These categories are separate on the source site. Include them in the
    # Private area as well so bank/NGO/pharma vacancies are not missed.
    "bank-jobs-2019": ("Private", "Bank"),
    "ngo-jobs": ("Private", "NGO"),
    "pharma-jobs": ("Private", "Pharmaceutical"),
}
BENGALI_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12,
    "জানুয়ারি": 1, "জানুয়ারি": 1, "ফেব্রুয়ারি": 2, "ফেব্রুয়ারি": 2,
    "মার্চ": 3, "এপ্রিল": 4, "মে": 5, "জুন": 6, "জুলাই": 7,
    "আগস্ট": 8, "সেপ্টেম্বর": 9, "অক্টোবর": 10, "নভেম্বর": 11, "ডিসেম্বর": 12,
}

def request_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "CareerLedgerBD/1.0 (+GitHub Actions feed refresh)", "Accept": "application/json, application/rss+xml, application/xml, text/xml"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.read()

def strip_html(value: str) -> str:
    value = re.sub(r"<script\b.*?</script>|<style\b.*?</style>", " ", value or "", flags=re.I | re.S)
    value = re.sub(r"<[^>]+>", " ", value)
    return re.sub(r"\s+", " ", html.unescape(value)).strip()

def to_iso_date(value: str) -> str | None:
    if not value:
        return None
    value = value.translate(BENGALI_DIGITS).strip()
    # ISO date first, then common day/month/year forms.
    match = re.search(r"(20\d{2})-(\d{1,2})-(\d{1,2})", value)
    if match:
        year, month, day = map(int, match.groups())
        try:
            return datetime(year, month, day).date().isoformat()
        except ValueError:
            pass
    match = re.search(r"(\d{1,2})[/-](\d{1,2})[/-](20\d{2})", value)
    if match:
        day, month, year = map(int, match.groups())
        try:
            return datetime(year, month, day).date().isoformat()
        except ValueError:
            pass
    # Day Month Year (English or Bengali month spelling).
    month_pattern = "|".join(sorted((re.escape(x) for x in MONTHS), key=len, reverse=True))
    match = re.search(rf"(\d{{1,2}})\s+({month_pattern})\s+(20\d{{2}})", value, flags=re.I)
    if match:
        day, month_name, year = match.groups()
        month = MONTHS.get(month_name.lower(), MONTHS.get(month_name))
        try:
            return datetime(int(year), month, int(day)).date().isoformat()
        except (ValueError, TypeError):
            pass
    # Month Day, Year.
    match = re.search(rf"({month_pattern})\s+(\d{{1,2}}),?\s+(20\d{{2}})", value, flags=re.I)
    if match:
        month_name, day, year = match.groups()
        month = MONTHS.get(month_name.lower(), MONTHS.get(month_name))
        try:
            return datetime(int(year), month, int(day)).date().isoformat()
        except (ValueError, TypeError):
            pass
    return None

def find_deadline(text: str) -> str | None:
    text = (text or "").translate(BENGALI_DIGITS)
    labels = r"(?:last\s+date|deadline|application\s+(?:deadline|ends?)|closing\s+date|শেষ\s*তারিখ|আবেদনের\s*শেষ(?:\s*তারিখ|\s*সময়|\s*সময়)?|আবেদন\s*শেষ(?:\s*তারিখ|\s*সময়|\s*সময়)?)"
    for match in re.finditer(labels, text, flags=re.I):
        snippet = text[match.end():match.end()+100]
        date = to_iso_date(snippet)
        if date:
            return date
    return None

def find_positions(text: str) -> str:
    text = (text or "").translate(BENGALI_DIGITS)
    match = re.search(r"\b([\d,]{1,8})\s*(?:posts?|পদ)", text, flags=re.I)
    if match:
        return f"{match.group(1)} posts"
    return "Not specified"

def make_job(post: dict[str, Any], sector: str, category: str, slug: str) -> dict[str, Any]:
    title_raw = post.get("title", "")
    title = strip_html(title_raw.get("rendered", "") if isinstance(title_raw, dict) else str(title_raw))
    link = post.get("link") or post.get("url") or ""
    post_id = post.get("id") or re.sub(r"\W+", "-", link).strip("-")
    date = post.get("date") or post.get("pubDate") or ""
    if date:
        try:
            published = datetime.fromisoformat(str(date).replace("Z", "+00:00")).date().isoformat()
        except ValueError:
            try:
                published = datetime.strptime(str(date)[:25], "%a, %d %b %Y %H:%M:%S").date().isoformat()
            except ValueError:
                published = str(date)[:10]
    else:
        published = None
    excerpt_raw = post.get("excerpt", "")
    if isinstance(excerpt_raw, dict):
        excerpt_raw = excerpt_raw.get("rendered", "")
    content_raw = post.get("content", "")
    if isinstance(content_raw, dict):
        content_raw = content_raw.get("rendered", "")
    excerpt = strip_html(str(excerpt_raw))
    content = strip_html(str(content_raw))
    combined = f"{title} {excerpt} {content}"
    deadline = find_deadline(combined)
    positions = find_positions(combined)
    if sector == "Private" and category in ("Company", "Other"):
        sample = combined.lower()
        if any(term in sample for term in ("pharma", "pharmaceutical", "ফার্মা", "ফার্মাসিউটিক্যাল", "ঔষধ কোম্পানি")):
            category = "Pharmaceutical"
        elif any(term in sample for term in ("ngo", "এনজিও", "ফাউন্ডেশন")):
            category = "NGO"
        elif any(term in sample for term in ("bank", "ব্যাংক")):
            category = "Bank"
        elif any(term in sample for term in ("company", "লিমিটেড", "প্রাইভেট")):
            category = "Company"
        else:
            category = "Other"
    return {
        "id": f"feed-{slug}-{post_id}", "sector": sector, "category": category,
        "title": title or "Untitled job circular", "company": "", "publishedAt": published,
        "deadline": deadline, "positions": positions, "sourceUrl": link,
        "source": "BD Govt Jobs", "sourceCategory": slug,
    }

def bangladesh_today() -> date:
    return datetime.now(BANGLADESH_TZ).date()

def is_older_than_fetch_window(published: str | None) -> bool:
    if not published:
        return False
    try:
        return date.fromisoformat(published[:10]) < bangladesh_today() - timedelta(days=FETCH_MAX_AGE_DAYS)
    except ValueError:
        return False

def is_current(job: dict[str, Any], today: date) -> bool:
    """True if the circular is still worth showing: open, recently closed, or recently posted without a deadline."""
    def parse(value: Any) -> date | None:
        try:
            return date.fromisoformat(str(value)[:10]) if value else None
        except ValueError:
            return None
    deadline = parse(job.get("deadline"))
    if deadline:
        return deadline >= today - timedelta(days=KEEP_DAYS_AFTER_DEADLINE)
    published = parse(job.get("publishedAt"))
    return bool(published) and published >= today - timedelta(days=KEEP_DAYS_WITHOUT_DEADLINE)

def fetch_rest(slug: str, sector: str, label: str) -> list[dict[str, Any]]:
    category_url = f"{BASE}/wp-json/wp/v2/categories?slug={urllib.parse.quote(slug)}"
    categories = json.loads(request_bytes(category_url))
    if not categories:
        raise RuntimeError(f"No WordPress category found for {slug}")
    cat_id = categories[0]["id"]
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    page = 1
    while True:
        query = urllib.parse.urlencode({"categories": cat_id, "per_page": 100, "page": page, "_fields": "id,date,link,title,excerpt,content"})
        try:
            posts = json.loads(request_bytes(f"{BASE}/wp-json/wp/v2/posts?{query}"))
        except urllib.error.HTTPError as error:
            if error.code == 400 and page > 1:
                break
            raise
        if not isinstance(posts, list) or not posts:
            break
        added = 0
        oldest = None
        for post in posts:
            post_key = str(post.get("id") or post.get("link") or "")
            if not post_key or post_key in seen:
                continue
            seen.add(post_key)
            job = make_job(post, sector, label, slug)
            results.append(job)
            added += 1
            oldest = min(filter(None, [oldest, job.get("publishedAt")]), default=None)
        if not added:
            break
        if len(posts) < 100 or is_older_than_fetch_window(oldest):
            break
        page += 1
        time.sleep(0.15)
    return results

def fetch_rss(slug: str, sector: str, label: str) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    page = 1
    while True:
        url = f"{BASE}/category/{slug}/feed/" + (f"?paged={page}" if page > 1 else "")
        root = ET.fromstring(request_bytes(url))
        items = root.findall(".//item")
        if not items:
            break
        added = 0
        for item in items:
            raw = {child.tag.split("}")[-1]: (child.text or "") for child in list(item)}
            link = raw.get("link", "")
            if not link or link in seen:
                continue
            seen.add(link)
            job = make_job({"title": raw.get("title", ""), "link": link, "pubDate": raw.get("pubDate", ""), "excerpt": raw.get("description", ""), "content": raw.get("encoded", "")}, sector, label, slug)
            results.append(job)
            added += 1
        if not added:
            break
        if len(items) < 10 or is_older_than_fetch_window(min(filter(None, (j.get("publishedAt") for j in results[-added:])), default=None)):
            break
        page += 1
        time.sleep(0.2)
    return results

def refresh() -> None:
    all_jobs: list[dict[str, Any]] = []
    errors: list[str] = []
    for slug, (sector, label) in CATEGORIES.items():
        try:
            items = fetch_rest(slug, sector, label)
            if not items:
                raise RuntimeError("REST API returned no posts")
            print(f"Fetched {len(items)} {sector.lower()} posts through WordPress REST API")
        except Exception as rest_error:
            print(f"REST API unavailable for {slug}: {rest_error}; trying RSS", file=sys.stderr)
            try:
                items = fetch_rss(slug, sector, label)
                print(f"Fetched {len(items)} {sector.lower()} posts through RSS")
            except Exception as rss_error:
                errors.append(f"{slug}: REST={rest_error}; RSS={rss_error}")
                print(f"Could not fetch {slug}: {rss_error}", file=sys.stderr)
                continue
        all_jobs.extend(items)
    if not all_jobs:
        raise RuntimeError("Both circular feeds failed. Existing jobs.json was not overwritten. " + " | ".join(errors))
    deduped: dict[str, dict[str, Any]] = {}
    for job in all_jobs:
        key = job.get("sourceUrl") or job["id"]
        if key not in deduped:
            deduped[key] = job
    today = bangladesh_today()
    current = [job for job in deduped.values() if is_current(job, today)]
    print(f"Keeping {len(current)} of {len(deduped)} circulars (open, closed within {KEEP_DAYS_AFTER_DEADLINE} days, or posted within {KEEP_DAYS_WITHOUT_DEADLINE} days without a deadline)")
    if not current:
        raise RuntimeError("No current circulars after filtering. Existing jobs.json was not overwritten.")
    ordered = sorted(current, key=lambda job: job.get("publishedAt") or "", reverse=True)
    payload = {
        "source": "BD Govt Jobs", "sourceWebsite": BASE,
        "lastUpdated": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "feedMode": "github-actions-auto-refresh", "jobCount": len(ordered), "jobs": ordered,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    # One circular per line: small file, and daily diffs show only the jobs that changed.
    header = json.dumps({k: v for k, v in payload.items() if k != "jobs"}, ensure_ascii=False)[:-1]
    lines = ",\n".join(json.dumps(job, ensure_ascii=False, separators=(",", ":")) for job in ordered)
    OUTPUT.write_text(f'{header}, "jobs": [\n{lines}\n]}}\n', encoding="utf-8")
    print(f"Wrote {len(ordered)} unique circulars to {OUTPUT}")

if __name__ == "__main__":
    refresh()
