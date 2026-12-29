import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { FEEDS, merge } from './collect.js';
import { forget } from './kept.js';
import { addWhy, MAX_PER_CHECK, MAX_TRIES, problem } from './why.js';
import worker from './worker.js';

const LINE = 'Teams that depend on one vendor may want to test how well their agents move to another.';
const story = (id = 'a', extra = {}) => ({
  id,
  headline: `Lab raises $5M for agents ${id}`,
  summary: 'It has 12 staff.',
  why_it_matters: '',
  source_name: 'Example',
  category: 'Funding',
  published_at: new Date().toISOString(),
  ...extra,
});
const reply = (text = LINE, stop_reason = 'end_turn') =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
    stop_reason,
    usage: {},
  });
const claude = (answer) => mock.method(globalThis, 'fetch', async () => answer());

afterEach(() => mock.restoreAll());

describe('checking a line', () => {
  for (const [name, line, ok] of [
    ['keeps a plain line', LINE, true],
    ['keeps numbers from the story', 'A $5M round for 12 people suggests investors still back very small agent teams.', true],
    ['drops a number the story lacks', 'A $50M round suggests investors still back very small teams building agents.', false],
    ['drops markdown', `**${LINE}**.`, false],
    ['drops a cut-off sentence', LINE.slice(0, 60), false],
    ['drops a very long line', LINE.repeat(5), false],
    ['drops an empty line', '', false],
  ]) {
    it(name, () => assert.equal(problem(line, story()) === '', ok));
  }
});

describe('writing lines', () => {
  it('fills only what is missing, and leaves the publisher’s words alone', async () => {
    const requests = claude(() => reply());
    const done = story('b', { why_it_matters: 'Already here.' });
    const result = await addWhy([story(), done], {}, 'key');
    assert.deepEqual(result.stories, [story('a', { published_at: result.stories[0].published_at, why_it_matters: LINE }), done]);
    assert.equal(requests.mock.callCount(), 1);
  });

  it('does nothing without a key', async () => {
    const requests = claude(() => reply());
    assert.equal((await addWhy([story()], {}, undefined)).written, 0);
    assert.equal(requests.mock.callCount(), 0);
  });

  it('limits the work in one check', async () => {
    const requests = claude(() => reply());
    const many = Array.from({ length: MAX_PER_CHECK + 5 }, (_, n) => story(`s${n}`));
    assert.equal((await addWhy(many, {}, 'key')).written, MAX_PER_CHECK);
    assert.equal(requests.mock.callCount(), MAX_PER_CHECK);
  });

  it('gives up on a story after three unusable answers', async () => {
    const requests = claude(() => reply('', 'refusal'));
    let tries = { gone: 2 };
    for (let n = 0; n < MAX_TRIES + 2; n += 1) ({ tries } = await addWhy([story()], tries, 'key'));
    assert.deepEqual(tries, { a: MAX_TRIES });
    assert.equal(requests.mock.callCount(), MAX_TRIES);
  });

  it('says what was wrong and asks once more', async () => {
    const answers = ['It is worth $99M, which changes how small agent teams raise money.', LINE];
    const requests = claude(() => reply(answers.shift()));
    assert.equal((await addWhy([story()], {}, 'key')).stories[0].why_it_matters, LINE);
    const { messages } = JSON.parse(requests.mock.calls[1].arguments[1].body);
    assert.match(messages.at(-1).content, /has the number 99/);
  });

  it('does not count a failed request', async () => {
    claude(() => Response.json({ type: 'error', error: { type: 'x', message: 'x' } }, { status: 401 }));
    const result = await addWhy([story()], {}, 'key');
    assert.deepEqual([result.tries, result.error, result.written], [{}, 'HTTP 401', 0]);
  });
});

it('keeps a line until the publisher changes the story', () => {
  const old = story('a', { why_it_matters: LINE });
  const now = Date.now();
  const fresh = { ...old, why_it_matters: '' };
  assert.equal(merge([fresh], [old], now)[0].why_it_matters, LINE);
  assert.equal(merge([{ ...fresh, summary: 'Corrected.' }], [old], now)[0].why_it_matters, '');
});

it('the watcher publishes a story at once, and its line when Claude answers again', async () => {
  mock.method(console, 'warn', () => {});
  const data = new Map();
  const NEWS = {
    put: async (key, value) => data.set(key, value),
    get: async (key, type) => (type === 'json' ? JSON.parse(data.get(key) ?? null) : data.get(key)),
  };
  let up = false;
  mock.method(globalThis, 'fetch', async (url) => {
    const feed = FEEDS.find((one) => one.url === url);
    if (!feed) return up ? reply() : new Response('', { status: 400 });
    const date = new Date(Date.now() - 60_000).toUTCString();
    return new Response(
      `<rss><channel><item><title>An AI story</title><link>https://${feed.sites[0]}/a</link><pubDate>${date}</pubDate></item></channel></rss>`,
    );
  });
  const get = async (path) =>
    (await worker.fetch(new Request(`https://news.example${path}`), { NEWS })).json();
  const env = { NEWS, ANTHROPIC_API_KEY: 'key' };

  await worker.scheduled({}, env);
  assert.equal((await get('/hourly.json')).stories[0].why_it_matters, '');
  assert.equal((await get('/status')).why_error, 'HTTP 400');

  up = true;
  await worker.scheduled({}, env);
  forget(); // Half a minute passes.
  assert.equal((await get('/hourly.json')).stories[0].why_it_matters, LINE);
  assert.equal((await get('/status')).why_error, null);
});
