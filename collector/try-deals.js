// Prints what deal.js reads in the live funding stories, to check a change before it goes live:
//   node try-deals.js

import { readDeal } from './deal.js';

const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
const { stories } = await (await fetch(LIVE)).json();
for (const story of stories.filter(({ category }) => category === 'Funding')) {
  console.log(`\n${story.headline}\n  ${story.summary}\n  DEAL: ${JSON.stringify(readDeal(story))}`);
}
