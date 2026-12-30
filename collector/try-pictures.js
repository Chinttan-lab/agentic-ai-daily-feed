// Prints the scene for each live story without a photo, to read before a change to pictures.js:
//   ANTHROPIC_API_KEY=... node try-pictures.js

import { hasPhoto } from './photo-rules.js';
import { sampleScene } from './pictures.js';

const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
const { stories } = await (await fetch(LIVE)).json();
for (const story of stories.filter(({ deal, headline }) => !deal && !hasPhoto(headline))) {
  const scene = await sampleScene(story, process.env.ANTHROPIC_API_KEY);
  console.log(`${story.headline}\n  ${scene}\n`);
}
