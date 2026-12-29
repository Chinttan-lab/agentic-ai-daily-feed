// Reads posts from the X accounts of AI companies that publish no feed, through X's paid API.
// README.md lists the rules X sets for showing them.

import { decodeHTML } from 'entities';

const SEARCH = 'https://api.x.com/2/tweets/search/recent';

// Chintan's choice, 2026-12-29. The other big AI companies are read from their own feeds.
export const ACCOUNTS = ['xai', 'deepseek_ai', 'Kimi_Moonshot', 'ManusAI', 'perplexity_ai'];

// https://docs.x.com/x-api/getting-started/pricing, read 2026-12-29. X charges once a UTC
// day for the same post, picture or account.
const DOLLARS = { post: 0.005, media: 0.005, user: 0.01 };
export const MONTHLY_DOLLARS = 10;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const KEEP = 72 * HOUR;
/** How often to look for new posts. A little under ten minutes, because checks are not exact. */
const NEW_EVERY = 9.5 * MINUTE;
/** How often to read every post again, to drop the deleted ones. */
const ALL_EVERY = HOUR;
/** Without a full check for this long, a post may be gone from X, so none are shown. */
const STALE = 24 * HOUR;
// X shows a new post in searches a little late, so each search looks back past the last one.
const OVERLAP = 5 * MINUTE;

// A post must be shown whole. One that would not fit a small phone is left out.
const LINE_LENGTH = 38;
export const MAX_LINES = 16;

async function search(token, since) {
  const params = new URLSearchParams({
    query: `(${ACCOUNTS.map((name) => `from:${name}`).join(' OR ')}) -is:reply -is:retweet -is:quote`,
    start_time: new Date(since).toISOString().replace(/\.\d+Z$/, 'Z'),
    max_results: '100',
    'tweet.fields': 'author_id,created_at,entities,note_tweet,edit_history_tweet_ids,attachments',
    expansions: 'author_id,attachments.media_keys',
    'user.fields': 'profile_image_url',
    'media.fields': 'type,url,preview_image_url,width,height,alt_text',
  });
  const response = await fetch(`${SEARCH}?${params}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  // X's title says what is wrong. Its longer detail can name the account's app.
  if (!response.ok) throw new Error(`HTTP ${response.status} ${body.title ?? ''}`.trim());
  return body;
}

const lineCount = (text) =>
  text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LINE_LENGTH)), 0);

/** One post as the app reads it, or null if it cannot be shown whole. */
function readPost(post, users, media) {
  const author = users.get(post.author_id);
  if (!author) return null;
  // A long post has its whole text apart, and only the start of it in `text`.
  const long = post.note_tweet;
  let text = decodeHTML(long?.text ?? post.text);
  const links = [];
  for (const link of (long?.entities ?? post.entities)?.urls ?? []) {
    // The link to the post's own picture stands for the picture, which is shown instead.
    if (link.media_key) text = text.replace(link.url, '');
    else if (!links.some(({ url }) => url === link.url)) {
      links.push({ url: link.url, display: link.display_url });
    }
  }
  text = text.trim();
  const shown = links.reduce((all, { url, display }) => all.replaceAll(url, display), text);
  if (lineCount(shown) > MAX_LINES) return null;

  const attached = (post.attachments?.media_keys ?? []).map((key) => media.get(key)).filter(Boolean);
  const [first] = attached;
  const picture = first?.url ?? first?.preview_image_url;
  if (!text && !picture) return null;
  return {
    id: post.id,
    text,
    links,
    author: {
      name: author.name,
      username: author.username,
      picture: author.profile_image_url?.replace('_normal.', '_bigger.') ?? null,
    },
    media: picture
      ? {
          url: picture,
          width: first.width ?? 0,
          height: first.height ?? 0,
          alt: first.alt_text ?? '',
          video: first.type !== 'photo',
          count: attached.length,
        }
      : null,
    edited: (post.edit_history_tweet_ids?.length ?? 1) > 1,
    published_at: post.created_at,
  };
}

/** Notes what was read and what X charges for it. */
function charge(state, found, now) {
  const time = new Date(now).toISOString();
  const day = time.slice(0, 10);
  const read = new Set(state.day === day ? state.read : []);
  let dollars = state.day?.slice(0, 7) === day.slice(0, 7) ? state.dollars : 0;
  for (const [kind, ids] of Object.entries(found)) {
    for (const id of ids) {
      const key = `${kind}:${id}`;
      if (!read.has(key)) dollars += DOLLARS[kind];
      read.add(key);
    }
  }
  return { ...state, day, read: [...read], dollars };
}

/**
 * Brings the posts up to date if it is time to. `state` is what this returned last. A failure
 * is noted in `error` and the next check tries again.
 */
export async function updateX(state, token, now = Date.now()) {
  const before = state ?? { posts: [], tried_at: 0, read_at: 0, all_at: 0 };
  if (!token || now - before.tried_at < NEW_EVERY) return before;

  let next = { ...charge(before, {}, now), tried_at: now, error: null };
  if (next.dollars >= MONTHLY_DOLLARS) return { ...next, error: 'monthly limit reached' };
  const all = now - before.all_at >= ALL_EVERY;
  const oldest = now - KEEP;
  try {
    const { data = [], includes = {} } = await search(
      token,
      all ? oldest : Math.max(oldest, before.read_at - OVERLAP),
    );
    const users = new Map((includes.users ?? []).map((user) => [user.id, user]));
    const media = new Map((includes.media ?? []).map((item) => [item.media_key, item]));
    next = charge(next, { post: data.map(({ id }) => id), user: users.keys(), media: media.keys() }, now);

    // An edited post gets a new ID and lists the ones it replaces.
    const replaced = new Set(
      data.flatMap(({ id, edit_history_tweet_ids: ids = [] }) => ids.filter((old) => old !== id)),
    );
    const fresh = data.map((post) => readPost(post, users, media)).filter(Boolean);
    const found = new Set(data.map(({ id }) => id));
    const kept = all ? [] : before.posts.filter(({ id }) => !found.has(id));
    return {
      ...next,
      read_at: now,
      all_at: all ? now : before.all_at,
      posts: [...fresh, ...kept]
        .filter((post) => !replaced.has(post.id) && Date.parse(post.published_at) > oldest)
        .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)),
    };
  } catch (error) {
    return { ...next, error: String(error?.message ?? error) };
  }
}

/** The posts that may be shown now. */
export const currentPosts = (state, now = Date.now()) =>
  state && now - state.all_at < STALE ? state.posts : [];
