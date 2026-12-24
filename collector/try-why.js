// Writes lines for every live story, to read before a change to why.js goes live:
//   ANTHROPIC_API_KEY=... node try-why.js

import { addWhy, MAX_TRIES } from './why.js';

const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
let { stories } = await (await fetch(LIVE)).json();
stories = stories.map((story) => ({ ...story, why_it_matters: '' }));
const missing = () => stories.filter((story) => !story.why_it_matters).length;

let tries = {};
let error = null;
const total = { input: 0, output: 0 };
// Each round is one check by the watcher. The last ones only retry.
for (let round = 0; round < 5 + MAX_TRIES && missing() && !error; round += 1) {
  let usage;
  ({ stories, tries, usage, error } = await addWhy(stories, tries, process.env.ANTHROPIC_API_KEY));
  total.input += usage.input;
  total.output += usage.output;
  console.log(`Check ${round + 1}: ${missing()} left`);
}
for (const { headline, why_it_matters } of stories) {
  console.log(`\n${headline}\n  WHY: ${why_it_matters || '(none)'}`);
}
console.log(`\n${stories.length} stories, ${missing()} without a line. Error: ${error ?? 'none'}`);
console.log(`Tokens: ${total.input} in, ${total.output} out`);
if (error) process.exitCode = 1;
