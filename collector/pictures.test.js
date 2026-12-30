import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { FEEDS } from './collect.js';
import { forget } from './kept.js';
import { hasPhoto } from './photo-rules.js';
import {
  addPictures,
  DRAWINGS,
  MAX_OLDER_PER_DAY,
  MAX_PER_CHECK,
  MAX_PER_DAY,
  MAX_PER_MONTH,
  MAX_TRIES,
} from './pictures.js';
import worker from './worker.js';

const NOW = Date.parse('2026-12-29T15:20:00Z');
const HOUR = 60 * 60 * 1000;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const story = (id, extra = {}) => ({
  id,
  headline: `Anthropic releases model ${id}`,
  summary: 'A summary.',
  source_url: `https://example.com/${id}`,
  published_at: new Date(NOW - HOUR).toISOString(),
  ...extra,
});
const many = (count) => Array.from({ length: count }, (_, index) => story(`s${index}`));

function setUp({ editions = [], verdict = 'OK', claude = 200, draw, tokens = 100 } = {}) {
  const data = new Map();
  const NEWS = {
    put: async (key, value) => data.set(key, value),
    get: async (key, type) => (type === 'json' ? JSON.parse(data.get(key) ?? null) : data.get(key)),
  };
  const run = mock.fn(draw ?? (async () => ({ image: JPEG })));
  const asked = [];
  mock.method(console, 'warn', () => {});
  mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('raw.githubusercontent.com')) return Response.json({ stories: editions });
    const feed = FEEDS.find((one) => one.url === url);
    if (feed) {
      const date = new Date(Date.now() - 60_000).toUTCString();
      return new Response(
        `<rss><channel><item><title>Hackers breach an AI bank</title><link>https://${feed.sites[0]}/a</link><pubDate>${date}</pubDate></item></channel></rss>`,
      );
    }
    if (!init?.body) return new Response('', { status: 404 });
    const body = JSON.parse(init.body);
    asked.push(body);
    if (claude !== 200) return new Response('{}', { status: claude });
    const text = body.system
      ? 'Idea: A thing happened\nScene: A large red ball resting on a small blue cushion.'
      : typeof verdict === 'function'
        ? verdict()
        : verdict;
    return Response.json({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: tokens, output_tokens: tokens },
    });
  });
  const env = { NEWS, AI: { run }, ANTHROPIC_API_KEY: 'key' };
  /** One check by the watcher, which saves the notes. */
  const checkNow = async (stories, now = NOW) => {
    const result = await addPictures(stories, env, now);
    data.set('pictures', JSON.stringify(result.state));
    return result;
  };
  return { env, data, run, asked, checkNow };
}

afterEach(() => {
  mock.restoreAll();
  forget();
});

describe('pictures', () => {
  it('draws for a story without a photo, once', async () => {
    const { data, run, asked, checkNow } = setUp();
    const { state, added } = await checkNow([story('a')]);
    assert.equal(added, 1);
    assert.deepEqual(Object.keys(state.made), ['a']);
    assert.deepEqual(data.get('picture:a'), Buffer.from(JPEG, 'base64'));
    assert.equal(asked[1].messages[0].content[0].source.data, JPEG);
    await checkNow([story('a')]);
    assert.equal(run.mock.callCount(), 1);
  });

  it('leaves out stories with a photo, a deal or an old date', async () => {
    const { run, checkNow } = setUp();
    await checkNow([
      story('a', { headline: 'Hackers breach a bank' }),
      story('b', { deal: { amount: '$1B' } }),
      story('c', { published_at: new Date(NOW - 49 * HOUR).toISOString() }),
      story('../d'),
    ]);
    assert.equal(run.mock.callCount(), 0);
  });

  it('draws one picture for a story that is in both files', async () => {
    const edition = story('e', { source_url: 'https://example.com/a/?utm=1' });
    const { run, checkNow } = setUp({ editions: [edition] });
    const { state } = await checkNow([story('a')]);
    assert.deepEqual(Object.keys(state.made), ['e']);
    assert.equal(run.mock.callCount(), 1);
  });

  it('uses the hourly picture when an edition carries the story later', async () => {
    const { data, run, checkNow } = setUp({
      editions: [story('e', { source_url: 'https://example.com/a' })],
    });
    data.set('pictures', JSON.stringify({ day: '2026-12-29', count: 1, made: { a: NOW }, tries: {} }));
    await checkNow([story('a')]);
    assert.equal(run.mock.callCount(), 0);
  });

  it('stops at the daily limit, and starts again the next day', async () => {
    const { run, checkNow } = setUp();
    const stories = many(MAX_PER_DAY + 5);
    await checkNow(stories);
    assert.equal(run.mock.callCount(), MAX_PER_CHECK);
    for (let round = 0; round < MAX_PER_DAY; round += 1) await checkNow(stories);
    assert.equal(run.mock.callCount(), MAX_PER_DAY);
    await checkNow(stories, NOW + 24 * HOUR);
    assert.equal(run.mock.callCount(), MAX_PER_DAY + MAX_PER_CHECK);
  });

  it('counts the tries before it draws', async () => {
    let saved;
    const { data, checkNow } = setUp({
      draw: async () => {
        saved = JSON.parse(data.get('pictures')).count;
        return { image: JPEG };
      },
    });
    await checkNow([story('a')]);
    assert.equal(saved, 1);
  });

  it('draws a scene again when the first drawing is rejected', async () => {
    const verdicts = ['NO: letters', 'OK'];
    const { asked, checkNow } = setUp({ verdict: () => verdicts.shift() });
    const { state, added } = await checkNow([story('a')]);
    assert.deepEqual([added, state.count, state.missing], [1, 1, []]);
    assert.equal(asked.filter((body) => body.system).length, 1);
  });

  it('tells the next try what was wrong, and lists the story as missing', async () => {
    const { asked, checkNow } = setUp({ verdict: 'NO: marks on the coins' });
    const { state } = await checkNow([story('a')]);
    assert.deepEqual(state.missing, [
      { id: 'a', tries: 1, problem: 'rejected: NO: marks on the coins' },
    ]);
    await checkNow([story('a')]);
    const scenes = asked.filter((body) => body.system).map((body) => body.messages[0].content);
    assert.doesNotMatch(scenes[0], /marks on the coins/);
    assert.match(scenes[1], /marks on the coins/);
  });

  it('keeps room in the day for new stories when there is a backlog', async () => {
    const { run, checkNow } = setUp();
    const old = many(20).map((one) => ({
      ...one,
      published_at: new Date(NOW - 30 * HOUR).toISOString(),
    }));
    for (let round = 0; round < 10; round += 1) await checkNow(old);
    assert.equal(run.mock.callCount(), MAX_OLDER_PER_DAY);
    const { state } = await checkNow([...old, story('new')]);
    assert.ok(state.made.new);
  });

  it("never spends more than the month's money, and starts again the next month", async () => {
    const { checkNow, run } = setUp({ tokens: 3000 });
    let state;
    for (let day = 1; day <= 31; day += 1) {
      const at = Date.parse(`2027-01-${String(day).padStart(2, '0')}T12:00:00Z`);
      const stories = many(MAX_PER_DAY).map((one) => ({
        ...one,
        id: `${one.id}-${day}`,
        source_url: `https://example.com/${one.id}-${day}`,
        published_at: new Date(at - HOUR).toISOString(),
      }));
      for (let round = 0; round < 10; round += 1) ({ state } = await checkNow(stories, at));
    }
    assert.ok(state.spent > MAX_PER_MONTH * 0.95 && state.spent <= MAX_PER_MONTH, state.spent);
    const before = run.mock.callCount();
    await checkNow(
      [story('feb', { published_at: '2027-02-01T11:00:00Z' })],
      Date.parse('2027-02-01T12:00:00Z'),
    );
    assert.equal(run.mock.callCount(), before + 1);
  });

  it('throws away a rejected picture, and gives up after a few tries', async () => {
    const { data, run, checkNow } = setUp({ verdict: 'NO: garbled letters on a sign' });
    for (let round = 0; round < MAX_TRIES + 2; round += 1) {
      const { state } = await checkNow([story('a')]);
      assert.deepEqual([state.made, state.error], [{}, null]);
    }
    assert.equal(run.mock.callCount(), MAX_TRIES * DRAWINGS);
    assert.equal(data.has('picture:a'), false);
  });

  it('notes a fault in the drawing service', async () => {
    const { checkNow } = setUp({
      draw: async () => {
        throw new Error('out of capacity');
      },
    });
    assert.equal((await checkNow([story('a')])).state.error, 'out of capacity');
  });

  it("does not count the drawing service's own filter as a fault", async () => {
    const { checkNow } = setUp({
      draw: async () => {
        throw new Error('3030: Your output has been flagged. Please choose another prompt');
      },
    });
    const { state } = await checkNow([story('a')]);
    assert.deepEqual([state.made, state.tries.a, state.error], [{}, 1, null]);
  });

  it('tries again later when Claude fails, and draws nothing meanwhile', async () => {
    const { run, checkNow } = setUp({ claude: 529 });
    const { state } = await checkNow([story('a')]);
    assert.deepEqual([state.tries.a, state.count, state.error], [0, 0, 'Claude: HTTP 529']);
    assert.equal(run.mock.callCount(), 0);
  });

  it('forgets a picture before the stored copy expires', async () => {
    const { checkNow } = setUp();
    await checkNow([story('a')]);
    const { state } = await checkNow([], NOW + 7 * 24 * HOUR);
    assert.deepEqual(state.made, {});
  });

  it('costs nothing without the drawing service', async () => {
    const { env, asked } = setUp();
    assert.equal((await addPictures([story('a')], { ...env, AI: undefined }, NOW)).added, 0);
    assert.equal(asked.length, 0);
  });
});

it('knows which headlines have a photo', () => {
  assert.equal(hasPhoto('Hackers breach a bank'), true);
  assert.equal(hasPhoto('Investors return to venture capital'), true);
  assert.equal(hasPhoto('Fund closes with $56 million for investors'), false);
  assert.equal(hasPhoto('Anthropic releases new models'), false);
});

it('the watcher lists the picture with the stories, and serves it', async () => {
  const { env, data, run } = setUp({
    editions: [story('e', { published_at: new Date().toISOString() })],
  });
  await worker.scheduled({}, env);
  const get = (path) => worker.fetch(new Request(`https://news.example${path}`), env);
  assert.deepEqual((await (await get('/hourly.json')).json()).pictures, { e: '/pictures/e.jpg' });
  const picture = await get('/pictures/e.jpg');
  assert.equal(picture.headers.get('content-type'), 'image/jpeg');
  assert.equal((await picture.arrayBuffer()).byteLength, 7);
  assert.equal((await get('/pictures/none.jpg')).status, 404);
  assert.equal((await get('/pictures/..%2Ffeed.jpg')).status, 404);
  const status = await (await get('/status')).json();
  assert.deepEqual([status.pictures_today, status.pictures_error], [1, null]);
  assert.deepEqual(status.pictures_missing, []);
  // The next check keeps the list.
  await worker.scheduled({}, env);
  assert.equal(run.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(data.get('feed')).pictures, { e: '/pictures/e.jpg' });
});
