import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FRUITS, DEFAULT_FRUIT_ID, fruitIndex, findFruit, stepFruit, shiftLightness, mixHex, fruitPalette,
} from '../src/js/fruits.js';

test('catalogue has the 17 fruits with unique ids, peach first', () => {
  assert.equal(FRUITS.length, 17);
  assert.equal(new Set(FRUITS.map((f) => f.id)).size, 17);
  assert.equal(DEFAULT_FRUIT_ID, 'peach');
});

test('lookup is case-insensitive and rejects unknowns', () => {
  assert.equal(findFruit('BANANA').id, 'banana');
  assert.equal(findFruit('applegreen').id, 'appleGreen');
  assert.equal(fruitIndex('durian'), -1);
  assert.equal(findFruit(null), null);
});

test('stepFruit wraps both ways', () => {
  assert.equal(stepFruit(0, -1), 16);
  assert.equal(stepFruit(16, 1), 0);
  assert.equal(stepFruit(3, 1), 4);
});

test('lightness shifts match tinycolor2 semantics', () => {
  assert.equal(shiftLightness('#808080', 10), '#9a9a9a');
  assert.equal(shiftLightness('#000000', -30), '#000000');
  assert.equal(shiftLightness('#ffffff', 30), '#ffffff');
  // hue/saturation preserved: pure red lightened 25% → #ff8080
  assert.equal(shiftLightness('#ff0000', 25), '#ff8080');
});

test('palette: dark-text fruits darken, others lighten', () => {
  const banana = fruitPalette(findFruit('banana'));
  const cherry = fruitPalette(findFruit('cherry'));
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5), 16);
  assert.ok(lum(banana.text) < lum(banana.bg));
  assert.ok(lum(banana.contrast) < lum(banana.text));
  assert.ok(lum(cherry.text) > lum(cherry.bg));
  assert.equal(cherry.bgEdge, mixHex('#d2042d', '#ffffff', 0.15));
});
