import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestureTracker, GESTURE_NEXT, GESTURE_PREV, GESTURE_TAP, GESTURE_NONE } from '../src/js/gestures.js';

function gesture(points) {
  const g = createGestureTracker();
  const [first, ...rest] = points;
  g.start(...first);
  const last = rest.pop();
  for (const p of rest) g.move(...p);
  return g.end(...last);
}

test('fast left flick → next, fast right flick → prev', () => {
  assert.equal(gesture([[300, 100, 0], [250, 100, 30], [150, 102, 80]]), GESTURE_NEXT);
  assert.equal(gesture([[100, 100, 0], [180, 100, 40], [260, 98, 90]]), GESTURE_PREV);
});

test('slow drag is not a swipe (velocity < 300 px/s)', () => {
  assert.equal(gesture([[300, 100, 0], [280, 100, 500], [260, 100, 1000]]), GESTURE_NONE);
});

test('vertical flick is not a horizontal swipe', () => {
  assert.equal(gesture([[100, 100, 0], [110, 300, 80]]), GESTURE_NONE);
});

test('small movement is a tap, even when held long (long-press toots too)', () => {
  assert.equal(gesture([[100, 100, 0], [103, 101, 800]]), GESTURE_TAP);
});

test('velocity uses the recent window, so a pause before release cancels', () => {
  assert.equal(gesture([[300, 100, 0], [100, 100, 60], [99, 100, 600]]), GESTURE_NONE);
});

test('end without start is ignored', () => {
  assert.equal(createGestureTracker().end(0, 0, 0), GESTURE_NONE);
});
