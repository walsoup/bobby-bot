const buckets = new Map();
const MAX_TRACKED = 2000;

/**
 * Sliding-window rate limit. Returns { ok: true } or
 * { ok: false, waitSeconds, firstBlock } where firstBlock is true only for the
 * first refusal in a window, so callers can warn once instead of on every try.
 */
export function takeCooldown(bucket, userId, { limit, windowMs }, now = Date.now()) {
  if (buckets.size > MAX_TRACKED) {
    for (const [key, entry] of buckets) {
      if (entry.expiresAt <= now) buckets.delete(key);
    }
  }
  const key = `${bucket}:${userId}`;
  const entry = buckets.get(key) || { hits: [], warned: false, expiresAt: 0 };
  entry.hits = entry.hits.filter((t) => now - t < windowMs);
  entry.expiresAt = now + windowMs;
  buckets.set(key, entry);

  if (entry.hits.length >= limit) {
    const firstBlock = !entry.warned;
    entry.warned = true;
    return { ok: false, firstBlock, waitSeconds: Math.ceil((entry.hits[0] + windowMs - now) / 1000) };
  }
  entry.hits.push(now);
  entry.warned = false;
  return { ok: true };
}

export function resetCooldowns() {
  buckets.clear();
}
