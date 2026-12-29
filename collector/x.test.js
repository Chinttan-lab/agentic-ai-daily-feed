import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { ACCOUNTS, readAccounts, readPosts } from './x.js';

const x = (body, status = 200) =>
  mock.method(globalThis, 'fetch', async () => Response.json(body, { status }));
const asked = (requests) => {
  const [url, { headers }] = requests.mock.calls[0].arguments;
  return { url: new URL(url), headers };
};

afterEach(() => mock.restoreAll());

describe('reading X', () => {
  it('asks once for original posts from every account since a time', async () => {
    const requests = x({ data: [{ id: '1' }], meta: { next_token: 'n' } });
    const result = await readPosts('key', Date.parse('2026-12-29T09:00:00.123Z'));
    assert.deepEqual(result, { posts: [{ id: '1' }], more: true });
    assert.equal(requests.mock.callCount(), 1);
    const { url, headers } = asked(requests);
    assert.equal(headers.authorization, 'Bearer key');
    assert.equal(url.searchParams.get('start_time'), '2026-12-29T09:00:00Z');
    const query = url.searchParams.get('query');
    for (const name of ACCOUNTS) assert.ok(query.includes(`from:${name}`));
    assert.match(query, /\) -is:reply -is:retweet$/);
    assert.ok(query.length <= 512, 'X refuses longer searches');
  });

  it('copes with no new posts', async () => {
    x({ meta: { result_count: 0 } });
    assert.deepEqual(await readPosts('key', 0), { posts: [], more: false });
  });

  it('looks up every account', async () => {
    const requests = x({ data: [{ id: '1', username: 'OpenAI' }] });
    assert.equal((await readAccounts('key')).length, 1);
    assert.equal(asked(requests).url.searchParams.get('usernames'), ACCOUNTS.join(','));
  });

  it('says why X refused, without its longer detail', async () => {
    x({ title: 'Unauthorized', detail: 'app 123' }, 401);
    await assert.rejects(readPosts('key', 0), { message: 'X answered HTTP 401 Unauthorized' });
  });
});
