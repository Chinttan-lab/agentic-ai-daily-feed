"""Collects AI news from publishers' own feeds and writes hourly.json for the app.

It shows each publisher's own headline and one-line summary, unchanged, with its name
and a link. It never opens article pages, so it cannot copy an article or get around a
paywall. See README.md for why each source is, or is not, in the list.

    python collector/collect.py path/to/hourly.json
"""

import datetime as dt
import hashlib
import html
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import feedparser
import requests

COMMUNITY = "https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/"

# (name shown in the app, feed address, True to keep only stories about AI)
# A story in two feeds is kept from the first one listed.
FEEDS = [
    ("OpenAI", "https://openai.com/news/rss.xml", False),
    # These three publish no feed. The community feeds link to their own sites.
    ("Anthropic", COMMUNITY + "feed_anthropic_news.xml", False),
    ("Claude", COMMUNITY + "feed_claude.xml", False),
    ("AI at Meta", COMMUNITY + "feed_meta_ai.xml", False),
    ("Google DeepMind", "https://deepmind.google/blog/rss.xml", False),
    ("Google", "https://blog.google/innovation-and-ai/technology/ai/rss/", False),
    ("Mistral AI", "https://mistral.ai/news/rss", False),
    ("NVIDIA", "https://blogs.nvidia.com/feed/", True),
    ("TechCrunch", "https://techcrunch.com/category/artificial-intelligence/feed/", False),
    # These two bring the funding rounds.
    ("TechCrunch", "https://techcrunch.com/category/venture/feed/", True),
    ("TechCrunch", "https://techcrunch.com/tag/fundraising/feed/", True),
    ("The Rundown AI", "https://rss.beehiiv.com/feeds/2R3C6Bt5wj.xml", False),
    ("AI Weekly", "https://aiweekly.co/feed", False),
]

# Customer stories are advertising rather than news.
SKIP_LINK = re.compile(r"/customer-stories/|/customers/", re.I)

KEEP_DAYS = 3
# Funding rounds are rarer, so they stay long enough to fill their topic. Google Play
# wants news to be under 30 days old.
KEEP_FUNDING_DAYS = 21
MAX_STORIES = 80
MAX_SUMMARY = 600

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; NewsFeedReader/1.0)"}

ABOUT_AI = re.compile(
    r"\b(ai|a\.i\.|artificial intelligence|agentic|llms?|gpt[-\w.]*|chatgpt|claude|gemini|"
    r"openai|anthropic|deepmind|mistral|deepseek|qwen|kimi|moonshot ai|manus|perplexity|"
    r"xai|grok|copilot|nemotron|language models?|machine learning|generative)\b",
    re.I,
)

MONEY = r"[$€£₹]\s?\d[\d,.]*\s?(?:[mbt]n?|k|million|billion|trillion|crore)?\b"
# First match wins, so the order matters.
CATEGORIES = [
    (
        "Funding",
        re.compile(
            rf"\b(?:raises?|raised|raising|lands?|secures?|closes?|bags?|nabs?)\b[^.]{{0,40}}{MONEY}"
            r"|\bseries [a-h]\b|\b(?:seed|funding|financing|investment) round\b|\bfundrais\w+"
            r"|\bvaluation\b|\bvalued at\b|\bacquir(?:es?|ed|ing)\b|\bacquisition\b|\bipo\b",
            re.I,
        ),
    ),
    (
        "Security",
        re.compile(
            r"\b(?:cyber\w*|security|vulnerabilit\w+|hack\w*|breach\w*|malware|jailbreak\w*|"
            r"prompt injection|exploits?|encryption|cryptograph\w+)\b",
            re.I,
        ),
    ),
    (
        "Open Source",
        re.compile(r"\bopen[- ](?:source|weights?|models?)\b|\bopen-sourc\w+", re.I),
    ),
    ("Agents", re.compile(r"\bagent(?:s|ic)?\b|\bmcp\b", re.I)),
    (
        "Models",
        re.compile(
            r"\b(?:models?|llms?|gpt-?[\d.]+\w*|gemini \d\S*|opus|sonnet|haiku|benchmarks?|"
            r"reasoning|multimodal)\b",
            re.I,
        ),
    ),
]


def plain(value):
    """Text without tags or doubled spaces. The words themselves are never changed."""
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", value or "", flags=re.I | re.S)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    return re.sub(r"\s+", " ", text).strip()


def clean_link(link):
    """The address without tracking tags or a trailing slash, to spot repeats."""
    parts = urlsplit(link.strip())
    query = [
        (key, value)
        for key, value in parse_qsl(parts.query)
        if not key.lower().startswith("utm_")
    ]
    return urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), urlencode(query), "")
    )


def categorize(title, summary, tags):
    # The headline decides first: a summary often mentions a second topic in passing.
    for text in (title, f"{summary} {' '.join(tags)}"):
        for name, pattern in CATEGORIES:
            if pattern.search(text):
                return name
    return "Enterprise"


def read_entry(source, entry, ai_only, now):
    """Return one feed entry as an app story, or None if it should not be shown."""
    link = (entry.get("link") or "").strip()
    title = plain(entry.get("title"))
    published = entry.get("published_parsed") or entry.get("updated_parsed")
    if not title or not published or not re.match(r"https?://[^\s/]", link):
        return None
    if SKIP_LINK.search(link):
        return None

    summary = plain(entry.get("summary"))
    if summary == title or len(summary) > MAX_SUMMARY:
        # Some feeds repeat the headline here, and some put in the whole article. Neither is
        # a summary, and cutting an article short would change the publisher's words.
        summary = ""
    tags = [tag.get("term") or "" for tag in entry.get("tags") or []]
    if ai_only and not ABOUT_AI.search(" ".join([title, summary, *tags])):
        return None

    moment = dt.datetime(*published[:6], tzinfo=dt.timezone.utc)
    url = clean_link(link)
    return {
        "id": hashlib.sha256(url.encode()).hexdigest()[:12],
        "headline": title,
        "summary": summary,
        "why_it_matters": "",
        "category": categorize(title, summary, tags),
        "source_name": source,
        "source_url": link,
        "beehiiv_url": None,
        "edition": "hourly",
        "published_at": min(moment, now).isoformat(timespec="seconds"),
    }


def read_feed(feed, now):
    source, url, ai_only = feed
    try:
        response = requests.get(url, headers=HEADERS, timeout=20)
        response.raise_for_status()
        entries = feedparser.parse(response.content).entries
    except Exception as error:  # One bad feed must not stop the others.
        print(f"::warning title=Feed skipped::{source} {url}: {type(error).__name__}: {error}")
        return None
    if not entries:
        print(f"::warning title=Feed skipped::{source} {url}: it has no entries")
        return None
    stories = [read_entry(source, entry, ai_only, now) for entry in entries]
    return [story for story in stories if story]


def is_current(story, now):
    days = KEEP_FUNDING_DAYS if story["category"] == "Funding" else KEEP_DAYS
    return dt.datetime.fromisoformat(story["published_at"]) > now - dt.timedelta(days=days)


def merge(fresh, earlier, now):
    """Newest first, one per address and headline. Fresh copies replace earlier ones."""
    kept, seen = [], set()
    for story in [*fresh, *earlier]:
        headline = re.sub(r"\W+", " ", story["headline"]).strip().lower()
        if not is_current(story, now) or story["id"] in seen or headline in seen:
            continue
        seen.update((story["id"], headline))
        kept.append(story)
    kept.sort(key=lambda story: story["published_at"], reverse=True)
    # When there are too many, drop the oldest other stories before any funding story.
    extra = len(kept) - MAX_STORIES
    for story in reversed(kept[:]):
        if extra <= 0:
            break
        if story["category"] != "Funding":
            kept.remove(story)
            extra -= 1
    return kept[:MAX_STORIES]


def load_earlier(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))["stories"]
    except FileNotFoundError:
        return []
    except (ValueError, KeyError, TypeError) as error:
        print(f"::warning title=Starting afresh::{path.name} was unreadable: {error}")
        return []


def main(path):
    now = dt.datetime.now(dt.timezone.utc)
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda feed: read_feed(feed, now), FEEDS))
    if not any(result is not None for result in results):
        print("::error::No feed could be read, so the stories were left as they are")
        return 1

    earlier = load_earlier(path)
    stories = merge([story for result in results for story in result or []], earlier, now)
    for (source, url, _), result in zip(FEEDS, results):
        print(f"{source}: {'failed' if result is None else len(result)} ({url})")
    if stories == earlier:
        print("No new stories")
        return 0

    known = {story["id"] for story in earlier}
    feed = {
        "updated_at": now.isoformat(timespec="seconds"),
        "edition": "hourly",
        "total_stories": len(stories),
        "stories": stories,
    }
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(feed, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)
    funding = sum(story["category"] == "Funding" for story in stories)
    new = sum(story["id"] not in known for story in stories)
    print(f"{new} new, {len(stories)} in total, {funding} about funding")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
