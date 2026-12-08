/**
 * Runtime sprite atlas. Every fruit SVG is rasterised once into a single
 * canvas at the device's resolution, plus one juice dot per fruit colour and
 * a white disc for the pop flash. Each frame then draws sub-rectangles of one
 * bitmap: no per-frame SVG rasterisation and no texture switches.
 */
export const DOT_CELL = 24;

/**
 * Pure layout: fruits in a grid of `cell`-sized squares, then a row of
 * `kinds` dots plus one disc (disc uses a full cell for a smooth edge).
 *
 * @param {number} kinds
 * @param {number} cell px
 * @param {number} maxWidth px
 */
export function atlasLayout(kinds, cell, maxWidth = 2048) {
  const cols = Math.max(1, Math.min(kinds, Math.floor(maxWidth / cell)));
  const fruitRows = Math.ceil(kinds / cols);
  const fruit = [];
  for (let i = 0; i < kinds; i++) {
    fruit.push({ x: (i % cols) * cell, y: Math.floor(i / cols) * cell });
  }
  const dotsY = fruitRows * cell;
  const dotsPerRow = Math.floor((cols * cell) / DOT_CELL);
  const dot = [];
  for (let i = 0; i < kinds; i++) {
    dot.push({ x: (i % dotsPerRow) * DOT_CELL, y: dotsY + Math.floor(i / dotsPerRow) * DOT_CELL });
  }
  const dotRows = Math.ceil(kinds / dotsPerRow);
  const disc = { x: 0, y: dotsY + dotRows * DOT_CELL };
  return {
    cell,
    fruit,
    dot,
    disc,
    width: cols * cell,
    height: disc.y + cell,
  };
}

/**
 * @param {HTMLImageElement[]} images decoded fruit images, index = kind
 * @param {string[]} colors css colours, index = kind
 * @param {number} cell px per fruit cell (already multiplied by DPR)
 */
export function buildAtlas(images, colors, cell) {
  const layout = atlasLayout(images.length, cell);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');

  images.forEach((img, i) => {
    const { x, y } = layout.fruit[i];
    const w = img.naturalWidth || cell;
    const h = img.naturalHeight || cell;
    const scale = Math.min(cell / w, cell / h);
    const dw = w * scale;
    const dh = h * scale;
    if (img.complete && img.naturalWidth) {
      ctx.drawImage(img, x + (cell - dw) / 2, y + (cell - dh) / 2, dw, dh);
    }
  });

  const r = DOT_CELL / 2;
  colors.forEach((color, i) => {
    const { x, y } = layout.dot[i];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + r, y + r, r - 1, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(layout.disc.x + cell / 2, layout.disc.y + cell / 2, cell / 2 - 1, 0, Math.PI * 2);
  ctx.fill();

  return { canvas, layout };
}

/** Frees the bitmap memory promptly (canvas GC can lag on mobile). */
export function disposeAtlas(atlas) {
  if (!atlas) return;
  atlas.canvas.width = 0;
  atlas.canvas.height = 0;
}
