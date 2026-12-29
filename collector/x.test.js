import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { addPosts, MONTHLY_DOLLARS } from './x.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const LATER = NOW + 10 * 60_000;
const OURS = { id: 'a', ai_written: true, source_url: 'https://spacexsi.com/news/model-5' };
const OTHERS = [
  { id: 'b', source_url: 'https://spacexsi.com/news/model-5' },
  { id: 'c', ai_written: true, source_url: 'https://docs.perplexity.ai/docs/resources/changelog' },
];
const x = (body, status = 200) =>
  mock.method(globalThis, 'fetch', async () => Response.json(body, { status }));

afterEach(() => mock.restoreAll());

describe('linking to posts on X', () => {
  it('links our story to the first post about the same page, and keeps no words', async () => {
    const requests = x({ data: [{ id: '22', text: 'Again' }, { id: '11', text: 'New' }] });
    const { stories, state, changed } = await addPosts([OURS, ...OTHERS], null, 'key', NOW);
    assert.equal(requests.mock.callCount(), 1);
    const [url, { headers }] = requests.mock.calls[0].arguments;
    assert.equal(headers.authorization, 'Bearer key');
    assert.equal(
      new URL(url).searchParams.get('query'),
      '(from:xai OR from:spacexsi) url:"spacexsi.com/news/model-5" -is:reply -is:retweet',
    );
    assert.deepEqual(stories, [{ ...OURS, x_url: 'https://x.com/i/status/11' }, ...OTHERS]);
    assert.equal(changed, true);
    assert.deepEqual(state, {
      tried_at: NOW,
      error: null,
      day: '2026-12-29',
      read: ['22', '11'],
      dollars: 0.01,
    });
  });

  it('takes the link off when the post is gone', async () => {
    x({ meta: { result_count: 0 } });
    const linked = { ...OURS, x_url: 'https://x.com/i/status/11' };
    const { stories, changed } = await addPosts([linked], { tried_at: NOW }, 'key', LATER);
    assert.deepEqual([stories, changed], [[OURS], true]);
  });

  it('keeps the stories when X fails, and notes only its short error', async () => {
    x({ title: 'CreditsDepleted', detail: 'account 123' }, 402);
    const linked = { ...OURS, x_url: 'https://x.com/i/status/11' };
    const { stories, state, changed } = await addPosts([linked], null, 'key', NOW);
    assert.deepEqual([stories, changed], [[linked], false]);
    assert.equal(state.error, 'HTTP 402 CreditsDepleted');
  });

  it('counts a post once a day, and starts again each month', async () => {
    x({ data: [{ id: '11' }] });
    let { state } = await addPosts([OURS], null, 'key', NOW);
    ({ state } = await addPosts([OURS], state, 'key', LATER));
    assert.equal(state.dollars, 0.005);
    ({ state } = await addPosts([OURS], state, 'key', NOW + 24 * 60 * 60_000));
    assert.equal(state.dollars, 0.01);
    ({ state } = await addPosts([OURS], state, 'key', Date.parse('2027-01-01T00:00:00Z')));
    assert.equal(state.dollars, 0.005);
  });

  it('stops before the monthly limit, and starts again next month', async () => {
    const requests = x({ data: [{ id: '11' }] });
    const spent = { tried_at: 0, day: '2026-12-28', read: [], dollars: MONTHLY_DOLLARS - 0.01 };
    const { stories, state } = await addPosts([OURS], spent, 'key', NOW);
    assert.equal(requests.mock.callCount(), 0);
    assert.deepEqual([stories, state.error, state.dollars], [[OURS], 'monthly limit reached', 9.99]);
    await addPosts([OURS], state, 'key', Date.parse('2027-01-01T00:00:00Z'));
    assert.equal(requests.mock.callCount(), 1);
  });

  it('pays X nothing without a story to link, without a key, or too soon', async () => {
    const requests = x({});
    await addPosts(OTHERS, null, 'key', NOW);
    await addPosts([OURS], null, undefined, NOW);
    await addPosts([OURS], { tried_at: NOW }, 'key', NOW + 60_000);
    assert.equal(requests.mock.callCount(), 0);
  });
});
