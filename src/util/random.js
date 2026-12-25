import { randomInt } from 'node:crypto';

/** Pick `count` distinct items, every item equally likely. */
export function pickRandom(items, count) {
  const pool = [...items];
  const picked = Math.max(0, Math.min(count, pool.length));
  for (let i = 0; i < picked; i++) {
    const j = randomInt(i, pool.length);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, picked);
}
