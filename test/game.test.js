import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, GAME_CONFIG, popScale } from '../src/js/game/world.js';
import { ObjectPool, ParticlePool } from '../src/js/game/pools.js';
import { segmentHitsCircle } from '../src/js/game/geometry.js';
import { atlasLayout, DOT_CELL } from '../src/js/game/atlas.js';
import { createTrail } from '../src/js/game/trail.js';
import { createQualityGovernor } from '../src/js/game/quality.js';

/** Deterministic LCG so spawn positions are reproducible. */
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function world(opts = {}) {
  const w = new World({ kinds: 17, rng: seeded(), ...opts });
  w.reset(400, 800);
  return w;
}

/** Advances in 1/60 s steps. */
function run(w, seconds) {
  for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60);
}

test('geometry: segment/circle hits, misses, and point taps', () => {
  assert.ok(segmentHitsCircle(0, 0, 100, 0, 50, 5, 10));
  assert.ok(!segmentHitsCircle(0, 0, 100, 0, 50, 20, 10));
  assert.ok(!segmentHitsCircle(0, 0, 10, 0, 50, 0, 10)); // ends before circle
  assert.ok(segmentHitsCircle(50, 0, 50, 0, 52, 2, 5)); // zero-length = tap
});

test('first fruit spawns after the initial interval, inside the play area', () => {
  const w = world();
  run(w, GAME_CONFIG.initialSpawnInterval - 0.05);
  assert.equal(w.fruits.count, 0);
  run(w, 0.1);
  assert.equal(w.fruits.count, 1);
  const f = w.fruits.items[0];
  assert.ok(f.x - f.size / 2 >= 0 && f.x + f.size / 2 <= 400);
  assert.ok(f.size >= 60 && f.size <= 80);
});

test('difficulty ramps every 5 s: faster fall, shorter spawn interval', () => {
  const w = world();
  run(w, 5.05);
  assert.equal(w.fallSpeed, GAME_CONFIG.initialFallSpeed + GAME_CONFIG.fallSpeedIncrease);
  assert.ok(Math.abs(w.spawnInterval - GAME_CONFIG.initialSpawnInterval * 0.85) < 1e-9);
});

test('game over when an unsliced fruit reaches the bottom', () => {
  const w = world();
  run(w, 8);
  assert.equal(w.over, true);
});

test('a swipe through a fruit slices it into two halves with juice', () => {
  const sliced = [];
  const w = world({ onSlice: (k) => sliced.push(k) });
  run(w, 1.6);
  const f = w.fruits.items[0];
  const kind = f.kind;
  const hits = w.slicePath(f.x - 100, f.y, f.x + 100, f.y);
  assert.equal(hits, 1);
  assert.equal(w.fruits.count, 0);
  assert.equal(w.score, 1);
  assert.deepEqual(w.sliced, [kind]);
  assert.deepEqual(sliced, [kind]);
  assert.equal(w.halves.count, 2);
  assert.equal(w.pops.count, 1);
  assert.ok(w.particles.count >= GAME_CONFIG.particlesMin);
  // halves fly apart
  const [a, b] = w.halves.items;
  assert.ok(Math.sign(a.vx - b.vx) !== 0 || Math.sign(a.vy - b.vy) !== 0);
});

test('one swipe can slice several fruits (combo)', () => {
  const w = world();
  run(w, 4.3);
  const n = w.fruits.count;
  assert.ok(n >= 2, `expected ≥2 fruits, got ${n}`);
  assert.equal(w.slicePath(-50, -50, -50, -50), 0);
  // sweep the whole screen in vertical strokes
  let hits = 0;
  for (let x = 0; x <= 400; x += 20) hits += w.slicePath(x, -100, x, 800);
  assert.equal(hits, n);
  assert.equal(w.score, n);
});

test('taps slice too (original mechanic), misses do nothing', () => {
  const w = world();
  run(w, 1.6);
  const f = w.fruits.items[0];
  assert.equal(w.tapAt(f.x + 500, f.y), 0);
  assert.equal(w.tapAt(f.x + f.size / 2 + 5, f.y), 1); // within hit padding
});

test('no slicing after game over; effects still finish and get culled', () => {
  const w = world();
  run(w, 1.6);
  const f = w.fruits.items[0];
  w.slicePath(f.x - 100, f.y, f.x + 100, f.y);
  w.over = true;
  w.fruits.acquire();
  assert.equal(w.tapAt(0, 0), 0);
  run(w, 3);
  assert.equal(w.halves.count, 0, 'halves culled once off-screen');
  assert.equal(w.particles.count, 0, 'particles expire');
  assert.equal(w.pops.count, 0);
});

test('pools never grow: spawning past capacity is dropped, not allocated', () => {
  const w = world();
  const items = w.fruits.items;
  for (let i = 0; i < GAME_CONFIG.maxFruits + 10; i++) w._spawn();
  assert.equal(w.fruits.count, GAME_CONFIG.maxFruits);
  assert.equal(w.fruits.items, items);
  assert.equal(w.fruits.items.length, GAME_CONFIG.maxFruits);
});

test('ObjectPool swap-release keeps live items packed', () => {
  const p = new ObjectPool(3, () => ({ v: 0 }));
  p.acquire().v = 1;
  p.acquire().v = 2;
  p.acquire().v = 3;
  assert.equal(p.acquire(), null);
  p.release(0);
  assert.equal(p.count, 2);
  assert.deepEqual(p.items.slice(0, 2).map((o) => o.v).sort(), [2, 3]);
});

test('ParticlePool expires and compacts', () => {
  const p = new ParticlePool(4);
  p.spawn(0, 0, 10, 0, 5, 0.1, 1);
  p.spawn(0, 0, 10, 0, 5, 1, 2);
  assert.equal(p.spawn(0, 0, 0, 0, 1, 1, 0) && p.spawn(0, 0, 0, 0, 1, 1, 0), true);
  assert.equal(p.spawn(0, 0, 0, 0, 1, 1, 0), false);
  p.update(0.2);
  assert.equal(p.count, 3);
  assert.ok(p.alpha(0) < 1);
});

test('particleScale halves juice on low quality', () => {
  const w = world();
  w.particleScale = 0.5;
  run(w, 1.6);
  const f = w.fruits.items[0];
  w.tapAt(f.x, f.y);
  assert.ok(w.particles.count <= Math.round((GAME_CONFIG.particlesMin + GAME_CONFIG.particlesRange) * 0.5));
});

test('popScale grows then vanishes', () => {
  assert.equal(popScale(0), 1);
  assert.ok(Math.abs(popScale(0.5) - 1.3) < 1e-9);
  assert.equal(popScale(1), 0);
});

test('atlas layout: no overlapping cells, everything inside the bitmap', () => {
  const L = atlasLayout(17, 160);
  const rects = [
    ...L.fruit.map((r) => ({ ...r, s: 160 })),
    ...L.dot.map((r) => ({ ...r, s: DOT_CELL })),
    { ...L.disc, s: 160 },
  ];
  for (const r of rects) {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.s <= L.width && r.y + r.s <= L.height);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlap = a.x < b.x + b.s && b.x < a.x + a.s && a.y < b.y + b.s && b.y < a.y + a.s;
      assert.ok(!overlap, `cells ${i} and ${j} overlap`);
    }
  }
  assert.ok(L.width <= 2048);
});

test('trail keeps the newest points and expires old ones', () => {
  const t = createTrail(4, 100);
  for (let i = 0; i < 6; i++) t.push(i, i * 2, i * 10);
  assert.equal(t.length, 4);
  assert.equal(t.xAt(0), 2);
  assert.equal(t.yAt(3), 10);
  t.expire(145); // keeps t ≥ 45 → points at 50
  assert.equal(t.length, 1);
  assert.equal(t.xAt(0), 5);
  t.clear();
  assert.equal(t.length, 0);
});

test('quality governor steps down once on sustained heavy frame work', () => {
  const q = createQualityGovernor({ budgetMs: 20, window: 10 });
  assert.equal(q.dpr(3), 2);
  for (let i = 0; i < 9; i++) assert.equal(q.sample(16), false);
  assert.equal(q.sample(16), false);
  let changed = false;
  for (let i = 0; i < 10; i++) changed = q.sample(33) || changed;
  assert.equal(changed, true);
  assert.equal(q.level, 1);
  assert.equal(q.dpr(3), 1);
  assert.equal(q.particleScale(), 0.5);
  assert.equal(q.sample(5), false); // never steps back up
});

test('quality governor ignores one-off stalls', () => {
  const q = createQualityGovernor({ budgetMs: 20, window: 5 });
  for (let i = 0; i < 20; i++) q.sample(i % 5 === 0 ? 1000 : 16);
  assert.equal(q.level, 0);
});
