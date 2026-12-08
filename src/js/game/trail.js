/** Ring buffer of recent swipe points for drawing the blade trail. */
export const TRAIL_CAPACITY = 16;
export const TRAIL_LIFETIME_MS = 140;

export function createTrail(capacity = TRAIL_CAPACITY, lifetime = TRAIL_LIFETIME_MS) {
  const xs = new Float32Array(capacity);
  const ys = new Float32Array(capacity);
  const ts = new Float64Array(capacity);
  let head = 0;
  let count = 0;

  return {
    capacity,
    push(x, y, t) {
      xs[head] = x;
      ys[head] = y;
      ts[head] = t;
      head = (head + 1) % capacity;
      if (count < capacity) count++;
    },
    /** Starts a new stroke so it doesn't connect to the previous one. */
    clear() {
      count = 0;
    },
    /** Drops points older than the lifetime. */
    expire(now) {
      while (count > 0) {
        const oldest = (head - count + capacity) % capacity;
        if (now - ts[oldest] <= lifetime) break;
        count--;
      }
    },
    get length() {
      return count;
    },
    /** i = 0 is the oldest live point. Allocation-free accessors for the render loop. */
    xAt(i) {
      return xs[(head - count + i + capacity) % capacity];
    },
    yAt(i) {
      return ys[(head - count + i + capacity) % capacity];
    },
  };
}
