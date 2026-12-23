# agentic-ai-daily-feed

Public files for the Agentic AI Daily app.

| File | Written by |
| --- | --- |
| `feed.json` on `main` | The newsroom, after each of the three daily editions |
| `hourly.json` on the `hourly` branch | `collector/collect.py`, run by the "Hourly news" workflow |
| `privacy-policy.html` | By hand. GitHub Pages serves it. |

## Hourly stories

Three times an hour the workflow reads the feeds listed in `collector/collect.py`. New stories go to the `hourly` branch, so they never collide with the newsroom's pushes to `main`. If a feed fails, the others still update and the run shows a warning.

The collector reads feeds only, never article pages. The headline and summary are the publisher's own words, with its name and a link. Stories stay for 3 days, and funding stories for 21.

It needs no keys or paid services.

### Sources left out, as of 2026-12-23

| Source | Why |
| --- | --- |
| Yahoo News | [Terms](https://legal.yahoo.com/us/en/frontier/terms/otos/index.html) bar automated collection and commercial use |
| TechRadar | [Terms](https://futureplc.com/terms-and-conditions-us) bar robots, and commercial use without a license |
| Bloomberg, Financial Times | Paywalled. Bloomberg's site also refuses automated readers |
| X | [Paid API](https://docs.x.com/x-api/getting-started/pricing), $0.005 for each post read |
| Google News | [Terms](https://www.google.com/intl/en_us/terms_google_news.html) allow personal use only |
| PR Newswire, Tech.eu, Crunchbase News, MIT Technology Review, SiliconANGLE | Terms bar commercial reuse |
| xAI (Grok), DeepSeek, Kimi, Manus, Perplexity | No working feed found. Their news appears when a listed source covers it |

[TechCrunch's feed terms](https://techcrunch.com/rss-terms-of-use) allow news readers, on condition that the text is unchanged, credited and linked, and that no advertising is put in the feed. Do not rewrite its text.

Before adding a source, read its terms.

## Tests

```bash
pip install -r collector/requirements.txt
python -m unittest discover -s collector
```
