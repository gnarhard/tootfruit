import { popScale } from './world.js';
import { DOT_CELL } from './atlas.js';

const POP_ALPHA = 0.6;
const TRAIL_MIN_WIDTH = 2;
const TRAIL_MAX_WIDTH = 10;
const TRAIL_COLOR = 'rgba(255,255,255,0.9)';

/**
 * Canvas 2D renderer. Every sprite is one drawImage from the shared atlas
 * with a single setTransform (no save/restore, no paths, no shadows), so the
 * browser can batch draws from one texture. The static sky is CSS behind a
 * transparent canvas and is never redrawn.
 */
export class Renderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.atlas = null;
  }

  setAtlas(atlas) {
    this.atlas = atlas;
  }

  resize(cssWidth, cssHeight, dpr) {
    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = dpr;
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
  }

  /**
   * @param {import('./world.js').World} world
   * @param {ReturnType<import('./trail.js').createTrail>} trail
   */
  draw(world, trail) {
    const ctx = this.ctx;
    const d = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.atlas) return;

    const img = this.atlas.canvas;
    const L = this.atlas.layout;
    const cell = L.cell;

    // Whole fruits (skip any still fully above the top edge).
    const fruits = world.fruits;
    for (let i = 0; i < fruits.count; i++) {
      const f = fruits.items[i];
      if (f.y + f.size < 0) continue;
      const s = f.size * d;
      const c = Math.cos(f.rot);
      const n = Math.sin(f.rot);
      ctx.setTransform(c, n, -n, c, f.x * d, f.y * d);
      const src = L.fruit[f.kind];
      ctx.drawImage(img, src.x, src.y, cell, cell, -s / 2, -s / 2, s, s);
    }

    // Halves: left or right half of the same atlas cell.
    const halves = world.halves;
    const half = cell / 2;
    for (let i = 0; i < halves.count; i++) {
      const h = halves.items[i];
      const s = h.size * d;
      const c = Math.cos(h.rot);
      const n = Math.sin(h.rot);
      ctx.setTransform(c, n, -n, c, h.x * d, h.y * d);
      const src = L.fruit[h.kind];
      const sx = src.x + (h.side === 0 ? 0 : half);
      const dx = h.side === 0 ? -s / 2 : 0;
      ctx.drawImage(img, sx, src.y, half, cell, dx, -s / 2, s / 2, s);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Pop flashes.
    const pops = world.pops;
    const popLife = world.cfg.popLife;
    for (let i = 0; i < pops.count; i++) {
      const p = pops.items[i];
      const t = p.life / popLife;
      const s = p.size * popScale(t) * d;
      if (s <= 0) continue;
      ctx.globalAlpha = POP_ALPHA * (1 - t);
      ctx.drawImage(img, L.disc.x, L.disc.y, cell, cell, p.x * d - s / 2, p.y * d - s / 2, s, s);
    }

    // Juice particles.
    const P = world.particles;
    for (let i = 0; i < P.count; i++) {
      const s = P.size[i] * d;
      const dot = L.dot[P.kind[i]];
      ctx.globalAlpha = P.alpha(i);
      ctx.drawImage(img, dot.x, dot.y, DOT_CELL, DOT_CELL, P.x[i] * d - s / 2, P.y[i] * d - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    this._drawTrail(trail);
  }

  _drawTrail(trail) {
    const n = trail.length;
    if (n < 2) return;
    const ctx = this.ctx;
    const d = this.dpr;
    ctx.strokeStyle = TRAIL_COLOR;
    ctx.lineCap = 'round';
    for (let i = 1; i < n; i++) {
      ctx.lineWidth = (TRAIL_MIN_WIDTH + ((TRAIL_MAX_WIDTH - TRAIL_MIN_WIDTH) * i) / (n - 1)) * d;
      ctx.beginPath();
      ctx.moveTo(trail.xAt(i - 1) * d, trail.yAt(i - 1) * d);
      ctx.lineTo(trail.xAt(i) * d, trail.yAt(i) * d);
      ctx.stroke();
    }
  }
}
