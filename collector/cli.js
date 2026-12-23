// The backup collector, run by GitHub: node cli.js path/to/hourly.json

import { readFile, writeFile } from 'node:fs/promises';
import { collect } from './collect.js';

const path = process.argv[2];

let earlier = [];
try {
  const { stories } = JSON.parse(await readFile(path, 'utf8'));
  if (!Array.isArray(stories)) throw new Error('it has no stories list');
  earlier = stories;
} catch (error) {
  if (error.code !== 'ENOENT') console.log(`::warning title=Starting afresh::${error.message}`);
}

const { feed, changed, failed } = await collect(earlier);
for (const { source, url, error } of failed) {
  console.log(`::warning title=Feed skipped::${source} ${url}: ${error}`);
}
if (changed) await writeFile(path, `${JSON.stringify(feed, null, 2)}\n`);

const known = new Set(earlier.map((story) => story.id));
const added = feed.stories.filter((story) => !known.has(story.id)).length;
const funding = feed.stories.filter((story) => story.category === 'Funding').length;
console.log(`${added} new, ${feed.total_stories} in total, ${funding} about funding`);
