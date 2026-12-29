// Finds a company's own post on X about an announcement, so that our story can link to it.
//
// Only the address of the post is kept. X's agreement does not allow new works made from the
// text of posts, so it never reaches the writer in companies.js, a log or the app.

const SEARCH = 'https://api.x.com/2/tweets/search/recent';
/** A little under ten minutes. X charges once a UTC day for the same post. */
const EVERY = 9.5 * 60 * 1000;

// https://docs.x.com/x-api/getting-started/pricing, read 2026-12-29.
const DOLLARS_PER_POST = 0.005;
/** The fewest posts that X lets a search ask for. */
const MAX_RESULTS = 10;
/** Chintan's limit, 2026-12-29. Do not change or remove it without asking. */
export const MONTHLY_DOLLARS = 10;

/** The accounts that announce the stories on each site. xAI has renamed itself SpaceXSI. */
export const ACCOUNTS = { 'spacexsi.com': ['xai', 'spacexsi'] };

async function findPosts(story, token) {
  const { hostname, pathname } = new URL(story.source_url);
  const from = ACCOUNTS[hostname].map((name) => `from:${name}`).join(' OR ');
  const params = new URLSearchParams({
    query: `(${from}) url:"${hostname}${pathname}" -is:reply -is:retweet`,
    max_results: String(MAX_RESULTS),
  });
  const response = await fetch(`${SEARCH}?${params}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  // X's title says what is wrong. Its longer detail can name the account's app.
  if (!response.ok) throw new Error(`HTTP ${response.status} ${body.title ?? ''}`.trim());
  return (body.data ?? []).map(({ id }) => id);
}

/** What was read this month, in dollars. `read` holds the posts already paid for today. */
function spending(state, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const sameMonth = state?.day?.slice(0, 7) === day.slice(0, 7);
  return {
    day,
    read: state?.day === day ? state.read : [],
    dollars: sameMonth ? state.dollars : 0,
  };
}

/**
 * Adds `x_url` to our stories that have a post, and takes it off when the post is gone.
 * `state` is what this returned last. If X fails, the stories stay as they are.
 */
export async function addPosts(stories, state, token, now = Date.now()) {
  const ours = stories.filter(
    ({ ai_written, source_url }) => ai_written && ACCOUNTS[new URL(source_url).hostname],
  );
  if (!token || !ours.length || now - (state?.tried_at ?? 0) < EVERY) {
    return { stories, state, changed: false };
  }
  const { day, read, dollars } = spending(state, now);
  // The most that this check could cost, so the count never passes the limit.
  if (dollars + ours.length * MAX_RESULTS * DOLLARS_PER_POST > MONTHLY_DOLLARS) {
    const stopped = { tried_at: now, error: 'monthly limit reached', day, read, dollars };
    return { stories, state: stopped, changed: false };
  }
  const found = new Map();
  const paid = new Set(read);
  let error = null;
  await Promise.all(
    ours.map(async (story) => {
      try {
        const ids = await findPosts(story, token);
        for (const id of ids) paid.add(id);
        // Newest first, and the first post is the announcement itself.
        const id = ids.at(-1);
        found.set(story.id, /^\d+$/.test(id) ? `https://x.com/i/status/${id}` : null);
      } catch (reason) {
        error = String(reason?.message ?? reason);
      }
    }),
  );
  let changed = false;
  const linked = stories.map((story) => {
    if (!found.has(story.id) || (story.x_url ?? null) === found.get(story.id)) return story;
    changed = true;
    const { x_url: _old, ...rest } = story;
    return found.get(story.id) ? { ...rest, x_url: found.get(story.id) } : rest;
  });
  const next = {
    tried_at: now,
    error,
    day,
    read: [...paid],
    dollars: dollars + (paid.size - read.length) * DOLLARS_PER_POST,
  };
  return { stories: linked, state: next, changed };
}
