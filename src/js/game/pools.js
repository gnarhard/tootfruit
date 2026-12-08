/**
 * Fixed-capacity pools. Nothing here allocates after construction, so the
 * game loop produces no garbage and never triggers GC pauses mid-swipe.
 */

/**
 * Pool of reusable plain objects with swap-remove. Iterate `items[0..count)`.
 * @template T
 */
export class ObjectPool {
  /**
   * @param {number} capacity
   * @param {() => T} factory
   */
  constructor(capacity, factory) {
    /** @type {T[]} */
    this.items = Array.from({ length: capacity }, factory);
    this.count = 0;
  }

  get capacity() {
    return this.items.length;
  }

  /** @returns {T | null} a recycled object (caller must set every field) */
  acquire() {
    return this.count < this.items.length ? this.items[this.count++] : null;
  }

  /** O(1): moves the last live item into slot i. Iterate backwards when releasing. */
  release(i) {
    const last = --this.count;
    if (i !== last) {
      const tmp = this.items[i];
      this.items[i] = this.items[last];
      this.items[last] = tmp;
    }
  }

  clear() {
    this.count = 0;
  }
}

/** Struct-of-arrays particle store: cache-friendly, typed, allocation-free. */
export class ParticlePool {
  constructor(capacity) {
    this.capacity = capacity;
    this.count = 0;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
  }

  spawn(x, y, vx, vy, size, maxLife, kind) {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.size[i] = size;
    this.life[i] = 0;
    this.maxLife[i] = maxLife;
    this.kind[i] = kind;
    return true;
  }

  update(dt) {
    const shrink = Math.min(1, Math.max(0.5, 1 - dt * 2));
    for (let i = this.count - 1; i >= 0; i--) {
      const life = this.life[i] + dt;
      if (life >= this.maxLife[i]) {
        this._remove(i);
        continue;
      }
      this.life[i] = life;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.size[i] *= shrink;
    }
  }

  /** 1 → 0 over the particle's lifetime. */
  alpha(i) {
    return 1 - this.life[i] / this.maxLife[i];
  }

  clear() {
    this.count = 0;
  }

  _remove(i) {
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.size[i] = this.size[last];
    this.life[i] = this.life[last];
    this.maxLife[i] = this.maxLife[last];
    this.kind[i] = this.kind[last];
  }
}
