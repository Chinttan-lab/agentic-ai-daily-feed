import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { ACCOUNTS, currentPosts, MAX_LINES, MONTHLY_DOLLARS, updateX } from './x.js';
import worker from './worker.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const MINUTE = 60_000;
const at = (minutesAgo) => new Date(NOW - minutesAgo * MINUTE).toISOString();
const USER = { id: 'u', name: 'Lab', username: 'lab', profile_image_url: 'https://pbs.twimg.com/a_normal.jpg' };
const post = (id, extra = {}) => ({ id, author_id: 'u', text: `Post ${id}`, created_at: at(60), ...extra });
const answer = (data, media = []) => ({ data, includes: { users: [USER], media } });
const x = (body, status = 200) =>
  mock.method(globalThis, 'fetch', async () => Response.json(body, { status }));
const params = (request) => new URL(request.arguments[0]).searchParams;
const ids = ({ posts }) => posts.map(({ id }) => id);

afterEach(() => mock.restoreAll());

describe('reading X', () => {
  it('asks for three days of original posts from every account', async () => {
    const requests = x(answer([post('1')]));
    const state = await updateX(null, 'key', NOW);
    const [request] = requests.mock.calls;
    assert.equal(request.arguments[1].headers.authorization, 'Bearer key');
    assert.equal(params(request).get('start_time'), '2026-12-26T12:00:00Z');
    const query = params(request).get('query');
    for (const name of ACCOUNTS) assert.ok(query.includes(`from:${name}`));
    assert.match(query, /\) -is:reply -is:retweet -is:quote$/);
    assert.deepEqual(state.posts, [
      {
        id: '1',
        text: 'Post 1',
        links: [],
        author: { name: 'Lab', username: 'lab', picture: 'https://pbs.twimg.com/a_bigger.jpg' },
        media: null,
        edited: false,
        published_at: at(60),
      },
    ]);
  });

  it('does nothing without a key, or too soon', async () => {
    const requests = x(answer([post('1')]));
    assert.deepEqual((await updateX(null, undefined, NOW)).posts, []);
    const state = await updateX(null, 'key', NOW);
    assert.equal(await updateX(state, 'key', NOW + 2 * MINUTE), state);
    assert.equal(requests.mock.callCount(), 1);
  });

  it('adds new posts between full checks, and drops deleted ones at the next', async () => {
    x(answer([post('1'), post('2')]));
    let state = await updateX(null, 'key', NOW);
    mock.restoreAll();
    const requests = x(answer([post('3', { created_at: at(-5) })]));
    state = await updateX(state, 'key', NOW + 10 * MINUTE);
    assert.equal(params(requests.mock.calls[0]).get('start_time'), '2026-12-29T11:55:00Z');
    assert.deepEqual(ids(state), ['3', '1', '2']);
    mock.restoreAll();
    x(answer([post('3', { created_at: at(-5) }), post('1')]));
    state = await updateX(state, 'key', NOW + 60 * MINUTE);
    assert.deepEqual(ids(state), ['3', '1']);
  });

  it('shows the newest version of an edited post', async () => {
    x(answer([post('1')]));
    const state = await updateX(null, 'key', NOW);
    mock.restoreAll();
    x(answer([post('2', { edit_history_tweet_ids: ['1', '2'] })]));
    const { posts } = await updateX(state, 'key', NOW + 10 * MINUTE);
    assert.deepEqual(posts.map(({ id, edited }) => [id, edited]), [['2', true]]);
  });

  it('keeps the whole text of a long post, with its links, and decodes it once', async () => {
    const url = 'https://t.co/abc';
    const text = `Q&amp;A &lt;live&gt;\n${'word '.repeat(60)}${url}`;
    const urls = [{ url, display_url: 'lab.example/news' }];
    x(answer([post('1', { text: 'Q&amp;A…', note_tweet: { text, entities: { urls } } })]));
    const [{ text: shown, links }] = (await updateX(null, 'key', NOW)).posts;
    assert.equal(shown, `Q&A <live>\n${'word '.repeat(60)}${url}`);
    assert.deepEqual(links, [{ url, display: 'lab.example/news' }]);
  });

  it('leaves out a post that is too long to show whole', async () => {
    x(answer([post('1', { text: 'line\n'.repeat(MAX_LINES + 1) }), post('2')]));
    assert.deepEqual(ids(await updateX(null, 'key', NOW)), ['2']);
  });

  it('shows a picture in place of its link', async () => {
    const extra = {
      text: 'Look https://t.co/pic',
      entities: { urls: [{ url: 'https://t.co/pic', display_url: 'pic.x.com/pic', media_key: 'm' }] },
      attachments: { media_keys: ['m'] },
    };
    const media = [{ media_key: 'm', type: 'video', preview_image_url: 'https://pbs.twimg.com/p.jpg', width: 16, height: 9 }];
    x(answer([post('1', extra)], media));
    const [{ text, media: shown }] = (await updateX(null, 'key', NOW)).posts;
    assert.equal(text, 'Look');
    assert.deepEqual(shown, { url: 'https://pbs.twimg.com/p.jpg', width: 16, height: 9, alt: '', video: true, count: 1 });
  });

  it('keeps the posts for a day when X fails, and gives only its short reason', async () => {
    x(answer([post('1')]));
    let state = await updateX(null, 'key', NOW);
    mock.restoreAll();
    x({ title: 'Unauthorized', detail: 'app 123' }, 401);
    state = await updateX(state, 'key', NOW + 10 * MINUTE);
    assert.equal(state.error, 'HTTP 401 Unauthorized');
    assert.equal(currentPosts(state, NOW + 20 * MINUTE).length, 1);
    assert.equal(currentPosts(state, NOW + 24 * 60 * MINUTE).length, 0);
  });
});

describe('the cost', () => {
  it('counts each post, picture and account once a day', async () => {
    x(answer([post('1'), post('2')]));
    let state = await updateX(null, 'key', NOW);
    assert.equal(state.dollars.toFixed(3), '0.020');
    state = await updateX(state, 'key', NOW + 60 * MINUTE);
    assert.equal(state.dollars.toFixed(3), '0.020');
    state = await updateX(state, 'key', NOW + 24 * 60 * MINUTE);
    assert.equal(state.dollars.toFixed(3), '0.040');
  });

  it('stops at the monthly limit and starts again the next month', async () => {
    x(answer([post('1')]));
    const state = { ...(await updateX(null, 'key', NOW)), dollars: MONTHLY_DOLLARS };
    const stopped = await updateX(state, 'key', NOW + 60 * MINUTE);
    assert.equal(stopped.error, 'monthly limit reached');
    assert.equal(globalThis.fetch.mock.callCount(), 1);
    const january = await updateX(stopped, 'key', Date.parse('2027-01-01T00:05:00Z'));
    assert.equal(january.error, null);
    assert.ok(january.dollars < 1);
  });
});

describe('the watcher', () => {
  const env = (state) => ({ NEWS: { get: async (key) => (key === 'x' ? state : null) } });
  const get = (state, headers) =>
    worker.fetch(new Request('https://w.example/x.json', { headers }), env(state));

  it('gives posts to the app only, and lets nobody keep a copy', async () => {
    const state = { posts: [{ id: '1' }], all_at: Date.now() };
    assert.equal((await get(state, {})).status, 403);
    const response = await get(state, { 'x-app': 'agentic-ai-daily' });
    assert.deepEqual(await response.json(), { posts: [{ id: '1' }] });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });

  it('gives an empty list before the first check', async () => {
    assert.deepEqual(await (await get(null, { 'x-app': 'agentic-ai-daily' })).json(), { posts: [] });
  });
});
