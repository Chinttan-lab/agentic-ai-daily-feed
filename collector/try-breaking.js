// Replays past stories in the order they came out, and prints the ones that would have been
// marked as breaking. Read it before a change to breaking.js goes live:
//   git fetch origin hourly:hourly --depth=1000
//   ANTHROPIC_API_KEY=... node try-breaking.js

import { execFileSync } from 'node:child_process';
import { markBreaking } from './breaking.js';

const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
const ROUNDS = 3;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1e8 });

const { stories: live } = await (await fetch(LIVE)).json();
const past = git('log', 'hourly', '--format=%h')
  .trim()
  .split('\n')
  .flatMap((commit) => JSON.parse(git('show', `${commit}:hourly.json`)).stories);
const byId = new Map([...past, ...live].map((story) => [story.id, story]));
const all = [...byId.values()]
  .map(({ breaking_until, ...story }) => story)
  .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at));
console.log(`${all.length} stories, ${all[0].published_at} to ${all.at(-1).published_at}`);

/** One pass over the whole time, one story after another, as the watcher would meet them. */
async function replay() {
  let shown = [];
  let judged = [];
  const marked = [];
  for (const story of all) {
    const now = Date.parse(story.published_at) + 60_000;
    const result = await markBreaking([story, ...shown], judged, process.env.ANTHROPIC_API_KEY, now);
    if (result.error) throw new Error(result.error);
    ({ stories: shown, judged } = result);
    if (result.marked) marked.push(shown[0]);
  }
  return marked;
}

const rounds = await Promise.all(Array.from({ length: ROUNDS }, replay));
rounds.forEach((marked, i) => {
  console.log(`\nRound ${i + 1}: ${marked.length} marked`);
  for (const { published_at, source_name, headline } of marked) {
    console.log(`  ${published_at.slice(0, 16)}  ${source_name}: ${headline}`);
  }
});
