// Keeps the last answer from the store for a moment in each running copy of the watcher, so
// that many readers at once do not each cost a paid read.

const KEEP_MS = 30_000;
let kept = { value: null, until: 0 };

/** The kept answer, or a new one from `read`. "Nothing yet" is never kept. */
export async function keep(read, now = Date.now()) {
  if (kept.value === null || now >= kept.until) kept = { value: await read(), until: now + KEEP_MS };
  return kept.value;
}

/** For tests, which each have a store of their own. */
export const forget = () => {
  kept = { value: null, until: 0 };
};
