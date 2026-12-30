// The round-the-clock watcher, run by Cloudflare. See wrangler.jsonc for the schedule.
//
//   /hourly.json  the stories, for the app
//   /pictures/    the drawings for stories without a photo
//   /status       when it last checked, which feeds and pages failed, and any error from Claude or X

import { markBreaking } from './breaking.js';
import { collect } from './collect.js';
import { updateCompanies } from './companies.js';
import { keep } from './kept.js';
import { addPictures, pictureKey, pictureList } from './pictures.js';
import { addWhy } from './why.js';
import { addPosts } from './x.js';

const HEADERS = { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' };

export default {
  async scheduled(_event, env) {
    const [earlier, state, companiesBefore, xBefore, picturesBefore] = await Promise.all([
      env.NEWS.get('feed', 'json'),
      env.NEWS.get('state', 'json'),
      env.NEWS.get('companies', 'json'),
      env.NEWS.get('x', 'json'),
      env.NEWS.get('pictures', 'json'),
    ]);
    const companies = await updateCompanies(companiesBefore, env.ANTHROPIC_API_KEY);
    if (companies.state.errors.length) console.warn('Company pages', companies.state.errors);
    // Without the stories, an "unchanged" answer from a feed would leave them missing.
    const { feed, changed, failed, seen } = await collect(
      [...companies.stories, ...(earlier?.stories ?? [])],
      earlier ? state?.seen : {},
    );
    if (failed.length) console.warn('Feeds skipped', failed);
    const breaking = await markBreaking(feed.stories, state?.judged, env.ANTHROPIC_API_KEY);
    if (breaking.error) console.warn('Could not look for breaking news', breaking.error);
    const why = await addWhy(breaking.stories, state?.tries, env.ANTHROPIC_API_KEY);
    if (why.error) console.warn('Some "Why it matters" lines failed', why.error);
    const x = await addPosts(why.stories, xBefore, env.X_BEARER_TOKEN);
    if (x.state?.error) console.warn('X failed', x.state.error);
    feed.stories = x.stories;
    feed.pictures = pictureList(picturesBefore);
    // The stories go first: if this stops halfway, the next check reads the feeds again.
    if (
      changed ||
      companies.stories.length ||
      breaking.marked ||
      why.written ||
      x.changed ||
      !earlier
    ) {
      await env.NEWS.put('feed', JSON.stringify(feed));
    }
    if (companies.state !== companiesBefore && companies.state.tried_at) {
      await env.NEWS.put('companies', JSON.stringify(companies.state));
    }
    if (x.state && x.state !== xBefore) await env.NEWS.put('x', JSON.stringify(x.state));
    // Posts were kept here until our own stories replaced the X cards.
    else if (xBefore?.posts) await env.NEWS.put('x', JSON.stringify({ tried_at: 0, error: null }));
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

    // Last, because drawing is slow and the stories must not wait for it.
    const pictures = await addPictures(feed.stories, env);
    if (pictures.state?.error) console.warn('Pictures failed', pictures.state.error);
    const list = pictureList(pictures.state);
    if (Object.keys(list).join() !== Object.keys(feed.pictures).join()) {
      await env.NEWS.put('feed', JSON.stringify({ ...feed, pictures: list }));
    }
    if (JSON.stringify(pictures.state) !== JSON.stringify(picturesBefore)) {
      await env.NEWS.put('pictures', JSON.stringify(pictures.state));
    }
  },

  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: HEADERS });
    }
    const { pathname } = new URL(request.url);
    if (pathname === '/hourly.json') {
      const feed = await keep(() => env.NEWS.get('feed'));
      if (!feed) return new Response('No stories yet', { status: 503, headers: HEADERS });
      return new Response(feed, {
        headers: {
          ...HEADERS,
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=30',
        },
      });
    }
    const id = /^\/pictures\/([\w-]{1,64})\.jpg$/.exec(pathname)?.[1];
    if (id) {
      const image = await env.NEWS.get(pictureKey(id), 'arrayBuffer');
      if (!image) return new Response('Not found', { status: 404, headers: HEADERS });
      return new Response(image, {
        headers: {
          ...HEADERS,
          'content-type': 'image/jpeg',
          'cache-control': 'public, max-age=604800, immutable',
        },
      });
    }
    if (pathname === '/status') {
      const [state, companies, x, pictures] = await Promise.all([
        env.NEWS.get('state', 'json'),
        env.NEWS.get('companies', 'json'),
        env.NEWS.get('x', 'json'),
        env.NEWS.get('pictures', 'json'),
      ]);
      return Response.json(
        {
          checked_at: state?.checked_at ?? null,
          failed: state?.failed ?? [],
          why_error: state?.why_error ?? null,
          breaking_error: state?.breaking_error ?? null,
          companies_checked_at: companies?.tried_at
            ? new Date(companies.tried_at).toISOString()
            : null,
          companies_failed: companies?.errors ?? [],
          x_error: x?.error ?? null,
          pictures_today: pictures?.day === new Date().toISOString().slice(0, 10) ? pictures.count : 0,
          pictures_error: pictures?.error ?? null,
          // US cents that Claude cost for pictures this month.
          pictures_cents: Math.round((pictures?.spent ?? 0) * 1000) / 10,
          // Stories of the last 24 hours that readers see without any picture.
          pictures_missing: pictures?.missing ?? [],
        },
        { headers: { ...HEADERS, 'cache-control': 'no-store' } },
      );
    }
    return new Response('Not found', { status: 404, headers: HEADERS });
  },
};
