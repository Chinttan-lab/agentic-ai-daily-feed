// First look at the pages, to learn their layout.
const UA = 'Mozilla/5.0 (compatible; NewsFeedReader/1.0)';
const PAGES = [
  ['https://spacexsi.com/news', 'html'],
  ['https://spacexsi.com/news/grok-4-7', 'html'],
  ['https://docs.grok.com/developers/release-notes.md', 'md'],
  ['https://docs.perplexity.ai/docs/resources/changelog.md', 'md'],
];
for (const [url, kind] of PAGES) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }).catch((e) => e);
  if (r instanceof Error) { console.log(`\n##### ${url} FAILED ${r.message}`); continue; }
  const text = await r.text();
  console.log(`\n##### ${url} -> ${r.url} ${r.status} ${r.headers.get('content-type')} etag=${r.headers.get('etag')} length=${text.length}`);
  if (kind === 'md') console.log(text.slice(0, 5000));
  else {
    console.log((text.match(/<(?:meta|title|link rel="(?:canonical|alternate))[^>]*>/g) ?? []).slice(0, 30).join('\n').slice(0, 4000));
    const body = text.replace(/<(script|style|svg)\b[^]*?<\/\1>/g, '').replace(/ (class|style)="[^"]*"/g, '');
    const at = Math.max(0, body.search(/<main|<h1/));
    console.log(body.slice(at, at + 6000));
  }
}
