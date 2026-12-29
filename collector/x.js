// Reads recent posts from the official X accounts of the main AI companies, through X's
// paid API. Nothing here publishes a post. README.md says what X's rules ask for first.

const API = 'https://api.x.com/2';

export const ACCOUNTS = [
  'OpenAI',
  'AnthropicAI',
  'claudeai',
  'GoogleDeepMind',
  'GeminiApp',
  'AIatMeta',
  'xai',
  'MistralAI',
  'deepseek_ai',
  'Kimi_Moonshot',
  'ManusAI',
  'perplexity_ai',
];

// https://docs.x.com/x-api/getting-started/pricing, read 2026-12-29.
export const DOLLARS_PER_POST = 0.005;
export const DOLLARS_PER_USER = 0.01;
// The most X returns, and so charges for, in one search.
export const MAX_POSTS = 100;

async function get(path, params, token) {
  const response = await fetch(`${API}${path}?${new URLSearchParams(params)}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    // X's title says what is wrong. Its longer detail can name the account's app.
    throw new Error(`X answered HTTP ${response.status} ${body.title ?? ''}`.trim());
  }
  return body;
}

/** Which of the accounts exist, and whether X marks each as a verified organization. */
export async function readAccounts(token) {
  const { data = [] } = await get(
    '/users/by',
    { usernames: ACCOUNTS.join(','), 'user.fields': 'verified_type' },
    token,
  );
  return data;
}

/** Posts since a time, newest first, without replies and reposts. One request. */
export async function readPosts(token, since) {
  const from = ACCOUNTS.map((name) => `from:${name}`).join(' OR ');
  const { data = [], meta } = await get(
    '/tweets/search/recent',
    {
      query: `(${from}) -is:reply -is:retweet`,
      start_time: new Date(since).toISOString().replace(/\.\d+Z$/, 'Z'),
      max_results: String(MAX_POSTS),
      'tweet.fields': 'author_id,created_at',
    },
    token,
  );
  return { posts: data, more: Boolean(meta?.next_token) };
}
