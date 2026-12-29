// Writes stories from the newest announcements on each page, to read before a change goes
// live. It costs a few US cents at most:
//   ANTHROPIC_API_KEY=... node try-companies.js

import Anthropic from '@anthropic-ai/sdk';
import { PAGES, readPage, readWhole, toStory, write } from './companies.js';
import { addWhy } from './why.js';

const EACH = 8;
const key = process.env.ANTHROPIC_API_KEY;
const client = key ? new Anthropic({ apiKey: key }) : null;
if (!client) console.log('No key saved, so nothing is written');

await Promise.all(
  PAGES.map(async (page) => {
    const lines = [`\n##### ${page.url}`];
    try {
      const items = await readPage(page);
      lines.push(`${items.length} announcements`);
      const results = await Promise.all(
        items.slice(0, EACH).map(async (item) => {
          const whole = await readWhole(item);
          const story = client && (await write(client, page.source, whole));
          return { item: whole, text: whole.text, story: story && toStory(page, whole, story, item.date ?? Date.now()), raw: story };
        }),
      );
      const { stories } = await addWhy(results.map(({ story }) => story).filter(Boolean), {}, key);
      const why = new Map(stories.map((story) => [story.id, story.why_it_matters]));
      for (const { item, text, story, raw } of results) {
        lines.push(`\n- ${item.title} (${text.length} characters)`);
        if (!story) lines.push(raw === false ? '  not news' : '  no usable story');
        else {
          lines.push(`  ${story.category} | ${story.headline}`, `  ${story.summary}`);
          lines.push(`  WHY: ${why.get(story.id) || '(none)'}`, `  ${story.source_url}`);
        }
      }
    } catch (error) {
      lines.push(`FAILED: ${error.message}`);
      process.exitCode = 1;
    }
    console.log(lines.join('\n'));
  }),
);
