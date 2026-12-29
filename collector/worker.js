// The round-the-clock watcher, run by Cloudflare. See wrangler.jsonc for the schedule.
//
//   /hourly.json  the stories, for the app
//   /x.json       posts from X, for the app alone: X does not allow a public copy of them
//   /status       when it last checked, which feeds failed, and any error from Claude or X

import { markBreaking } from './breaking.js';
import { collect } from './collect.js';
import { addWhy } from './why.js';
import { currentPosts, updateX } from './x.js';

const HEADERS = { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' };

export default {
  async scheduled(_event, env) {
    const [earlier, state] = await Promise.all([
      env.NEWS.get('feed', 'json'),
      env.NEWS.get('state', 'json'),
    ]);
    // Without the stories, an "unchanged" answer from a feed would leave them missing.
    const { feed, changed, failed, seen } = await collect(
      earlier?.stories,
      earlier ? state?.seen : {},
    );
    if (failed.length) console.warn('Feeds skipped', failed);
    const breaking = await markBreaking(feed.stories, state?.judged, env.ANTHROPIC_API_KEY);
    if (breaking.error) console.warn('Could not look for breaking news', breaking.error);
    const why = await addWhy(breaking.stories, state?.tries, env.ANTHROPIC_API_KEY);
    if (why.error) console.warn('Some "Why it matters" lines failed', why.error);
    feed.stories = why.stories;
    // The stories go first: if this stops halfway, the next check reads the feeds again.
    if (changed || breaking.marked || why.written || !earlier) {
      await env.NEWS.put('feed', JSON.stringify(feed));
    }
    await env.NEWS.put(
      'state',
      JSON.stringify({
        checked_at: feed.updated_at,
        failed,
        seen,
        tries: why.tries,
        why_error: why.error,
        judged: breaking.judged,
        breaking_error: breaking.error,
      }),
    );
    const before = await env.NEWS.get('x', 'json');
    const x = await updateX(before, env.X_BEARER_TOKEN);
    if (x.tried_at !== (before?.tried_at ?? 0)) {
      if (x.error) console.warn('X failed', x.error);
      await env.NEWS.put('x', JSON.stringify(x));
    }
  },

  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: HEADERS });
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/hourly.json') {
      const feed = await env.NEWS.get('feed');
      if (!feed) return new Response('No stories yet', { status: 503, headers: HEADERS });
      return new Response(feed, {
        headers: {
          ...HEADERS,
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=30',
        },
      });
    }
    if (pathname === '/x.json') {
      if (request.headers.get('x-app') !== 'agentic-ai-daily') {
        return new Response('For the Agentic AI Daily app only', { status: 403 });
      }
      const posts = currentPosts(await env.NEWS.get('x', 'json'));
      return Response.json({ posts }, { headers: { 'cache-control': 'no-store' } });
    }
    if (pathname === '/status') {
      const [state, x] = await Promise.all([
        env.NEWS.get('state', 'json'),
        env.NEWS.get('x', 'json'),
      ]);
      return Response.json(
        {
          checked_at: state?.checked_at ?? null,
          failed: state?.failed ?? [],
          why_error: state?.why_error ?? null,
          breaking_error: state?.breaking_error ?? null,
          x_checked_at: x?.read_at ? new Date(x.read_at).toISOString() : null,
          x_error: x?.error ?? null,
        },
        { headers: { ...HEADERS, 'cache-control': 'no-store' } },
      );
    }
    return new Response('Not found', { status: 404, headers: HEADERS });
  },
};
