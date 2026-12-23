import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import collect

NOW = dt.datetime(2026, 12, 23, 20, tzinfo=dt.timezone.utc)


def item(title="A model ships", link="https://example.com/a", summary="It is faster.",
         date="Wed, 23 Dec 2026 18:00:00 +0000", tags=()):
    return (
        f"<item><title>{title}</title><link>{link}</link><description>{summary}</description>"
        f"<pubDate>{date}</pubDate>{''.join(f'<category>{tag}</category>' for tag in tags)}</item>"
    )


def read(*items, ai_only=False):
    body = f"<rss version='2.0'><channel>{''.join(items)}</channel></rss>".encode()
    with mock.patch.object(collect.requests, "get", return_value=mock.Mock(content=body)):
        return collect.read_feed(("Example", "https://example.com/feed", ai_only), NOW)


def story(number, category="Models", hours=1):
    return {
        "id": str(number), "headline": f"Story {number}", "category": category,
        "published_at": (NOW - dt.timedelta(hours=hours)).isoformat(),
    }


class ReadFeed(unittest.TestCase):
    def test_keeps_the_publishers_words_and_link(self):
        link = "https://example.com/a/?utm_source=rss"
        [result] = read(item("Lab&#8217;s model", link, "&lt;p&gt;It is  faster.&lt;/p&gt;"))
        self.assertEqual(result["headline"], "Lab’s model")
        self.assertEqual(result["summary"], "It is faster.")
        self.assertEqual(result["source_url"], link)
        self.assertEqual(result["edition"], "hourly")
        self.assertEqual(result["published_at"], "2026-12-23T18:00:00+00:00")

    def test_leaves_out_a_repeated_headline_or_a_whole_article(self):
        stories = read(item(summary="A model ships"), item(summary="word " * 300))
        self.assertEqual([s["summary"] for s in stories], ["", ""])

    def test_drops_items_it_cannot_show(self):
        self.assertEqual(
            read(
                item(title=""),
                item(date=""),
                item(link="javascript:alert(1)"),
                item(link="https://openai.com/business/customer-stories/x"),
            ),
            [],
        )

    def test_filters_general_feeds_to_ai(self):
        stories = read(
            item("Stripe fund closes", summary="A new fund."),
            item("Aries lands $500M", tags=["Venture", "AI"]),
            ai_only=True,
        )
        self.assertEqual([s["headline"] for s in stories], ["Aries lands $500M"])

    def test_a_future_date_becomes_now(self):
        [result] = read(item(date="Fri, 25 Dec 2026 00:00:00 +0000"))
        self.assertEqual(result["published_at"], NOW.isoformat())

    def test_a_failing_feed_is_skipped(self):
        with mock.patch.object(collect.requests, "get", side_effect=OSError("down")):
            self.assertIsNone(collect.read_feed(("Example", "https://example.com", False), NOW))


class Categories(unittest.TestCase):
    def test_real_headlines(self):
        for title, expected in {
            "AI rollup startup Aries Global lands $500M in nondilutive funding": "Funding",
            "OpenAI reportedly raises an additional $11 billion at a $1.25 trillion valuation": "Funding",
            "Modelence raises $3M to smooth out the vibe-coding stack": "Funding",
            "Clixie AI completes seed round led by CitySide Ventures": "Funding",
            "Friend's AI pendant now does errands for a whopping $999 a month": "Enterprise",
            "Bernie Sanders raises alarm about AI": "Enterprise",
            "OpenAI is loosening restrictions on its models for cybersecurity pros": "Security",
            "Cognition brings its AI coding agent Devin to iPhone and iPad": "Agents",
            "Introducing Claude Opus 5.6 and Claude Sonnet 5.6": "Models",
        }.items():
            with self.subTest(title):
                self.assertEqual(collect.categorize(title, "", []), expected)

    def test_the_headline_outranks_the_summary(self):
        self.assertEqual(
            collect.categorize("New reasoning model", "From a lab that raised $5M", []), "Models"
        )


class Merge(unittest.TestCase):
    def test_newest_first_without_repeats(self):
        same_headline = {**story(3), "headline": "STORY 1!"}
        merged = collect.merge([story(1), same_headline], [story(1), story(2, hours=0)], NOW)
        self.assertEqual([s["id"] for s in merged], ["2", "1"])

    def test_funding_stays_longer(self):
        old = [story(1, hours=24 * 10), story(2, "Funding", 24 * 10), story(3, "Funding", 24 * 22)]
        self.assertEqual([s["id"] for s in collect.merge([], old, NOW)], ["2"])

    def test_a_full_list_drops_other_stories_first(self):
        many = [story(n, hours=n / 10) for n in range(collect.MAX_STORIES)]
        merged = collect.merge(many, [story("f", "Funding", 200)], NOW)
        self.assertEqual(len(merged), collect.MAX_STORIES)
        self.assertEqual(merged[-1]["id"], "f")


class Main(unittest.TestCase):
    def run_main(self, path, result):
        with mock.patch.object(collect, "read_feed", return_value=result):
            return collect.main(path)

    def test_writes_once_and_survives_an_outage(self):
        now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "hourly.json"
            fresh = [{**story(1), "published_at": now}]
            self.assertEqual(self.run_main(path, fresh), 0)
            written = path.read_text()
            self.assertEqual(json.loads(written)["total_stories"], 1)
            self.assertEqual(self.run_main(path, fresh), 0)
            self.assertEqual(self.run_main(path, None), 1)
            self.assertEqual(path.read_text(), written)


if __name__ == "__main__":
    unittest.main()
