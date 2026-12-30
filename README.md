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

For publishers' feeds, the collector never opens article pages. The headline and summary are the publisher's own words, with its name and a link. A story must link to one of the publisher's own sites, listed as `sites` beside each feed, so a feed that moves shows as failed in `/status`. Stories stay for 3 days, and funding stories for 21, up to the newest 30.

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

### Pictures

The app shows a stock photo when one suits a headline. For other stories `pictures.js` has a picture made (Chintan's choice, 2026-12-29), served at `/pictures/<story id>.jpg`. `pictures` in `/hourly.json` lists them, for edition stories too.

- Claude Haiku chooses a scene of plain objects that stands for the story, FLUX.2 klein draws it on Cloudflare, and Haiku then rejects a drawing with writing, people, logos or obvious mistakes. Never people, places or the news scene itself: nobody may take one for a news photo. The app labels each "AI picture".
- `photo-rules.js` is a copy of the app's own list of headlines that have a photo. Copy changes over.
- Limits: 40 US cents a month (`MAX_PER_MONTH`, approved by Chintan on 2026-12-30), added up from what each answer really cost. Also 25 stories a UTC day, so that the drawing fits Cloudflare's free daily allowance. Only stories under two days old, newest first, and those over a day old stop at 10 a day so that a backlog leaves room for new ones.
- A story gets 5 tries, and each scene 3 drawings, because drawing is free. The check judges what a reader would notice on a phone: it once turned down a good picture for faint marks on a toy ship, and the story stayed bare. The next scene is told what was wrong with the last.
- Chintan asked for a cheaper way (2026-12-30). Claude Sonnet cost about seven times as much, for scenes that tell a little more. Haiku needs the parts of the instructions about color and something happening: without them its scenes were dull.
- A story without a picture keeps the app's headline poster. The GitHub backup makes none. `/status` shows the tries today, the month's cost, any error, and `pictures_missing`: the stories of the last 24 hours that readers see without a picture, with the reason.
- To read sample scenes before a change goes live: `ANTHROPIC_API_KEY=... node try-pictures.js`.

### Funding deals

`deal.js` reads the round out of a funding story's headline and summary, for the app's funding cards, and puts it in a `deal` field: `amount`, `amount_note` ("Over", "Nearly", "About", "Up to"), `round`, `lead` and `valuation`. The last three are empty when the text does not say.

- It uses fixed patterns, not AI, so it costs nothing and cannot invent a figure. Every detail can be checked against the words on the same card.
- When something is unclear it is left out. Without a clear amount there is no `deal`, and the app shows an ordinary story. Acquisitions, debt, contracts, rumors and investors' own funds get none.
- To see what it reads in the live stories: `node try-deals.js`. Add any headline it gets wrong to `deal.test.js`.

The watcher needs Cloudflare's Workers Paid plan, from $5 a month. The backup is free.

### Stories from company pages

`companies.js` writes short stories about xAI's (now SpaceXSI) and Perplexity's own announcements, because those companies publish no feed. Chintan chose this on 2026-12-29, in place of cards that showed posts from X.

- Every ten minutes the watcher reads xAI's [news](https://spacexsi.com/news) and [release notes](https://docs.grok.com/developers/release-notes), and Perplexity's [changelog](https://docs.perplexity.ai/docs/resources/changelog). For each new entry, Claude Haiku decides whether it is news and writes a headline and summary in our own words.
- These stories have `ai_written: true`, and the app must say so. The source is always credited and linked.
- A story is thrown away if it has a number that the announcement does not, or nine words in a row from it. The model is told why and asked once more, over up to three checks.
- The changelogs give no day, so the first look at a page only notes what is there. When more than six entries are new at once, the page was probably rebuilt, and none is used.
- `/status` shows the last check and any page that failed. The GitHub backup does not write these stories.
- To read samples before a change goes live: `ANTHROPIC_API_KEY=... node try-companies.js`. The "Try company stories" workflow does the same.

Site terms, read 2026-12-29. This is our own reading, not legal advice.

| Company | Used | Why |
| --- | --- | --- |
| xAI (SpaceXSI) | Yes | [robots.txt](https://spacexsi.com/robots.txt) signals `ai-input=yes`. Its [usage policy](https://spacexsi.com/legal/acceptable-use-policy) bars "unauthorized" automated access, so stop if it objects. |
| Perplexity | Yes | The [robots.txt](https://docs.perplexity.ai/robots.txt) of its docs signals `ai-input=yes`. Its main terms could not be opened. |
| DeepSeek | No | [Terms](https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html), 3.5(3), bar robots that copy its content. Permission to be asked. |
| Kimi | No | [Terms](https://platform.kimi.ai/docs/agreement/modeluse.md), 3.4(9), bar extracting data other than through the API, and cover its website and docs. Permission to be asked. |
| Manus | No | Its terms would not load |

### X

`x.js` looks for xAI's own post about a story from its news page, and puts the post's address in `x_url` so that the app can link to it. It uses X's [paid API](https://docs.x.com/x-api/getting-started/pricing) and the `X_BEARER_TOKEN` secret.

- It searches only while such a story is showing, about three days each. X charges $0.005 for a post, normally once a day, so this should cost a few US cents a month.
- The watcher adds up what it reads and stops for the month before $10 (`MONTHLY_DOLLARS`, Chintan's limit). `/status` then shows "monthly limit reached". It is an estimate, so compare it with X's console now and then.
- Do not set a low spending limit in X's console: the newsroom posts through the same X account, and could be blocked too.
- Never write stories from the text of posts. X's [agreement](https://docs.x.com/developer-terms/agreement) allows changing posts only to format them, and bars derivative works. The text is never stored, logged or served.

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
| DeepSeek, Kimi, Manus | No working feed found. See [Stories from company pages](#stories-from-company-pages) |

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
