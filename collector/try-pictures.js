// Makes sample pictures with a cheaper and the current model, to judge before any of this goes live.
// Prints them as text, because the place GitHub keeps files can't be reached from everywhere.

import { readFileSync } from 'node:fs';
import { checkPicture, LOOKS, newClient, planScene } from './picture.js';

const STORIES = JSON.parse(readFileSync(new URL('./samples/stories.json', import.meta.url)));

const { ANTHROPIC_API_KEY, SAMPLES_URL, SAMPLES_KEY } = process.env;
async function draw(prompt, tries = 8) {
  const response = await fetch(SAMPLES_URL, {
    method: 'POST',
    headers: { 'x-key': SAMPLES_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  const body = await response.text();
  // A new address answers 404 in some places at first, and drawing sometimes fails once.
  if (!response.ok && tries > 1) {
    console.log(`Trying again after HTTP ${response.status} ${body.slice(0, 200)}`);
    await new Promise((resolve) => setTimeout(resolve, 4000));
    return draw(prompt, tries - 1);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} ${body.slice(0, 200)}`);
  return JSON.parse(body).image;
}

const MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-6' };
const client = newClient(ANTHROPIC_API_KEY);
let failed = 0;
await Promise.all(
  STORIES.flatMap(({ index, setups, ...story }) =>
    setups.map(async (setup) => {
      const [name, effort, lively] = setup.split('-');
      try {
        const { idea, scene, usage } = await planScene(client, story, MODELS[name], effort, lively === 'lively');
        const image = await draw(`${scene} ${LOOKS.still}`);
        const check = await checkPicture(client, image);
        const { headline } = story;
        console.log(`STORY ${JSON.stringify({ index, setup, headline, idea, scene, usage, check })}`);
        for (let at = 0; at < image.length; at += 8000) {
          console.log(`IMG ${index}-${setup} ${at / 8000} ${image.slice(at, at + 8000)}`);
        }
      } catch (reason) {
        failed += 1;
        console.error(`FAILED ${index}-${setup} ${reason.message}`);
      }
    }),
  ),
);
if (failed) process.exitCode = 1;
