import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createStore } from '../src/store.js';
import { createApp, sanitizeName } from '../src/app.js';
import { createRateLimiter } from '../src/rate-limit.js';
import { maxSpawns, isPlausibleScore } from '../src/score-bounds.js';

const ORIGIN = 'https://tootfruit.example';

async function withServer(fn, { clock = { t: 1_000_000 }, limits } = {}) {
  const store = createStore(':memory:');
  const app = createApp({
    store,
    allowedOrigins: [ORIGIN],
    limits: limits ?? {
      runs: createRateLimiter({ capacity: 100, refillPerSecond: 100 }),
      scores: createRateLimiter({ capacity: 100, refillPerSecond: 100 }),
    },
    now: () => clock.t,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, body: json, headers: res.headers };
  };
  try {
    await fn({ call, clock });
  } finally {
    server.close();
    store.close();
  }
}

async function playAndSubmit(call, clock, { name = 'AMY', score = 3, seconds = 20 } = {}) {
  const run = await call('POST', '/runs');
  clock.t += seconds * 1000;
  return call('POST', '/scores', { runId: run.body.runId, name, score });
}

test('max spawns follows the client schedule', () => {
  assert.equal(maxSpawns(1.4), 0);
  assert.equal(maxSpawns(1.5), 1);
  assert.equal(maxSpawns(4.6), 3);
  assert.ok(maxSpawns(60) > maxSpawns(30));
  assert.ok(isPlausibleScore(5, 10));
  assert.ok(!isPlausibleScore(500, 10));
  assert.ok(!isPlausibleScore(2.5, 100));
  assert.ok(!isPlausibleScore(-1, 100));
});

test('sanitizeName mirrors the client', () => {
  assert.equal(sanitizeName(' bob<x> '), 'BOBX');
  assert.equal(sanitizeName('abcdefghij'), 'ABCDEFGH');
});

test('health, empty board, CORS', async () => {
  await withServer(async ({ call }) => {
    assert.equal((await call('GET', '/healthz')).body, 'ok');
    const res = await call('GET', '/scores');
    assert.deepEqual(res.body, { entries: [] });
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
    const pre = await call('OPTIONS', '/scores');
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-max-age'), '86400');
  });
});

test('valid run → score accepted, ranked, sanitized', async () => {
  await withServer(async ({ call, clock }) => {
    const res = await playAndSubmit(call, clock, { name: 'amy!', score: 5 });
    assert.equal(res.status, 201);
    assert.equal(res.body.rank, 0);
    assert.equal(res.body.entries[0].name, 'AMY');
    const better = await playAndSubmit(call, clock, { name: 'bo', score: 9 });
    assert.equal(better.body.rank, 0);
    assert.deepEqual(better.body.entries.map((e) => e.name), ['BO', 'AMY']);
  });
});

test('runs are single-use', async () => {
  await withServer(async ({ call, clock }) => {
    const run = await call('POST', '/runs');
    clock.t += 20_000;
    const body = { runId: run.body.runId, name: 'A', score: 1 };
    assert.equal((await call('POST', '/scores', body)).status, 201);
    assert.equal((await call('POST', '/scores', body)).status, 409);
  });
});

test('rejects missing run, unknown run, impossible score, bad input', async () => {
  await withServer(async ({ call, clock }) => {
    assert.equal((await call('POST', '/scores', { name: 'A', score: 1 })).status, 400);
    assert.equal((await call('POST', '/scores', { runId: 'nope', name: 'A', score: 1 })).status, 409);
    assert.equal((await playAndSubmit(call, clock, { score: 999, seconds: 10 })).status, 422);
    assert.equal((await playAndSubmit(call, clock, { name: '!!!' })).status, 400);
    assert.equal((await call('GET', '/nope')).status, 404);
  });
});

test('board keeps the top 10', async () => {
  await withServer(async ({ call, clock }) => {
    for (let i = 1; i <= 12; i++) await playAndSubmit(call, clock, { name: `P${i}`, score: i, seconds: 30 });
    const res = await call('GET', '/scores');
    assert.equal(res.body.entries.length, 10);
    assert.equal(res.body.entries[0].score, 12);
    const low = await playAndSubmit(call, clock, { name: 'LOW', score: 0 });
    assert.equal(low.body.rank, -1);
  });
});

test('rate limiting returns 429', async () => {
  const limits = {
    runs: createRateLimiter({ capacity: 2, refillPerSecond: 0 }),
    scores: createRateLimiter({ capacity: 1, refillPerSecond: 0 }),
  };
  await withServer(
    async ({ call }) => {
      assert.equal((await call('POST', '/runs')).status, 201);
      assert.equal((await call('POST', '/runs')).status, 201);
      assert.equal((await call('POST', '/runs')).status, 429);
    },
    { limits },
  );
});

test('oversized body is rejected', async () => {
  await withServer(async ({ call }) => {
    const res = await call('POST', '/scores', { runId: 'x', name: 'A'.repeat(5000), score: 1 });
    assert.equal(res.status, 413);
  });
});
