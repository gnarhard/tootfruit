import { ObjectPool, ParticlePool } from './pools.js';
import { segmentHitsCircle } from './geometry.js';

/** Gameplay tuning. Timing values match the original Flutter game. */
export const GAME_CONFIG = Object.freeze({
  initialFallSpeed: 180, // px/s
  fallSpeedIncrease: 25, // px/s added every period
  initialSpawnInterval: 1.5, // s
  difficultyMultiplier: 0.85, // spawn interval factor every period
  difficultyPeriod: 5, // s
  minFruitSize: 60,
  fruitSizeRange: 20,
  minSpin: 1, // rad/s
  spinRange: 3,
  hitPadding: 14, // forgiving hit radius beyond the sprite
  maxFruits: 48,
  maxHalves: 96,
  maxParticles: 384,
  maxPops: 24,
  particlesMin: 8,
  particlesRange: 5,
  particleSpeedMin: 80,
  particleSpeedRange: 160,
  particleSizeMin: 4,
  particleSizeRange: 6,
  particleLifeMin: 0.3,
  particleLifeRange: 0.2,
  popLife: 0.2,
  halfGravity: 1400, // px/s²
  halfSplitSpeed: 140,
  halfLift: 160,
  halfCarry: 90, // push along the cut direction
  halfSpin: 3,
});

/** Cut direction used for taps (a straight downward chop). */
const TAP_DIR_X = 0;
const TAP_DIR_Y = 1;

/**
 * Pure simulation: no DOM, no canvas, no timers. Deterministic given `rng`.
 * Coordinates are CSS pixels; (x, y) are sprite centres.
 */
export class World {
  /**
   * @param {{
   *   kinds: number,
   *   rng?: () => number,
   *   config?: typeof GAME_CONFIG,
   *   onSlice?: (kind: number) => void,
   * }} opts
   */
  constructor({ kinds, rng = Math.random, config = GAME_CONFIG, onSlice = () => {} }) {
    this.kinds = kinds;
    this.rng = rng;
    this.cfg = config;
    this.onSlice = onSlice;
    this.fruits = new ObjectPool(config.maxFruits, () => ({ kind: 0, x: 0, y: 0, size: 0, rot: 0, spin: 0 }));
    this.halves = new ObjectPool(config.maxHalves, () => ({
      kind: 0, side: 0, x: 0, y: 0, vx: 0, vy: 0, size: 0, rot: 0, spin: 0,
    }));
    this.pops = new ObjectPool(config.maxPops, () => ({ x: 0, y: 0, size: 0, life: 0 }));
    this.particles = new ParticlePool(config.maxParticles);
    /** Fraction of particles to emit; lowered by the quality governor. */
    this.particleScale = 1;
    this.width = 0;
    this.height = 0;
    this.reset(0, 0);
  }

  reset(width, height) {
    this.width = width;
    this.height = height;
    this.fruits.clear();
    this.halves.clear();
    this.pops.clear();
    this.particles.clear();
    this.score = 0;
    /** @type {number[]} kinds sliced, in order */
    this.sliced = [];
    this.over = false;
    this.elapsed = 0;
    this.fallSpeed = this.cfg.initialFallSpeed;
    this.spawnInterval = this.cfg.initialSpawnInterval;
    this.sinceSpawn = 0;
    this.lastDifficulty = 0;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  update(dt) {
    if (!this.over) this._updatePlay(dt);
    this._updateEffects(dt);
  }

  /** Slice every fruit crossed by a swipe segment. @returns number sliced */
  slicePath(x0, y0, x1, y1) {
    if (this.over) return 0;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const dirX = len > 0 ? (x1 - x0) / len : TAP_DIR_X;
    const dirY = len > 0 ? (y1 - y0) / len : TAP_DIR_Y;
    const pad = this.cfg.hitPadding;
    const pool = this.fruits;
    let hits = 0;
    for (let i = pool.count - 1; i >= 0; i--) {
      const f = pool.items[i];
      if (segmentHitsCircle(x0, y0, x1, y1, f.x, f.y, f.size / 2 + pad)) {
        this._slice(f, dirX, dirY);
        pool.release(i);
        hits++;
      }
    }
    return hits;
  }

  tapAt(x, y) {
    return this.slicePath(x, y, x, y);
  }

  _updatePlay(dt) {
    const c = this.cfg;
    this.elapsed += dt;
    if (this.elapsed - this.lastDifficulty >= c.difficultyPeriod) {
      this.spawnInterval *= c.difficultyMultiplier;
      this.fallSpeed += c.fallSpeedIncrease;
      this.lastDifficulty = this.elapsed;
    }

    this.sinceSpawn += dt;
    if (this.sinceSpawn >= this.spawnInterval) {
      this.sinceSpawn = 0;
      this._spawn();
    }

    const pool = this.fruits;
    const fall = this.fallSpeed * dt;
    for (let i = 0; i < pool.count; i++) {
      const f = pool.items[i];
      f.y += fall;
      f.rot += f.spin * dt;
      if (f.y + f.size / 2 >= this.height) this.over = true;
    }
  }

  _updateEffects(dt) {
    const c = this.cfg;
    const halves = this.halves;
    for (let i = halves.count - 1; i >= 0; i--) {
      const h = halves.items[i];
      h.vy += c.halfGravity * dt;
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.rot += h.spin * dt;
      // Cull once fully off-screen.
      if (h.y - h.size > this.height || h.x < -h.size || h.x > this.width + h.size) halves.release(i);
    }

    const pops = this.pops;
    for (let i = pops.count - 1; i >= 0; i--) {
      const p = pops.items[i];
      p.life += dt;
      if (p.life >= c.popLife) pops.release(i);
    }

    this.particles.update(dt);
  }

  _spawn() {
    const f = this.fruits.acquire();
    if (!f) return;
    const c = this.cfg;
    const r = this.rng;
    f.kind = Math.floor(r() * this.kinds);
    f.size = c.minFruitSize + r() * c.fruitSizeRange;
    f.x = r() * Math.max(0, this.width - f.size) + f.size / 2;
    f.y = -f.size / 2;
    f.rot = 0;
    f.spin = (c.minSpin + r() * c.spinRange) * (r() < 0.5 ? -1 : 1);
  }

  _slice(f, dirX, dirY) {
    const c = this.cfg;
    const r = this.rng;
    this.score++;
    this.sliced.push(f.kind);
    this.onSlice(f.kind);

    // Two halves split apart along the sprite's local x axis.
    const nx = Math.cos(f.rot);
    const ny = Math.sin(f.rot);
    for (let side = 0; side < 2; side++) {
      const h = this.halves.acquire();
      if (!h) break;
      const sign = side === 0 ? -1 : 1;
      h.kind = f.kind;
      h.side = side;
      h.x = f.x;
      h.y = f.y;
      h.size = f.size;
      h.rot = f.rot;
      h.vx = sign * nx * c.halfSplitSpeed + dirX * c.halfCarry;
      h.vy = sign * ny * c.halfSplitSpeed + dirY * c.halfCarry - c.halfLift;
      h.spin = f.spin + sign * c.halfSpin;
    }

    const pop = this.pops.acquire();
    if (pop) {
      pop.x = f.x;
      pop.y = f.y;
      pop.size = f.size;
      pop.life = 0;
    }

    const n = Math.round((c.particlesMin + Math.floor(r() * c.particlesRange)) * this.particleScale);
    for (let i = 0; i < n; i++) {
      const angle = r() * Math.PI * 2;
      const speed = c.particleSpeedMin + r() * c.particleSpeedRange;
      this.particles.spawn(
        f.x,
        f.y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        c.particleSizeMin + r() * c.particleSizeRange,
        c.particleLifeMin + r() * c.particleLifeRange,
        f.kind,
      );
    }
  }
}

/** Pop flash scale curve: 1 → 1.3 → 0 (same as the original). */
export function popScale(t) {
  if (t < 0.5) return 1 + 0.3 * (t / 0.5);
  return 1.3 * (1 - (t - 0.5) / 0.5);
}
