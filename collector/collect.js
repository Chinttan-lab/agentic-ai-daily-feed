// Collects AI news from publishers' own feeds, in the shape the app reads.
//
// It shows each publisher's own headline and one-line summary, unchanged, with its name
// and a link. It never opens article pages, so it cannot copy an article or get around a
// paywall. See README.md for why each source is, or is not, in the list.
//
// worker.js runs this every two minutes on Cloudflare. cli.js runs it on GitHub as a backup.

import { createHash } from 'node:crypto';
import { decodeHTML, decodeXML } from 'entities';
import { XMLParser } from 'fast-xml-parser';
import { addDeals } from './deal.js';

const COMMUNITY = 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/';
const TRIBUNE = 'https://publish.tribuneindia.com/newscategory/';

// Every address on the .google ending belongs to Google.
const GOOGLE = ['google', 'google.com'];

// A story is used only if it links to one of its publisher's own sites. aiOnly keeps only
// stories about AI. category files every story in a feed under one topic, for feeds that hold
// nothing else. A story in two feeds is kept from the first one listed.
export const FEEDS = [
  { source: 'OpenAI', sites: ['openai.com'], url: 'https://openai.com/news/rss.xml' },
  // These three publish no feed. The community feeds link to their own sites.
  { source: 'Anthropic', sites: ['anthropic.com'], url: `${COMMUNITY}feed_anthropic_news.xml` },
  {
    source: 'Claude',
    sites: ['claude.com', 'claude.dev', 'anthropic.com'],
    url: `${COMMUNITY}feed_claude.xml`,
  },
  { source: 'AI at Meta', sites: ['meta.com'], url: `${COMMUNITY}feed_meta_ai.xml` },
  { source: 'Google DeepMind', sites: GOOGLE, url: 'https://deepmind.google/blog/rss.xml' },
  {
    source: 'Google',
    sites: GOOGLE,
    url: 'https://blog.google/innovation-and-ai/technology/ai/rss/',
  },
  { source: 'Mistral AI', sites: ['mistral.ai'], url: 'https://mistral.ai/news/rss' },
  { source: 'NVIDIA', sites: ['nvidia.com'], url: 'https://blogs.nvidia.com/feed/', aiOnly: true },
  {
    source: 'TechCrunch',
    sites: ['techcrunch.com'],
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
  },
  // These four bring the funding rounds. Silicon Canals covers other tech news too.
  {
    source: 'TechCrunch',
    sites: ['techcrunch.com'],
    url: 'https://techcrunch.com/category/venture/feed/',
    aiOnly: true,
  },
  {
    source: 'TechCrunch',
    sites: ['techcrunch.com'],
    url: 'https://techcrunch.com/tag/fundraising/feed/',
    aiOnly: true,
  },
  {
    source: 'EU-Startups',
    sites: ['eu-startups.com'],
    url: 'https://www.eu-startups.com/category/fundin/feed/',
    aiOnly: true,
    category: 'Funding',
  },
  {
    source: 'Silicon Canals',
    sites: ['siliconcanals.com'],
    url: 'https://siliconcanals.com/feed/',
    aiOnly: true,
  },
  {
    source: 'The Rundown AI',
    sites: ['therundown.ai', 'therundownai.beehiiv.com'],
    url: 'https://rss.beehiiv.com/feeds/2R3C6Bt5wj.xml',
  },
  { source: 'AI Weekly', sites: ['aiweekly.co'], url: 'https://aiweekly.co/feed' },
  {
    source: 'The Tribune',
    sites: ['tribuneindia.com'],
    url: `${TRIBUNE}science-technology/feed/`,
    aiOnly: true,
  },
  {
    source: 'The Tribune',
    sites: ['tribuneindia.com'],
    url: `${TRIBUNE}business/feed/`,
    aiOnly: true,
  },
];

// Customer stories and paid articles are advertising rather than news.
const SKIP_LINK =
  /\/customer-stories\/|\/customers\/|\/advertorial[-\w]*\/|\/brand-connect\/|\/impact-feature\//i;
const SPONSORED = /[([]sponsored[)\]]/i;
// WordPress adds this line to the end of a summary. It repeats the headline and the credit.
const FEED_FOOTER = /\s*The post .+ appeared first on .+$/;

const HOUR = 60 * 60 * 1000;
const KEEP_DAYS = 3;
// Funding rounds are rarer, so they stay long enough to fill their topic. Google Play
// wants news to be under 30 days old.
const KEEP_FUNDING_DAYS = 21;
export const MAX_STORIES = 80;
// Leaves room for the other topics, because funding stories stay so much longer.
export const MAX_FUNDING = 30;
const MAX_SUMMARY = 600;
const MAX_HEADLINE = 300;
/** Far more than any feed holds. Reading stops there. */
const MAX_BYTES = 10_000_000;

const USER_AGENT = 'Mozilla/5.0 (compatible; NewsFeedReader/1.0)';

const ABOUT_AI =
  /\b(ai|a\.i\.|artificial intelligence|agentic|llms?|gpt[-\w.]*|chatgpt|claude|gemini|openai|anthropic|deepmind|mistral|deepseek|qwen|kimi|moonshot ai|manus|perplexity|xai|grok|copilot|nemotron|language models?|machine learning|generative)\b/i;

const MONEY = String.raw`[$€£₹]\s?\d[\d,.]*\s?(?:[mbt]n?|k|million|billion|trillion|crore)?\b`;
// First match wins, so the order matters.
const CATEGORIES = [
  [
    'Funding',
    new RegExp(
      String.raw`\b(?:raises?|raised|raising|lands?|secures?|closes?|bags?|nabs?)\b[^.]{0,40}${MONEY}` +
        String.raw`|\bseries [a-h]\b|\b(?:seed|funding|financing|investment) round\b|\bfundrais\w+` +
        String.raw`|\bvaluation\b|\bvalued at\b|\bacquir(?:es?|ed|ing)\b|\bacquisition\b|\bipo\b`,
      'i',
    ),
  ],
  [
    'Security',
    /\b(?:cyber\w*|security|vulnerabilit\w+|hack\w*|breach\w*|malware|jailbreak\w*|prompt injection|exploits?|encryption|cryptograph\w+)\b/i,
  ],
  ['Open Source', /\bopen[- ](?:source|weights?|models?)\b|\bopen-sourc\w+/i],
  ['Agents', /\bagent(?:s|ic)?\b|\bmcp\b/i],
  [
    'Models',
    /\b(?:models?|llms?|gpt-?[\d.]+\w*|gemini \d\S*|opus|sonnet|haiku|benchmarks?|reasoning|multimodal)\b/i,
  ],
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  cdataPropName: '#cdata',
  parseTagValue: false,
  parseAttributeValue: false,
  // xmlText decodes the text instead. The parser gives up on feeds with many entities.
  processEntities: false,
});

const list = (value) => (value === undefined ? [] : [value].flat());

/** The text of an XML element. CDATA is already literal, and the rest needs decoding once. */
function xmlText(node) {
  const value = list(node)[0];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'object') return decodeXML(String(value));
  return decodeXML(String(value['#text'] ?? '')) + list(value['#cdata']).join('');
}

// Control characters, and marks that make text read in a different order than it is written.
const HIDDEN = /[\0-\x08\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;

/** Text without tags or doubled spaces. The words themselves are never changed. */
export function plain(value) {
  const text = value
    .replace(/<(script|style)\b[^]*?(?:<\/\1>|$)/gi, ' ')
    .replace(/<[^<>]+>/g, ' ');
  return decodeHTML(text).replace(HIDDEN, '').replace(/\s+/g, ' ').trim();
}

/** The address without tracking tags or a trailing slash, to spot repeats. */
function cleanLink(link) {
  const url = new URL(link);
  const query = new URLSearchParams(
    [...url.searchParams].filter(([key, value]) => value && !key.toLowerCase().startsWith('utm_')),
  ).toString();
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${query && `?${query}`}`;
}

export function categorize(title, summary, tags) {
  // The headline decides first: a summary often mentions a second topic in passing.
  for (const text of [title, `${summary} ${tags.join(' ')}`]) {
    const match = CATEGORIES.find(([, pattern]) => pattern.test(text));
    if (match) return match[0];
  }
  return 'Enterprise';
}

const timestamp = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, '+00:00');

function entryLink(entry) {
  const links = list(entry.link);
  const atom = links.find((link) => link?.['@href'] && (link['@rel'] ?? 'alternate') === 'alternate');
  return (atom ? decodeXML(atom['@href']) : xmlText(entry.link)).trim();
}

/** The address if it is a safe one on the publisher's own site, else null. */
export function ownLink(link, sites) {
  if (!URL.canParse(link)) return null;
  const url = new URL(link);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const own = sites.some((site) => url.hostname === site || url.hostname.endsWith(`.${site}`));
  return own ? url.href : null;
}

/** The text of an answer, unless it is far larger than it should be. */
export async function readText(response, limit = MAX_BYTES) {
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('it is too large');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** One feed entry as an app story, or null if it should not be shown. */
function readEntry({ source, sites, aiOnly, category }, entry, now) {
  const link = ownLink(entryLink(entry), sites);
  const title = plain(xmlText(entry.title));
  const date = entry.pubDate ?? entry.published ?? entry['dc:date'] ?? entry.updated;
  const published = Date.parse(xmlText(date).trim());
  if (!title || title.length > MAX_HEADLINE || Number.isNaN(published)) return null;
  if (!link || SKIP_LINK.test(link)) return null;
  if (SPONSORED.test(title)) return null;

  let summary = plain(xmlText(entry.description ?? entry.summary));
  // Longer text is a whole article, footer or not.
  if (summary.length < 5000) summary = summary.replace(FEED_FOOTER, '');
  // Some feeds repeat the headline here, and some put in the whole article. Neither is a
  // summary, and cutting an article short would change the publisher's words.
  if (summary === title || summary.length > MAX_SUMMARY) summary = '';
  const tags = list(entry.category).map((tag) => decodeXML(tag?.['@term'] ?? '') || xmlText(tag));
  if (aiOnly && !ABOUT_AI.test([title, summary, ...tags].join(' '))) return null;

  return {
    id: createHash('sha256').update(cleanLink(link)).digest('hex').slice(0, 12),
    headline: title,
    summary,
    why_it_matters: '',
    category: category ?? categorize(title, summary, tags),
    source_name: source,
    source_url: link,
    beehiiv_url: null,
    edition: 'hourly',
    published_at: timestamp(Math.min(published, now)),
  };
}

export function parseFeed(feed, xml, now) {
  const root = parser.parse(xml);
  const entries = list(root.rss?.channel?.item ?? root.feed?.entry ?? root['rdf:RDF']?.item);
  if (!entries.length) throw new Error('it has no entries');
  // A changed address must show up as a failed feed, not as a publisher gone quiet.
  if (!entries.some((entry) => ownLink(entryLink(entry), feed.sites))) {
    throw new Error("no entry links to the publisher's own site");
  }
  return entries.map((entry) => readEntry(feed, entry, now)).filter(Boolean);
}

/**
 * Reads one feed. `seen` is what the publisher said last time to identify that copy of the
 * feed, so an unchanged feed costs them almost nothing to answer.
 */
async function readFeed(feed, seen, now) {
  const headers = { 'User-Agent': USER_AGENT };
  if (seen?.etag) headers['If-None-Match'] = seen.etag;
  if (seen?.modified) headers['If-Modified-Since'] = seen.modified;
  try {
    const response = await fetch(feed.url, { headers, signal: AbortSignal.timeout(20_000) });
    if (response.status === 304) return { stories: [], seen };
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return {
      stories: parseFeed(feed, await readText(response), now),
      seen: {
        etag: response.headers.get('etag'),
        modified: response.headers.get('last-modified'),
      },
    };
  } catch (error) {
    // One bad feed must not stop the others.
    return { stories: [], seen, error: String(error?.message ?? error) };
  }
}

function isCurrent(story, now) {
  const days = story.category === 'Funding' ? KEEP_FUNDING_DAYS : KEEP_DAYS;
  return Date.parse(story.published_at) > now - days * 24 * HOUR;
}

/** Newest first, one per address and headline. Fresh copies replace earlier ones. */
export function merge(fresh, earlier, now) {
  const seen = new Set();
  const current = [];
  // Our own line and our "Breaking" mark are not in the publisher's feed, so they are carried over.
  const before = new Map(earlier.map((story) => [story.id, story]));
  for (const story of [...fresh, ...earlier]) {
    const headline = story.headline.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!isCurrent(story, now) || seen.has(story.id) || seen.has(headline)) continue;
    seen.add(story.id).add(headline);
    const old = before.get(story.id);
    const same = old?.headline === story.headline && old.summary === story.summary;
    current.push({
      ...story,
      ...(same && old.why_it_matters && { why_it_matters: old.why_it_matters }),
      ...(old?.breaking_until && { breaking_until: old.breaking_until }),
    });
  }
  current.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  let funding = 0;
  const kept = current.filter(
    ({ category }) => category !== 'Funding' || (funding += 1) <= MAX_FUNDING,
  );
  // When there are too many, drop the oldest other stories before any funding story.
  for (let i = kept.length - 1; i >= 0 && kept.length > MAX_STORIES; i -= 1) {
    if (kept[i].category !== 'Funding') kept.splice(i, 1);
  }
  return kept.slice(0, MAX_STORIES);
}

/**
 * Reads every feed and returns the new list of stories. `changed` is false when it matches
 * the earlier list. Throws when no feed could be read, so the caller keeps what it has.
 */
export async function collect(earlier = [], seen = {}, now = Date.now()) {
  const results = await Promise.all(FEEDS.map((feed) => readFeed(feed, seen[feed.url], now)));
  const failed = FEEDS.flatMap(({ source, url }, i) =>
    results[i].error ? [{ source, url, error: results[i].error }] : [],
  );
  if (failed.length === FEEDS.length) throw new Error(`No feed could be read: ${failed[0].error}`);

  const stories = addDeals(merge(results.flatMap((result) => result.stories), earlier, now));
  return {
    feed: {
      updated_at: timestamp(now),
      edition: 'hourly',
      total_stories: stories.length,
      stories,
    },
    changed: JSON.stringify(stories) !== JSON.stringify(earlier),
    failed,
    seen: Object.fromEntries(FEEDS.map(({ url }, i) => [url, results[i].seen])),
  };
}
