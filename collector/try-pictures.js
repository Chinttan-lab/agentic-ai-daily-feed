// Makes sample pictures for live stories, to judge before any of this goes live.
// Saves them in ./pictures. Stays far inside Cloudflare's free daily allowance.

import { mkdir, writeFile } from 'node:fs/promises';

import { LOOKS, newClient, planScene } from './picture.js';

const { ANTHROPIC_API_KEY, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID } = process.env;
const LIVE = 'https://agentic-ai-daily-news.agenticaidaily.workers.dev/hourly.json';
const EDITIONS = 'https://raw.githubusercontent.com/Chinttan-lab/agentic-ai-daily-feed/main/feed.json';
const WANTED = [
  /guardrails to prevent Gemini/,
  /autonomous AI agents gain ground in banking/,
  /word-guessing game/,
  /HBM4E/,
  /AI productivity gap/,
  /closed models and the China-US race|open versus closed/,
  /turns off hidden device-check/,
  /cheaper to use, and pricier/,
];

async function draw(model, prompt) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/${model}`;
  const headers = { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` };
  let body;
  if (model === 'flux-1-schnell') {
    headers['content-type'] = 'application/json';
    body = JSON.stringify({ prompt, steps: 4 });
  } else {
    body = new FormData();
    body.append('prompt', prompt);
    body.append('width', '1248');
    body.append('height', '832');
  }
  const started = Date.now();
  const response = await fetch(url, { method: 'POST', headers, body });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${model}: HTTP ${response.status} ${JSON.stringify(answer.errors ?? '').slice(0, 200)}`);
  }
  return { bytes: Buffer.from(answer.result.image, 'base64'), ms: Date.now() - started };
}

const feeds = await Promise.all([LIVE, EDITIONS].map(async (url) => (await fetch(url)).json()));
const all = feeds.flatMap(({ stories }) => stories);
const stories = WANTED.map((words) => all.find(({ headline }) => words.test(headline))).filter(Boolean);
await mkdir('pictures', { recursive: true });
const client = newClient(ANTHROPIC_API_KEY);
const list = [];
let failed = 0;
await Promise.all(
  stories.map(async (story, index) => {
    try {
      const { scene, usage } = await planScene(client, story);
      list[index] = { headline: story.headline, category: story.category, scene, usage };
      for (const [name, model, look] of [
        ['klein-still', 'flux-2-klein-4b', 'still'],
        ['klein-paper', 'flux-2-klein-4b', 'paper'],
        ['schnell-still', 'flux-1-schnell', 'still'],
      ]) {
        const { bytes, ms } = await draw(model, `${scene} ${LOOKS[look]}`);
        await writeFile(`pictures/${index}-${name}.jpg`, bytes);
        console.log(index, name, bytes.length, 'bytes', ms, 'ms');
      }
    } catch (reason) {
      failed += 1;
      console.error(index, reason.message);
    }
  }),
);
await writeFile('pictures/list.json', JSON.stringify(list, null, 1));
for (const item of list) console.log(`\n${item?.headline}\n  ${item?.scene}\n  ${JSON.stringify(item?.usage)}`);
if (failed) process.exitCode = 1;
