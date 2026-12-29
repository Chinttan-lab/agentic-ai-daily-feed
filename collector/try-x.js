// Checks the X key and what the app would show, before a change to x.js goes live:
//   X_BEARER_TOKEN=... node try-x.js
//
// One run costs a few US cents, and never more than about $1.10. This repository's logs are
// public and X does not allow its posts to be copied there, so this never prints the text.

import { updateX } from './x.js';

const { posts, read = [], dollars, error } = await updateX(null, process.env.X_BEARER_TOKEN?.trim());
if (error) throw new Error(`X: ${error}`);
for (const { id, author, text, links, media, edited, published_at } of posts) {
  const parts = [
    `${text.length} characters`,
    `${links.length} links`,
    media ? `${media.count} ${media.video ? 'video' : 'photo'}, ${media.width}x${media.height}` : 'no media',
    author.picture ? 'profile picture' : 'NO PROFILE PICTURE',
    ...(edited ? ['edited'] : []),
  ];
  console.log(`${published_at} @${author.username} https://x.com/i/status/${id}: ${parts.join(', ')}`);
}
const found = read.filter((key) => key.startsWith('post:')).length;
console.log(`${posts.length} of ${found} posts fit a card. Cost at X's listed prices: $${(dollars ?? 0).toFixed(3)}`);
