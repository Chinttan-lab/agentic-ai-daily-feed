// The round-the-clock watcher, run by Cloudflare. See wrangler.jsonc for the schedule.
//
//   /hourly.json  the stories, for the app
//   /status       when it last checked, which feeds failed, and any error from the Claude API

import { collect } from './collect.js';
import { addWhy } from './why.js';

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
    const why = await addWhy(feed.stories, state?.tries, env.ANTHROPIC_API_KEY);
    if (why.error) console.warn('Some "Why it matters" lines failed', why.error);
    feed.stories = why.stories;
    // The stories go first: if this stops halfway, the next check reads the feeds again.
    if (changed || why.written || !earlier) await env.NEWS.put('feed', JSON.stringify(feed));
    await env.NEWS.put(
      'state',
      JSON.stringify({
        checked_at: feed.updated_at,
        failed,
        seen,
        tries: why.tries,
        why_error: why.error,
      }),
    );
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
    if (pathname === '/status') {
      const state = await env.NEWS.get('state', 'json');
      return Response.json(
        {
          checked_at: state?.checked_at ?? null,
          failed: state?.failed ?? [],
          why_error: state?.why_error ?? null,
        },
        { headers: { ...HEADERS, 'cache-control': 'no-store' } },
      );
    }
    return new Response('Not found', { status: 404, headers: HEADERS });
  },
};
