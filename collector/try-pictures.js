// Makes 8 sample pictures for live stories, to judge before any of this goes live.
// Prints them as text, because the place GitHub keeps files can't be reached from everywhere.

import { LOOKS, newClient, planScene } from './picture.js';

const { ANTHROPIC_API_KEY, SAMPLES_URL, SAMPLES_KEY } = process.env;
const FEEDS = [
  'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json',
  'https://raw.githubusercontent.com/Chinttan-lab/agentic-ai-daily-feed/main/feed.json',
];
const WANTED = [
  [/word-guessing game/, ['still']],
  [/cheaper to use, and pricier/, ['still']],
  [/pace-quitting/, ['still']],
  [/open versus closed/, ['still']],
  [/replaces AI answers with humans/, ['still']],
  [/autonomous AI agents gain ground in banking/, ['still']],
  [/flagged overlooked emails/, ['still']],
  [/Rogue tool strips refusals/, ['still']],
];

async function draw(prompt) {
  const response = await fetch(SAMPLES_URL, {
    method: 'POST',
    headers: { 'x-key': SAMPLES_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`HTTP ${response.status} ${answer.error ?? ''}`);
  return answer.image;
}

const feeds = await Promise.all(FEEDS.map(async (url) => (await fetch(url)).json()));
const all = feeds.flatMap(({ stories }) => stories);
const client = newClient(ANTHROPIC_API_KEY);
let failed = 0;
await Promise.all(
  WANTED.map(async ([words, looks], index) => {
    const story = all.find(({ headline }) => words.test(headline));
    if (!story) return console.log(`GONE ${words}`);
    try {
      const { idea, scene, usage } = await planScene(client, story);
      const { headline, category } = story;
      console.log(`STORY ${JSON.stringify({ index, headline, category, idea, scene, usage })}`);
      for (const look of looks) {
        const image = await draw(`${scene} ${LOOKS[look]}`);
        for (let at = 0; at < image.length; at += 8000) {
          console.log(`IMG ${index}-${look} ${at / 8000} ${image.slice(at, at + 8000)}`);
        }
      }
    } catch (reason) {
      failed += 1;
      console.error(`FAILED ${index} ${reason.message}`);
    }
  }),
);
if (failed) process.exitCode = 1;
