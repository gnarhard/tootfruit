import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/js/storage.js';
import {
  sanitizeName, insertEntry, createLocalLeaderboard, createRemoteLeaderboard, createLeaderboard, LEADERBOARD_SIZE,
} from '../src/js/leaderboard.js';

test('sanitizeName uppercases, strips symbols, caps at 8', () => {
  assert.equal(sanitizeName('  bob<script> '), 'BOBSCRIP');
  assert.equal(sanitizeName('a.b-c'), 'ABC');
  assert.equal(sanitizeName(null), '');
});

test('insertEntry sorts desc, ties go to the earlier score, keeps top 10', () => {
  let entries = [];
  for (let i = 0; i < 12; i++) entries = insertEntry(entries, { name: `P${i}`, score: i, ts: i }).entries;
  assert.equal(entries.length, LEADERBOARD_SIZE);
  assert.equal(entries[0].score, 11);
  const tie = insertEntry(entries, { name: 'LATE', score: 11, ts: 99 });
  assert.equal(tie.rank, 1);
  const low = insertEntry(entries, { name: 'LOW', score: 0, ts: 100 });
  assert.equal(low.rank, -1);
});

test('local leaderboard persists across instances', async () => {
  const store = createStore(null);
  await createLocalLeaderboard(store).submit('ann', 5, 1);
  const { rank, entries } = await createLocalLeaderboard(store).submit('bo', 9, 2);
  assert.equal(rank, 0);
  assert.deepEqual(entries.map((e) => e.name), ['BO', 'ANN']);
});

test('local leaderboard ignores corrupt stored data', async () => {
  const store = createStore(null);
  store.set('tootfruit.leaderboard', '[{"name":1},"x",null]');
  assert.deepEqual(await createLocalLeaderboard(store).top(), []);
});

test('remote leaderboard starts a run, then posts it with the sanitized score', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    const body = url.endsWith('/runs') ? { runId: 'r1' } : { entries: [{ name: 'ZED', score: 3, ts: 1 }], rank: 0 };
    return { ok: true, json: async () => body };
  };
  const lb = createRemoteLeaderboard({ baseUrl: 'https://api.example/', fetchFn, fallback: null });
  lb.startRun();
  const res = await lb.submit('zed!', 3);
  assert.equal(calls[0].url, 'https://api.example/runs');
  assert.equal(calls[1].url, 'https://api.example/scores');
  assert.deepEqual(JSON.parse(calls[1].init.body), { runId: 'r1', name: 'ZED', score: 3 });
  assert.equal(res.rank, 0);
});

test('remote submit without a run (server was unreachable at start) saves locally', async () => {
  const store = createStore(null);
  const fetchFn = async () => {
    throw new Error('offline');
  };
  const lb = createRemoteLeaderboard({ baseUrl: 'https://x', fetchFn, fallback: createLocalLeaderboard(store) });
  lb.startRun();
  const res = await lb.submit('amy', 2);
  assert.equal(res.offline, true);
  assert.equal(res.entries[0].name, 'AMY');
});

test('remote failure falls back to local and flags offline', async () => {
  const store = createStore(null);
  const fallback = createLocalLeaderboard(store);
  const lb = createRemoteLeaderboard({ baseUrl: 'https://x', fetchFn: async () => ({ ok: false, status: 503 }), fallback });
  const res = await lb.submit('amy', 4);
  assert.equal(res.offline, true);
  assert.equal(res.entries[0].name, 'AMY');
  assert.equal((await lb.top())[0].name, 'AMY');
});

test('createLeaderboard picks local without an API base', async () => {
  const lb = createLeaderboard({ apiBase: '', store: createStore(null) });
  const res = await lb.submit('x', 1);
  assert.equal(res.offline, undefined);
});
