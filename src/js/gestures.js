/**
 * Classifies a pointer gesture as a horizontal swipe, a tap, or nothing.
 * Pure: feed samples in, read the verdict out. Time in ms, positions in px.
 */
export const SWIPE_MIN_VELOCITY = 300; // px/s, same as the original app
export const SWIPE_MIN_DISTANCE = 24; // px
export const TAP_MAX_DISTANCE = 10; // px
const VELOCITY_WINDOW_MS = 100;
const MAX_SAMPLES = 16;

export const GESTURE_NONE = 'none';
export const GESTURE_TAP = 'tap';
export const GESTURE_NEXT = 'next';
export const GESTURE_PREV = 'prev';

export function createGestureTracker() {
  const xs = new Float64Array(MAX_SAMPLES);
  const ys = new Float64Array(MAX_SAMPLES);
  const ts = new Float64Array(MAX_SAMPLES);
  let head = 0;
  let count = 0;
  let startX = 0;
  let startY = 0;
  let maxTravel = 0;

  function push(x, y, t) {
    xs[head] = x;
    ys[head] = y;
    ts[head] = t;
    head = (head + 1) % MAX_SAMPLES;
    if (count < MAX_SAMPLES) count++;
    maxTravel = Math.max(maxTravel, Math.hypot(x - startX, y - startY));
  }

  return {
    start(x, y, t) {
      head = 0;
      count = 0;
      startX = x;
      startY = y;
      maxTravel = 0;
      push(x, y, t);
    },
    move(x, y, t) {
      if (count) push(x, y, t);
    },
    /** @returns {'none' | 'tap' | 'next' | 'prev'} */
    end(x, y, t) {
      if (!count) return GESTURE_NONE;
      push(x, y, t);
      const dx = x - startX;
      const dy = y - startY;

      // Velocity over the most recent window, like Flutter's drag-end velocity.
      let oldest = (head - 1 + MAX_SAMPLES) % MAX_SAMPLES;
      for (let i = 1; i < count; i++) {
        const idx = (head - 1 - i + MAX_SAMPLES) % MAX_SAMPLES;
        if (t - ts[idx] > VELOCITY_WINDOW_MS) break;
        oldest = idx;
      }
      const dt = (t - ts[oldest]) / 1000;
      const vx = dt > 0 ? (x - xs[oldest]) / dt : 0;
      count = 0;

      const horizontal = Math.abs(dx) > Math.abs(dy);
      if (horizontal && Math.abs(dx) >= SWIPE_MIN_DISTANCE && Math.abs(vx) >= SWIPE_MIN_VELOCITY) {
        return vx < 0 ? GESTURE_NEXT : GESTURE_PREV;
      }
      return maxTravel <= TAP_MAX_DISTANCE ? GESTURE_TAP : GESTURE_NONE;
    },
    cancel() {
      count = 0;
    },
  };
}
