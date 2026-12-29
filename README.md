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

The collector reads feeds only, never article pages. The headline and summary are the publisher's own words, with its name and a link. Stories stay for 3 days, and funding stories for 21, up to the newest 30.

### Why it matters

Publishers supply no "Why it matters" line, so `why.js` asks Claude Haiku for one, from the headline and summary alone. The line goes in `why_it_matters`, apart from the publisher's words, which stay unchanged. The app must show it as ours and AI-written: TechCrunch's terms allow only its own feed content, unmodified.

- A line is thrown away if it has a number the story does not, or the wrong length or format. The model is told why and asked once more, over up to three checks. Then the story goes without.
- If the Claude API fails, stories still publish at once, and the next check tries again. `/status` shows the error.
- It needs the `ANTHROPIC_API_KEY` secret in this repository's Actions settings. There is no daily limit. On 2026-12-24 it wrote lines for all 44 live stories for about half a US cent, so 40 stories a day cost well under $1 a month. Set a monthly limit in the Claude Console.
- The GitHub backup writes no lines.
- To read sample lines before a change goes live: `ANTHROPIC_API_KEY=... node try-why.js`.

### Breaking news

`breaking.js` marks the rare major story with `breaking_until`, a time four hours ahead. Until then the app gives it a red "Breaking" label and pins it to the top of "All" (Chintan's choice, 2026-12-29).

- Claude Haiku judges each new story once, from the headline and summary. The kinds that can count are listed at the top of the file: a flagship model launch, a round or takeover of $1 billion or more, a serious breach, a law or order that is decided, a big outage, or a chief executive leaving.
- Code keeps the limits: at most 2 in any 24 hours, only news under 6 hours old, and one mark for one event. Feeds that give only a date get 24 hours.
- If the Claude API fails nothing is marked, stories still publish, and `/status` shows `breaking_error`. The GitHub backup marks nothing.
- The mark is ours and sits in its own field. The publisher's words stay unchanged.
- To see which past stories would have been marked: `ANTHROPIC_API_KEY=... node try-breaking.js`, after fetching the `hourly` branch. The "Try breaking news" workflow does this when `breaking.js` changes in a pull request.

### Funding deals

`deal.js` reads the round out of a funding story's headline and summary, for the app's funding cards, and puts it in a `deal` field: `amount`, `amount_note` ("Over", "Nearly", "About", "Up to"), `round`, `lead` and `valuation`. The last three are empty when the text does not say.

- It uses fixed patterns, not AI, so it costs nothing and cannot invent a figure. Every detail can be checked against the words on the same card.
- When something is unclear it is left out. Without a clear amount there is no `deal`, and the app shows an ordinary story. Acquisitions, debt, contracts, rumors and investors' own funds get none.
- To see what it reads in the live stories: `node try-deals.js`. Add any headline it gets wrong to `deal.test.js`.

The watcher needs Cloudflare's Workers Paid plan, from $5 a month. The backup is free.

### X

`x.js` reads the X accounts of xAI, DeepSeek, Kimi, Manus and Perplexity, which publish no feed (Chintan's choice, 2026-12-29). It uses X's [paid API](https://docs.x.com/x-api/getting-started/pricing) and the `X_BEARER_TOKEN` secret.

- The watcher looks for new posts every ten minutes. Once an hour it reads the last three days again, so deleted posts disappear. If that fails for a day, no posts are shown. `/status` gives the last check and any error.
- A post, a picture and an account cost $0.005, $0.005 and $0.01, normally once a day each. The watcher adds this up and stops for the month at $10 (`MONTHLY_DOLLARS`). It is an estimate, so compare it with X's console now and then. Do not set a low spending limit there: the newsroom posts through the same X account, and could be blocked too.
- Replies, reposts and quotes are left out, and so are posts too long to show whole on a small phone.
- The "Try X" workflow shows what a change would find. Its logs are public, so it never prints the text of a post.

X's [policy](https://docs.x.com/developer-terms/policy), [agreement](https://docs.x.com/developer-terms/agreement) and [display rules](https://docs.x.com/developer-terms/display-requirements), read 2026-12-29, ask for this:

- Post text is not for public copies. Keep it out of this repository, its logs, the `hourly` branch and `hourly.json`. `/x.json` answers only the app's own requests. That header keeps out casual copying, but it is not a secret.
- Each post is shown whole and unchanged, with the account's picture, name and @username, the X logo, the time, and a link to the post. No AI note, share or save button goes on it.
- Ads are clearly separate from posts.
- The use matches what the X developer account declared. Pay-per-use covers apps "with a limited number of end-users", and beyond that X asks for an Enterprise plan. Chintan will write to X about this once the app has a real user base.

### Sources left out, as of 2026-12-24

| Source | Why |
| --- | --- |
| Yahoo News | [Terms](https://legal.yahoo.com/us/en/frontier/terms/otos/index.html) bar automated collection and commercial use |
| TechRadar | [Terms](https://futureplc.com/terms-and-conditions-us) bar robots, and commercial use without a license |
| Bloomberg, Financial Times | Paywalled. Bloomberg's site also refuses automated readers |
| Reuters | No official public feed found. Its terms (read in a 2021 copy) bar commercial use without written consent |
| ET Entrepreneur | Its site refuses automated readers |
| [AI Insider](https://theaiinsider.tech/terms-and-conditions/), [FinSMEs](https://www.finsmes.com/terms-conditions), [Tech Funding News](https://techfundingnews.com/terms-of-use/), [GeekWire](https://www.geekwire.com/termsofuse/), [Entrackr](https://entrackr.com/page/terms-of-use), [Inc42](https://inc42.com/terms-and-conditions/), [YourStory](https://yourstory.com/terms-and-conditions), [BetaKit](https://betakit.com/terms-of-use.md) | Funding news, but their terms bar automated reading, commercial reuse or both without written consent |
| [Pulse 2.0](https://pulse2.com/terms-of-service/), [AlleyWatch](https://www.alleywatch.com/terms-and-conditions/), [VC News Daily](https://vcnewsdaily.com/terms.php), [The SaaS News](https://www.thesaasnews.com/terms-conditions/), [Startup Daily](https://www.startupdaily.net/terms-conditions/), [DealStreetAsia](https://www.dealstreetasia.com/rss-feeds/) | Funding news, but reuse or commercial use needs their permission |
| GlobeNewswire | Its financing feed is mostly mining and drug companies: none of its 20 releases on 2026-12-21 was about AI |
| VentureBeat | Has a feed, but its terms could not be read yet |
| Google News | [Terms](https://www.google.com/intl/en_us/terms_google_news.html) allow personal use only |
| PR Newswire, Tech.eu, [Crunchbase News](https://about.crunchbase.com/docs/terms-of-service), MIT Technology Review, SiliconANGLE | Terms bar commercial reuse |
| xAI (Grok), DeepSeek, Kimi, Manus, Perplexity | No working feed found, so their posts are read from [X](#x) |

[TechCrunch's feed terms](https://techcrunch.com/rss-terms-of-use) allow news readers, on condition that the text is unchanged, credited and linked, and that no advertising is put in the feed. Do not rewrite its text.

The Tribune [offers its feeds publicly](https://www.tribuneindia.com/rss-feeds) and states no terms for them there or in its [terms page](https://www.tribuneindia.com/terms-and-condition). Its paid articles are skipped.

[Silicon Canals' terms](https://siliconcanals.com/terms-conditions/) allow credited excerpts and links, and it offers its feed publicly. EU-Startups offers its feed in its site footer. No terms for it were found, and the site says "All rights reserved", so remove it if they ask.

None of the sources' terms that were read allow their photos to be shown, so the collector ignores images. Google's [press page](https://www.blog.google/press/) allows only the images on that page.

Before adding a source, read its terms.

## Tests

```bash
cd collector
npm ci
npm test
```
