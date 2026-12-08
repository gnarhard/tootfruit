import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/js/storage.js';
import {
  sanitizeName, insertEntry, createLocalLeaderboard, createRemoteLeaderboard, createLeaderboard, LEADERBOARD_SIZE,
  getDeviceId, DEVICE_ID_PATTERN,
} from '../src/js/leaderboard.js';
import { STORAGE_KEYS } from '../src/js/storage.js';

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

test('insertEntry keeps one entry per name: a higher score replaces it', () => {
  const start = insertEntry([], { name: 'AMY', score: 5, ts: 1 }).entries;
  const higher = insertEntry(start, { name: 'AMY', score: 9, ts: 2 });
  assert.deepEqual(higher.entries, [{ name: 'AMY', score: 9, ts: 2 }]);
  assert.equal(higher.rank, 0);
});

test('insertEntry ignores a lower or equal score for the same name, ranks the best', () => {
  const start = [
    { name: 'BO', score: 20, ts: 1 },
    { name: 'AMY', score: 9, ts: 2 },
  ];
  for (const score of [3, 9]) {
    const res = insertEntry(start, { name: 'AMY', score, ts: 3 });
    assert.equal(res.entries, start);
    assert.equal(res.rank, 1);
  }
});

test('local leaderboard shows only the best score per name', async () => {
  const lb = createLocalLeaderboard(createStore(null));
  await lb.submit('amy', 4, 1);
  await lb.submit('AMY', 10, 2);
  await lb.submit('amy', 7, 3);
  await lb.submit('bo', 7, 4);
  assert.deepEqual(
    (await lb.top()).map((e) => [e.name, e.score]),
    [['AMY', 10], ['BO', 7]],
  );
});

test('getDeviceId creates one id and reuses it; replaces a bad stored value', () => {
  const store = createStore(null);
  let made = 0;
  const make = () => `device-${++made}-0000000000`;
  const first = getDeviceId(store, make);
  assert.match(first, DEVICE_ID_PATTERN);
  assert.equal(getDeviceId(store, make), first);
  assert.equal(made, 1);
  store.set(STORAGE_KEYS.device, 'bad id!');
  assert.equal(getDeviceId(store, make), 'device-2-0000000000');
  assert.match(getDeviceId(createStore(null)), DEVICE_ID_PATTERN); // default generator
});

test('remote submit sends the device id', async () => {
  const bodies = [];
  const fetchFn = async (url, init) => {
    if (init.body) bodies.push(JSON.parse(init.body));
    return { ok: true, json: async () => (url.endsWith('/runs') ? { runId: 'r1' } : { entries: [], rank: -1 }) };
  };
  const lb = createRemoteLeaderboard({ baseUrl: 'https://x', deviceId: 'dev-1234567890abcdef', fetchFn, fallback: null });
  lb.startRun();
  await lb.submit('amy', 1);
  assert.equal(bodies[0].deviceId, 'dev-1234567890abcdef');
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
