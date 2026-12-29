import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import {
  categorize, collect, FEEDS, MAX_FUNDING, MAX_STORIES, merge, ownLink, parseFeed, plain, readText,
} from './collect.js';
import { forget, keep } from './kept.js';
import worker from './worker.js';

const NOW = Date.UTC(2026, 11, 23, 20);
const HOUR = 60 * 60 * 1000;

const item = ({
  title = 'A model ships',
  link = 'https://example.com/a',
  summary = 'It is faster.',
  date = 'Wed, 23 Dec 2026 18:00:00 +0000',
  tags = [],
} = {}) =>
  `<item><title>${title}</title><link>${link}</link><description>${summary}</description>` +
  `<pubDate>${date}</pubDate>${tags.map((tag) => `<category>${tag}</category>`).join('')}</item>`;
const rss = (...items) => `<rss version="2.0"><channel>${items.join('')}</channel></rss>`;
const SITE = { source: 'Example', sites: ['example.com'] };
const read = (items, aiOnly = false) => parseFeed({ ...SITE, aiOnly }, rss(...items), NOW);

const story = (id, category = 'Models', hours = 1) => ({
  id: String(id),
  headline: `Story ${id}`,
  category,
  published_at: new Date(NOW - hours * HOUR).toISOString(),
});
const ids = (stories) => stories.map(({ id }) => id);

afterEach(() => {
  mock.restoreAll();
  forget();
});

describe('reading a feed', () => {
  it("keeps the publisher's words and link", () => {
    const link = 'https://example.com/a/?utm_source=rss&amp;id=1';
    const [result] = read([
      item({ title: 'Lab&#8217;s model', link, summary: '&lt;p&gt;R&amp;amp;D is  faster.&lt;/p&gt;' }),
    ]);
    assert.equal(result.headline, 'Lab’s model');
    assert.equal(result.summary, 'R&D is faster.');
    assert.equal(result.source_url, 'https://example.com/a/?utm_source=rss&id=1');
    assert.equal(result.edition, 'hourly');
    assert.equal(result.published_at, '2026-12-23T18:00:00+00:00');
  });

  it('reads CDATA and Atom', () => {
    const [cdata] = read([item({ title: '<![CDATA[Q&amp;A <b>today</b>]]>' })]);
    assert.equal(cdata.headline, 'Q&A today');
    const atom =
      '<feed><entry><title>One</title><link rel="self" href="https://example.com/x"/>' +
      '<link href="https://example.com/one"/><updated>2026-12-23T18:00:00Z</updated></entry></feed>';
    const [result] = parseFeed(SITE, atom, NOW);
    assert.equal(result.source_url, 'https://example.com/one');
  });

  it('gives a story the same id with or without tracking tags', () => {
    const [a, b] = read([item(), item({ link: 'https://example.com/a/?utm_medium=x' })]);
    assert.equal(a.id, b.id);
  });

  it('leaves out a repeated headline or a whole article', () => {
    const stories = read([
      item({ summary: 'A model ships' }),
      item({ summary: 'word '.repeat(300) }),
    ]);
    assert.deepEqual(stories.map(({ summary }) => summary), ['', '']);
  });

  it('drops items it cannot show, and advertising', () => {
    const stories = read([
      item({ title: '' }),
      item({ date: '' }),
      item({ link: 'javascript:alert(1)' }),
      item({ title: 'long '.repeat(100) }),
      item({ link: 'https://example.com/business/customer-stories/x' }),
      item({ link: 'https://www.example.com/news/advertorial-disclaimer/x' }),
    ]);
    assert.deepEqual(stories, []);
  });

  it('leaves out the line WordPress adds to a summary', () => {
    const footer =
      '&lt;p&gt;The post &lt;a href="https://example.com/a"&gt;A model ships&lt;/a&gt; appeared ' +
      'first on &lt;a href="https://example.com"&gt;Example&lt;/a&gt;.&lt;/p&gt;';
    const [result] = read([item({ summary: `&lt;p&gt;It is faster. […]&lt;/p&gt; ${footer}` })]);
    assert.equal(result.summary, 'It is faster. […]');
  });

  it('drops sponsored posts, and files a funding feed under Funding', () => {
    const stories = parseFeed(
      { ...SITE, aiOnly: true, category: 'Funding' },
      rss(
        item({ title: 'Catalonia backs an AI lab with €4.5 million' }),
        item({ title: 'Come to our AI summit (Sponsored)' }),
      ),
      NOW,
    );
    assert.deepEqual(stories.map(({ category }) => category), ['Funding']);
  });

  it('filters general feeds to AI', () => {
    const stories = read(
      [
        item({ title: 'Stripe fund closes', summary: 'A new fund.' }),
        item({ title: 'Aries lands $500M', tags: ['Venture', 'AI'] }),
      ],
      true,
    );
    assert.deepEqual(stories.map(({ headline }) => headline), ['Aries lands $500M']);
  });

  it('turns a future date into now', () => {
    const [result] = read([item({ date: 'Fri, 25 Dec 2026 00:00:00 +0000' })]);
    assert.equal(Date.parse(result.published_at), NOW);
  });
});

describe('a feed that someone has tampered with', () => {
  it("links only to the publisher's own site, over a safe connection", () => {
    const sites = ['example.com'];
    assert.equal(ownLink('https://news.example.com/a', sites), 'https://news.example.com/a');
    for (const link of [
      'https://example.com.evil.net/a',
      'https://notexample.com/a',
      'https://example.com@evil.net/a',
      'https://user:pass@example.com/a',
      'https://evil.net\\@example.com/a',
      'https://example.com:8443/a',
      'http://example.com/a',
      'javascript:alert(1)',
      '',
    ]) {
      assert.equal(ownLink(link, sites), null, link);
    }
    const stories = read([item(), item({ title: 'Claim your prize', link: 'https://evil.net/a' })]);
    assert.deepEqual(stories.map(({ headline }) => headline), ['A model ships']);
  });

  it('counts as failed when no link is its own', () => {
    assert.throws(() => read([item({ link: 'https://evil.net/a' })]), /own site/);
  });

  it('cannot hide or reorder words', () => {
    assert.equal(plain('Safe\u202e txt.exe\u0007 now'), 'Safe txt.exe now');
  });

  it('cannot stall the watcher with unclosed tags', () => {
    const start = performance.now();
    plain('<script'.repeat(300_000));
    plain('<a'.repeat(1_000_000));
    assert.ok(performance.now() - start < 2000);
  });

  it('cannot fill the memory', async () => {
    await assert.rejects(readText(new Response('x'.repeat(101)), 100), /too large/);
    assert.equal(await readText(new Response('é'.repeat(50)), 100), 'é'.repeat(50));
  });
});

it('keeps the stories for half a minute, but never an empty answer', async () => {
  forget();
  const store = mock.fn(async () => (store.mock.callCount() ? 'stories' : null));
  assert.equal(await keep(store, 0), null);
  assert.equal(await keep(store, 1), 'stories');
  assert.equal(await keep(store, 20_000), 'stories');
  assert.equal(store.mock.callCount(), 2);
  await keep(store, 40_000);
  assert.equal(store.mock.callCount(), 3);
});

describe('categories', () => {
  for (const [title, expected] of Object.entries({
    'AI rollup startup Aries Global lands $500M in nondilutive funding': 'Funding',
    'OpenAI reportedly raises an additional $11 billion at a $1.25 trillion valuation': 'Funding',
    'Modelence raises $3M to smooth out the vibe-coding stack': 'Funding',
    'Clixie AI completes seed round led by CitySide Ventures': 'Funding',
    "Friend's AI pendant now does errands for a whopping $999 a month": 'Enterprise',
    'Bernie Sanders raises alarm about AI': 'Enterprise',
    'OpenAI is loosening restrictions on its models for cybersecurity pros': 'Security',
    'Cognition brings its AI coding agent Devin to iPhone and iPad': 'Agents',
    'Introducing Claude Opus 5.6 and Claude Sonnet 5.6': 'Models',
  })) {
    it(title, () => assert.equal(categorize(title, '', []), expected));
  }

  it('lets the headline outrank the summary', () => {
    assert.equal(categorize('New reasoning model', 'From a lab that raised $5M', []), 'Models');
  });
});

describe('merging', () => {
  it('puts the newest first without repeats', () => {
    const repeat = { ...story(3), headline: 'STORY 1!' };
    assert.deepEqual(ids(merge([story(1), repeat], [story(1), story(2, 'Models', 0)], NOW)), ['2', '1']);
  });

  it('keeps funding longer', () => {
    const old = [story(1, 'Models', 240), story(2, 'Funding', 240), story(3, 'Funding', 528)];
    assert.deepEqual(ids(merge([], old, NOW)), ['2']);
  });

  it('leaves room for other topics', () => {
    const rounds = Array.from({ length: MAX_FUNDING + 5 }, (_, n) => story(n, 'Funding', n));
    const merged = merge(rounds, [story('m', 'Models', 70)], NOW);
    assert.equal(merged.length, MAX_FUNDING + 1);
    assert.equal(merged.at(-1).id, 'm');
    assert.equal(merged.at(-2).id, String(MAX_FUNDING - 1));
  });

  it('drops other stories first when the list is full', () => {
    const many = Array.from({ length: MAX_STORIES }, (_, n) => story(n, 'Models', n / 10));
    const merged = merge(many, [story('f', 'Funding', 200)], NOW);
    assert.equal(merged.length, MAX_STORIES);
    assert.equal(merged.at(-1).id, 'f');
  });
});

describe('the watcher', () => {
  const today = (url) => {
    const { sites } = FEEDS.find((feed) => feed.url === url);
    return item({ link: `https://${sites[0]}/a`, date: new Date().toUTCString() });
  };
  const store = () => {
    const data = new Map();
    return {
      data,
      put: mock.fn(async (key, value) => data.set(key, value)),
      get: async (key, type) => {
        const value = data.get(key) ?? null;
        return type === 'json' ? JSON.parse(value) : value;
      },
    };
  };
  const get = (path, NEWS) => worker.fetch(new Request(`https://news.example${path}`), { NEWS });

  it('publishes, then asks only for what changed', async () => {
    const NEWS = store();
    const requests = mock.method(globalThis, 'fetch', async (url, { headers }) =>
      headers['If-None-Match']
        ? new Response(null, { status: 304 })
        : new Response(rss(today(url)), { headers: { etag: '"1"' } }),
    );
    await worker.scheduled({}, { NEWS });
    const first = await (await get('/hourly.json', NEWS)).json();
    assert.equal(first.total_stories, 1);

    await worker.scheduled({}, { NEWS });
    assert.equal(requests.mock.calls.at(-1).arguments[1].headers['If-None-Match'], '"1"');
    assert.deepEqual(await (await get('/hourly.json', NEWS)).json(), first);
    const writes = NEWS.put.mock.calls.filter(({ arguments: [key] }) => key === 'feed');
    assert.equal(writes.length, 1);
  });

  it('carries on when one feed fails, and reports it', async () => {
    const NEWS = store();
    mock.method(console, 'warn', () => {});
    mock.method(globalThis, 'fetch', async (url) => {
      if (url === FEEDS[0].url) throw new Error('down');
      return new Response(rss(today(url)));
    });
    await worker.scheduled({}, { NEWS });
    const status = await (await get('/status', NEWS)).json();
    assert.deepEqual(status.failed.map(({ source }) => source), ['OpenAI']);
    assert.equal((await get('/hourly.json', NEWS)).status, 200);
  });

  it('keeps the stories when every feed fails', async () => {
    mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }));
    await assert.rejects(collect([story(1)]), /No feed could be read: HTTP 500/);
  });

  it('answers clearly before the first check and for other addresses', async () => {
    assert.equal((await get('/hourly.json', store())).status, 503);
    assert.equal((await get('/', store())).status, 404);
  });
});
