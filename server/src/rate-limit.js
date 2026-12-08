/**
 * Per-key token bucket, in memory. Resets when the machine stops, which is
 * fine: a scale-to-zero machine is only stopped when nobody is calling it.
 */
export function createRateLimiter({ capacity, refillPerSecond, maxKeys = 10_000 }) {
  const buckets = new Map();
  return {
    /** @returns {boolean} true if the call is allowed */
    take(key, now) {
      let b = buckets.get(key);
      if (!b) {
        if (buckets.size >= maxKeys) buckets.clear(); // crude bound on memory
        b = { tokens: capacity, at: now };
        buckets.set(key, b);
      }
      b.tokens = Math.min(capacity, b.tokens + ((now - b.at) / 1000) * refillPerSecond);
      b.at = now;
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      return true;
    },
  };
}
