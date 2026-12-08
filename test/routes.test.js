import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRoute, fruitPath, SCREEN_FAIRY, SCREEN_TOOT } from '../src/js/routes.js';

const r = (pathname, hash = '', search = '') => resolveRoute({ pathname, hash, search });

test('canonical paths', () => {
  assert.deepEqual(r('/banana'), { screen: SCREEN_TOOT, fruit: 'banana' });
  assert.deepEqual(r('/toot-fairy'), { screen: SCREEN_FAIRY, fruit: null });
  assert.deepEqual(r('/'), { screen: SCREEN_TOOT, fruit: null });
});

test('legacy Flutter deep links', () => {
  assert.equal(r('/toot/banana').fruit, 'banana');
  assert.equal(r('/', '#/banana').fruit, 'banana');
  assert.equal(r('/', '#/toot/kiwi').fruit, 'kiwi');
  assert.equal(r('/', '#/toot_fairy').screen, SCREEN_FAIRY);
  assert.equal(r('/toot_fairy').screen, SCREEN_FAIRY);
  assert.equal(r('/', '', '?fruit=mango').fruit, 'mango');
});

test('case-insensitive, canonical id returned', () => {
  assert.equal(r('/APPLEGREEN').fruit, 'appleGreen');
  assert.equal(r('/', '#/toot/Lemon').fruit, 'lemon');
});

test('unknown fruits fall back to no preference on the toot screen', () => {
  assert.deepEqual(r('/durian'), { screen: SCREEN_TOOT, fruit: null });
  assert.deepEqual(r('/toot/durian'), { screen: SCREEN_TOOT, fruit: null });
  assert.deepEqual(r('/launch'), { screen: SCREEN_TOOT, fruit: null });
});

test('hash route wins over path (old links land on /)', () => {
  assert.equal(r('/peach', '#/toot/cherry').fruit, 'cherry');
});

test('fruitPath', () => {
  assert.equal(fruitPath('appleGreen'), '/appleGreen');
});
