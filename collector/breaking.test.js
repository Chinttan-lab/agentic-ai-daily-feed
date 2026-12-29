import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { markBreaking, MAX_AGE_HOURS, MAX_PER_DAY, PIN_HOURS } from './breaking.js';
import { FEEDS, merge } from './collect.js';
import worker from './worker.js';

const NOW = Date.parse('2026-12-29T15:20:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hoursAgo) => new Date(NOW - hoursAgo * HOUR).toISOString();
const story = (id, extra = {}) => ({
  id,
  headline: `Story ${id}`,
  summary: '',
  why_it_matters: '',
  source_name: 'Example',
  category: 'Models',
  published_at: at(0.1),
  ...extra,
});
const MAJOR = { kind: 'model_launch', major: true, repeat: false };
const answer = (verdicts, stop_reason = 'end_turn') =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify({ stories: verdicts }) }],
    stop_reason,
    usage: {},
  });
const asked = (call) => JSON.parse(JSON.parse(call.arguments[1].body).messages[0].content);
/** Gives every story in a request the same verdict. */
const claude = (verdict) =>
  mock.method(globalThis, 'fetch', async (_url, init) =>
    answer(asked({ arguments: [_url, init] }).stories.map(({ id }) => ({ id, ...verdict }))),
  );
const marked = ({ stories }) => stories.filter((s) => s.breaking_until).map(({ id }) => id);

afterEach(() => mock.restoreAll());

describe('marking breaking news', () => {
  it('marks a major story for a few hours', async () => {
    claude(MAJOR);
    const result = await markBreaking([story('a')], [], 'key', NOW);
    assert.equal(Date.parse(result.stories[0].breaking_until), NOW + PIN_HOURS * HOUR);
    assert.deepEqual([result.marked, result.judged], [1, ['a']]);
  });

  for (const [name, verdict] of [
    ['an ordinary story', { kind: 'model_launch', major: false, repeat: false }],
    ['a second story on one event', { ...MAJOR, repeat: true }],
    ['a story of no listed kind', { ...MAJOR, kind: 'none' }],
  ]) {
    it(`does not mark ${name}`, async () => {
      claude(verdict);
      const result = await markBreaking([story('a')], [], 'key', NOW);
      assert.deepEqual([result.marked, result.judged], [0, ['a']]);
    });
  }

  it('asks about each story once, and never about old news', async () => {
    const requests = claude(MAJOR);
    const stories = [
      story('new'),
      story('done'),
      story('old', { published_at: at(MAX_AGE_HOURS + 1) }),
      story('date-only', { published_at: '2026-12-29T00:00:00+00:00' }),
      story('yesterday', { published_at: '2026-12-28T00:00:00+00:00' }),
    ];
    await markBreaking(stories, ['done', 'gone'], 'key', NOW);
    assert.deepEqual(asked(requests.mock.calls[0]).stories.map(({ id }) => id), ['new', 'date-only']);
  });

  it('never marks more than the daily limit', async () => {
    const requests = claude(MAJOR);
    const many = Array.from({ length: MAX_PER_DAY + 3 }, (_, n) => story(`s${n}`));
    const first = await markBreaking(many, [], 'key', NOW);
    assert.equal(marked(first).length, MAX_PER_DAY);

    const later = [story('late', { published_at: at(-9) }), ...first.stories];
    const second = await markBreaking(later, first.judged, 'key', NOW + 10 * HOUR);
    assert.equal(second.marked, 0);
    assert.equal(requests.mock.callCount(), 1);

    const nextDay = [story('next', { published_at: at(-25) }), ...first.stories];
    assert.equal((await markBreaking(nextDay, first.judged, 'key', NOW + 25 * HOUR)).marked, 1);
  });

  it('tells Claude what is already marked', async () => {
    const requests = claude({ ...MAJOR, repeat: true });
    const old = story('a', { breaking_until: at(-2) });
    await markBreaking([story('b'), old], ['a'], 'key', NOW);
    assert.deepEqual(asked(requests.mock.calls[0]).already_marked.map(({ id }) => id), ['a']);
  });

  it('tries again after a failed request, but not after a refusal', async () => {
    mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 400 }));
    const failed = await markBreaking([story('a')], [], 'key', NOW);
    assert.deepEqual([failed.judged, failed.error, failed.marked], [[], 'HTTP 400', 0]);
    mock.restoreAll();
    mock.method(globalThis, 'fetch', async () => answer([], 'refusal'));
    assert.deepEqual((await markBreaking([story('a')], [], 'key', NOW)).judged, ['a']);
  });

  it('does nothing without a key', async () => {
    const requests = claude(MAJOR);
    assert.equal((await markBreaking([story('a')], [], undefined, NOW)).marked, 0);
    assert.equal(requests.mock.callCount(), 0);
  });
});

it('keeps the mark when the publisher edits the story', () => {
  const old = story('a', { breaking_until: at(-2) });
  const edited = { ...story('a'), headline: 'Corrected' };
  assert.equal(merge([edited], [old], NOW)[0].breaking_until, old.breaking_until);
});

it('the watcher publishes the mark with the story, and keeps it', async () => {
  const data = new Map();
  const NEWS = {
    put: async (key, value) => data.set(key, value),
    get: async (key, type) => (type === 'json' ? JSON.parse(data.get(key) ?? null) : data.get(key)),
  };
  let judgements = 0;
  mock.method(globalThis, 'fetch', async (url, init) => {
    const feed = FEEDS.find((one) => one.url === url);
    if (feed) {
      const date = new Date(Date.now() - 60_000).toUTCString();
      return new Response(
        `<rss><channel><item><title>An AI story</title><link>https://${feed.sites[0]}/a</link><pubDate>${date}</pubDate></item></channel></rss>`,
      );
    }
    // The "Why it matters" requests have no format.
    if (!JSON.parse(init.body).output_config.format) return new Response('', { status: 400 });
    judgements += 1;
    return answer(asked({ arguments: [url, init] }).stories.map(({ id }) => ({ id, ...MAJOR })));
  });
  mock.method(console, 'warn', () => {});
  const env = { NEWS, ANTHROPIC_API_KEY: 'key' };
  await worker.scheduled({}, env);
  await worker.scheduled({}, env);
  const response = await worker.fetch(new Request('https://news.example/hourly.json'), { NEWS });
  assert.ok((await response.json()).stories[0].breaking_until);
  assert.equal(judgements, 1);
});
