# agentic-ai-daily-feed

Public files for the Agentic AI Daily app.

| File | Written by |
| --- | --- |
| `feed.json` on `main` | The newsroom, after each of the three daily editions |
| `hourly.json` on the `hourly` branch | `collector/cli.js`, run by the "Hourly news" workflow |
| `privacy-policy.html` | By hand. GitHub Pages serves it. |

## Stories between editions

`collector/collect.js` reads the feeds listed in it. It runs in two places:

- **The watcher** (`worker.js`) runs on Cloudflare every two minutes and serves `/hourly.json`. `/status` shows when it last checked and which feeds failed. Changes to `collector/` on `main` deploy it, using the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets.
- **The backup** (`cli.js`) runs on GitHub up to three times an hour. It writes to the `hourly` branch, so it never collides with the newsroom's pushes to `main`.

If a feed fails, the others still update. The watcher asks each publisher only for what changed since its last check.

The collector reads feeds only, never article pages. The headline and summary are the publisher's own words, with its name and a link. Stories stay for 3 days, and funding stories for 21.

The watcher needs Cloudflare's Workers Paid plan, from $5 a month. The backup is free.

### Sources left out, as of 2026-12-23

| Source | Why |
| --- | --- |
| Yahoo News | [Terms](https://legal.yahoo.com/us/en/frontier/terms/otos/index.html) bar automated collection and commercial use |
| TechRadar | [Terms](https://futureplc.com/terms-and-conditions-us) bar robots, and commercial use without a license |
| Bloomberg, Financial Times | Paywalled. Bloomberg's site also refuses automated readers |
| Reuters | No official public feed found. Its terms (read in a 2021 copy) bar commercial use without written consent |
| ET Entrepreneur | Its site refuses automated readers |
| VentureBeat | Has a feed, but its terms could not be read yet |
| X | [Paid API](https://docs.x.com/x-api/getting-started/pricing), $0.005 for each post read |
| Google News | [Terms](https://www.google.com/intl/en_us/terms_google_news.html) allow personal use only |
| PR Newswire, Tech.eu, [Crunchbase News](https://about.crunchbase.com/docs/terms-of-service), MIT Technology Review, SiliconANGLE | Terms bar commercial reuse |
| xAI (Grok), DeepSeek, Kimi, Manus, Perplexity | No working feed found. Their news appears when a listed source covers it |

[TechCrunch's feed terms](https://techcrunch.com/rss-terms-of-use) allow news readers, on condition that the text is unchanged, credited and linked, and that no advertising is put in the feed. Do not rewrite its text.

The Tribune [offers its feeds publicly](https://www.tribuneindia.com/rss-feeds) and states no terms for them there or in its [terms page](https://www.tribuneindia.com/terms-and-condition). Its paid articles are skipped.

Before adding a source, read its terms.

## Tests

```bash
cd collector
npm ci
npm test
```
