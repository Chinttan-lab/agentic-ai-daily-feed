// Checks the X key and shows how much the accounts post, before anything goes live:
//   X_BEARER_TOKEN=... node try-x.js
//
// One run costs at most about 62 US cents. This repository's logs are public and X does not
// allow its posts to be copied there, so this prints counts and links, never the text.

import { ACCOUNTS, DOLLARS_PER_POST, DOLLARS_PER_USER, readAccounts, readPosts } from './x.js';

// X searches back 7 days at most.
const DAYS = 6;
const token = process.env.X_BEARER_TOKEN?.trim();
if (!token) throw new Error('X_BEARER_TOKEN is not set');

const found = await readAccounts(token);
const { posts, more } = await readPosts(token, Date.now() - DAYS * 24 * 60 * 60 * 1000);

for (const name of ACCOUNTS) {
  const user = found.find(({ username }) => username.toLowerCase() === name.toLowerCase());
  if (!user) {
    console.log(`\n@${name}: NOT FOUND`);
    continue;
  }
  const own = posts.filter(({ author_id }) => author_id === user.id);
  console.log(`\n@${name}: ${own.length} posts, verified: ${user.verified_type}`);
  for (const { id, created_at } of own) console.log(`  ${created_at} https://x.com/i/status/${id}`);
}
const cost = posts.length * DOLLARS_PER_POST + found.length * DOLLARS_PER_USER;
console.log(`\n${posts.length}${more ? ' or more' : ''} posts in ${DAYS} days.`);
console.log(`This run cost about $${cost.toFixed(2)} at X's listed prices.`);
