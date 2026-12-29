// Temporary: draws the sample pictures, then the workflow deletes it. Never part of the news watcher.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || request.headers.get('x-key') !== env.KEY) {
      return new Response('Not found', { status: 404 });
    }
    const { prompt } = await request.json();
    if (!prompt) return new Response('Ready', { status: 400 });
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', '1248');
    form.append('height', '832');
    const packed = new Response(form);
    try {
      const { image } = await env.AI.run('@cf/black-forest-labs/flux-2-klein-4b', {
        multipart: { body: packed.body, contentType: packed.headers.get('content-type') },
      });
      return Response.json({ image });
    } catch (reason) {
      return Response.json({ error: String(reason.message).slice(0, 200) }, { status: 502 });
    }
  },
};
