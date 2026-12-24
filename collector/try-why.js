// Prints lines for the newest live stories, to read before a change to why.js goes live:
//   ANTHROPIC_API_KEY=... node try-why.js

import { addWhy, MAX_PER_CHECK } from './why.js';

const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
const { stories } = await (await fetch(LIVE)).json();
const newest = stories.slice(0, MAX_PER_CHECK).map((story) => ({ ...story, why_it_matters: '' }));
const result = await addWhy(newest, {}, process.env.ANTHROPIC_API_KEY);
for (const { headline, summary, why_it_matters } of result.stories) {
  console.log(`\n${headline}\n  ${summary}\n  WHY: ${why_it_matters || '(none)'}`);
}
console.log(`\n${result.written} of ${newest.length} written. Error: ${result.error ?? 'none'}`);
if (result.error) process.exitCode = 1;
