// Asks the picture check about pictures we have already judged ourselves, three times each.
import { readdirSync, readFileSync } from 'node:fs';
import { checkPicture, newClient } from './picture.js';

const folder = new URL('./samples/check/', import.meta.url);
const client = newClient(process.env.ANTHROPIC_API_KEY);
await Promise.all(
  readdirSync(folder).map(async (name) => {
    const image = readFileSync(new URL(name, folder)).toString('base64');
    const answers = await Promise.all([1, 2, 3].map(() => checkPicture(client, image)));
    console.log(`CHECK ${name} | ${answers.map(({ verdict }) => verdict.slice(0, 90)).join(' | ')}`);
  }),
);
