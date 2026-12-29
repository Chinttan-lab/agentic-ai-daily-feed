import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { FEEDS } from './collect.js';
import { MAX_NEW, MAX_TRIES, PAGES, problem, updateCompanies } from './companies.js';
import worker from './worker.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const LATER = NOW + 10 * 60_000;
const [NEWS, NOTES, CHANGELOG] = PAGES.map(({ url }) => url);

const post = (slug, date, title = `Post ${slug}`) =>
  `<p><time dateTime="${date}">x</time></p><h2>${title}</h2><a href="/news/${slug}">Read</a>`;
const ARTICLE =
  '<meta property="og:title" content="Lab&#x27;s Model 5"/><meta property="og:description" content="It costs $2."/>' +
  '<div data-article-body="true"><p>Now in the API.</p><figure>Chart 99</figure></div>';
const note = (title, text) => `### ${title}\n\n${text}\n\n`;
const change = (title, text) => `**December 2026**\n\n**${title}**\n\n${text}\n\n`;
const pages = (change = {}) => ({
  [NEWS]: post('old', '2026-09-01'),
  [`${NEWS}/new`]: ARTICLE,
  [NOTES]: `# Release notes\n\n## December\n\n${note('Old note', 'Old words.')}`,
  [CHANGELOG]: `# Changelog\n\n**December 2026**\n\n**Old entry**\n\nOld words here.\n\n`,
  ...change,
});

const GOOD = {
  news: true,
  headline: 'Perplexity adds image search',
  summary:
    'Developers can now ask for pictures through a new endpoint. Perplexity caps each reply at 10 results and bills it like any other search.',
  category: 'Agents',
};
const reply = (story) =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify(story) }],
    stop_reason: 'end_turn',
    usage: {},
  });
/** Serves the pages, and Claude's answers. Returns what Claude was sent. */
function web(served, answer = () => reply(GOOD)) {
  mock.restoreAll();
  const asked = [];
  mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('anthropic.com')) {
      const request = JSON.parse(init.body);
      // breaking.js asks about a list of stories.
      if (request.output_config.format?.schema.properties.stories) return reply({ stories: [] });
      asked.push(request);
      return answer(asked.length);
    }
    const page = served[url];
    return page === undefined ? new Response('', { status: 404 }) : new Response(page);
  });
  return asked;
}
const given = (request) => JSON.parse(request.messages[0].content);
const firstLook = async () => {
  web(pages());
  return (await updateCompanies(null, 'key', NOW)).state;
};
const IMAGES = change('Image search', 'As of today the API returns up to 10 images.') + pages()[CHANGELOG];

afterEach(() => mock.restoreAll());

describe('company pages', () => {
  it('writes nothing about what was there at the first look', async () => {
    const asked = web(pages());
    const { state, stories } = await updateCompanies(null, 'key', NOW);
    assert.deepEqual([stories, asked, state.errors], [[], [], []]);
    assert.deepEqual(Object.keys(state.seen).sort(), [NEWS, NOTES, CHANGELOG].sort());
  });

  it('writes a story about a new changelog entry, once', async () => {
    const before = await firstLook();
    const asked = web(pages({ [CHANGELOG]: IMAGES }));
    const { state, stories } = await updateCompanies(before, 'key', LATER);
    assert.equal(asked.length, 1);
    assert.deepEqual(given(asked[0]), {
      company: 'Perplexity',
      title: 'Image search',
      text: 'As of today the API returns up to 10 images.',
    });
    const [{ id, ...story }] = stories;
    assert.match(id, /^[0-9a-f]{12}$/);
    assert.deepEqual(story, {
      headline: GOOD.headline,
      summary: GOOD.summary,
      why_it_matters: '',
      category: 'Agents',
      source_name: 'Perplexity',
      source_url: 'https://docs.perplexity.ai/docs/resources/changelog',
      beehiiv_url: null,
      edition: 'hourly',
      published_at: '2026-12-29T12:10:00+00:00',
      ai_written: true,
    });
    const again = await updateCompanies(state, 'key', LATER + 10 * 60_000);
    assert.deepEqual([again.stories, asked.length], [[], 1]);
  });

  it('does not take an entry with an edited title or edited words for a new one', async () => {
    const before = await firstLook();
    const asked = web(
      pages({
        [CHANGELOG]: change('Better title', 'Old words here.'),
        [NOTES]: note('Old note', 'Better words.'),
      }),
    );
    await updateCompanies(before, 'key', LATER);
    assert.equal(asked.length, 0);
  });

  it("reads a news item's own page, and only if it is recent", async () => {
    const asked = web(pages({ [NEWS]: post('new', '2026-12-28') + post('old', '2026-09-01') }), () =>
      reply({ ...GOOD, headline: 'Lab ships Model 5', summary: GOOD.summary.replace('10 results', '$2') }),
    );
    const { stories } = await updateCompanies(null, 'key', NOW);
    assert.equal(asked.length, 1);
    assert.equal(given(asked[0]).title, "Lab's Model 5");
    assert.equal(given(asked[0]).text, 'It costs $2.\n\nNow in the API.');
    assert.equal(stories[0].source_url, `${NEWS}/new`);
  });

  it('skips a note about something that the news page announced', async () => {
    const before = await firstLook();
    const asked = web(pages({ [NOTES]: note('Model 5', `See ${NEWS}/new.`) + note('Old note', 'Old words.') }));
    await updateCompanies(before, 'key', LATER);
    assert.equal(asked.length, 0);
  });

  it('leaves out what is not news', async () => {
    const before = await firstLook();
    web(pages({ [CHANGELOG]: IMAGES }), () => reply({ ...GOOD, news: false }));
    const { state, stories } = await updateCompanies(before, 'key', LATER);
    assert.deepEqual([stories, state.tries], [[], {}]);
  });

  it('says what is wrong and asks again, then gives up after a few checks', async () => {
    let state = await firstLook();
    const asked = web(pages({ [CHANGELOG]: IMAGES }), () =>
      reply({ ...GOOD, summary: GOOD.summary.replace('10', '25') }),
    );
    for (let check = 1; check <= MAX_TRIES + 2; check += 1) {
      const result = await updateCompanies(state, 'key', NOW + check * 10 * 60_000);
      assert.deepEqual(result.stories, []);
      ({ state } = result);
    }
    assert.equal(asked.length, 2 * MAX_TRIES);
    assert.match(asked[1].messages[2].content, /has the number 25/);
  });

  it('tries again later when Claude or a page fails', async () => {
    const before = await firstLook();
    web(pages({ [CHANGELOG]: IMAGES, [NOTES]: undefined }), () =>
      Response.json({ error: { message: 'account 123' } }, { status: 400 }),
    );
    const failed = await updateCompanies(before, 'key', LATER);
    assert.deepEqual(failed.state.errors.map(({ error }) => error).sort(), ['Claude HTTP 400', 'HTTP 404']);
    assert.deepEqual(failed.state.seen[NOTES], before.seen[NOTES]);
    web(pages({ [CHANGELOG]: IMAGES }));
    const { stories } = await updateCompanies(failed.state, 'key', LATER + 10 * 60_000);
    assert.equal(stories.length, 1);
  });

  it('uses nothing when a page seems to have been rebuilt', async () => {
    const before = await firstLook();
    const many = Array.from({ length: MAX_NEW + 1 }, (_, n) => change(`Entry ${n}`, `Words ${n}`)).join('');
    const asked = web(pages({ [CHANGELOG]: many }));
    const { state } = await updateCompanies(before, 'key', LATER);
    assert.equal(asked.length, 0);
    assert.match(state.errors[0].error, /new entries at once/);
  });

  it('waits ten minutes between checks, and does nothing without a key', async () => {
    const state = await firstLook();
    assert.equal((await updateCompanies(state, 'key', NOW + 2 * 60_000)).state, state);
    assert.equal((await updateCompanies(state, undefined, LATER)).state, state);
  });
});

describe('checking a story', () => {
  const source = 'The endpoint returns up to 10 images for one query and is billed as one standard request.';
  const wrong = (change) => problem({ ...GOOD, ...change }, source);

  it('accepts new words with known numbers', () => assert.equal(wrong({}), ''));
  it('refuses unknown numbers', () => {
    assert.match(wrong({ headline: 'Perplexity adds 3 endpoints' }), /number 3/);
  });
  it('refuses copied words', () => {
    const summary = `Perplexity says it is new for developers. ${source}`;
    assert.match(wrong({ summary }), /copies "the endpoint returns up to 10 images for one"/);
  });
  it('refuses the wrong length or format', () => {
    assert.match(wrong({ summary: 'Too short.' }), /too short/);
    assert.match(wrong({ headline: '' }), /needs a headline/);
    assert.match(wrong({ summary: `${GOOD.summary} Use \`v1\`.` }), /plain text/);
  });
});

describe('the watcher', () => {
  it('publishes a company story, though no feed changed', async () => {
    const data = new Map();
    const NEWS_STORE = {
      put: async (key, value) => data.set(key, value),
      get: async (key, type) => (type === 'json' ? JSON.parse(data.get(key) ?? null) : data.get(key)),
    };
    const env = { NEWS: NEWS_STORE, ANTHROPIC_API_KEY: 'key' };
    // What the X cards left behind.
    data.set('x', JSON.stringify({ posts: [{ text: 'A post' }], tried_at: 5 }));
    const feed = (site) => `<rss><channel><item><title>A</title><link>https://${site}/a</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
    const feeds = Object.fromEntries(FEEDS.map(({ url, sites }) => [url, feed(sites[0])]));
    mock.method(console, 'warn', () => {});
    web({ ...feeds, ...pages() });
    await worker.scheduled({}, env);
    assert.doesNotMatch(data.get('x'), /A post/);

    const companies = JSON.parse(data.get('companies'));
    data.set('companies', JSON.stringify({ ...companies, tried_at: 0 }));
    web({ ...feeds, ...pages({ [CHANGELOG]: IMAGES }) });
    await worker.scheduled({}, env);
    const { stories } = await (await worker.fetch(new Request('https://a.example/hourly.json'), env)).json();
    assert.deepEqual(stories.map(({ headline }) => headline).sort(), ['A', GOOD.headline]);
    const status = await (await worker.fetch(new Request('https://a.example/status'), env)).json();
    assert.ok(status.companies_checked_at);
    assert.deepEqual(status.companies_failed, []);
  });
});
