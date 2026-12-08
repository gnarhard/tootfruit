import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/js/storage.js';

function fakeStorage({ throwOnSet = false } = {}) {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      if (throwOnSet) throw new Error('QuotaExceeded');
      m.set(k, String(v));
    },
  };
}

test('round-trips strings and json', () => {
  const s = createStore(fakeStorage());
  s.set('a', 'b');
  s.setJson('j', [1, 2]);
  assert.equal(s.get('a'), 'b');
  assert.deepEqual(s.getJson('j', null), [1, 2]);
});

test('corrupt json returns the fallback', () => {
  const backend = fakeStorage();
  backend.setItem('j', '{nope');
  assert.deepEqual(createStore(backend).getJson('j', []), []);
});

test('failing backend degrades to memory instead of throwing', () => {
  const s = createStore(fakeStorage({ throwOnSet: true }));
  s.set('k', 'v');
  assert.equal(s.get('k'), 'v');
  assert.doesNotThrow(() => s.setJson('x', { a: 1 }));
});

test('null backend works in memory', () => {
  const s = createStore(null);
  s.set('k', 'v');
  assert.equal(s.get('k'), 'v');
});
