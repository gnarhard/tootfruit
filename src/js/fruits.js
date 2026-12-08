/**
 * Fruit catalogue and colour helpers.
 *
 * Colour helpers mirror tinycolor2's HSL lighten/darken semantics so the
 * page palette matches the original app.
 */

/** @typedef {{ id: string, title: string, emoji: string, color: string, darkText: boolean }} Fruit */

/** @type {readonly Fruit[]} */
export const FRUITS = Object.freeze([
  { id: 'peach', title: 'Poopy Peach', emoji: '🍑', color: '#fe9e57', darkText: false },
  { id: 'strawberry', title: 'Stinky Strawberry', emoji: '🍓', color: '#e34b50', darkText: false },
  { id: 'blueberry', title: 'Pooberry', emoji: '🫐', color: '#4f86f7', darkText: false },
  { id: 'banana', title: 'Brown Banana', emoji: '🍌', color: '#fff263', darkText: true },
  { id: 'cherry', title: 'Airy Cherry', emoji: '🍒', color: '#d2042d', darkText: false },
  { id: 'pineapple', title: "Ploppin' Pineapple", emoji: '🍍', color: '#feea63', darkText: true },
  { id: 'kiwi', title: 'Krappy Kiwi', emoji: '🥝', color: '#b9ca50', darkText: false },
  { id: 'mango', title: 'Manure Mango', emoji: '🥭', color: '#f4bb44', darkText: false },
  { id: 'tomato', title: 'Tooty Tomato', emoji: '🍅', color: '#ff6347', darkText: false },
  { id: 'pear', title: 'Putrid Pear', emoji: '🍐', color: '#d1e231', darkText: true },
  { id: 'grapes', title: 'Gassy Grape', emoji: '🍇', color: '#6f2da8', darkText: false },
  { id: 'lemon', title: 'Lewd Lemon', emoji: '🍋', color: '#fff44f', darkText: true },
  { id: 'coconut', title: 'Cocobutt', emoji: '🥥', color: '#965a3e', darkText: false },
  { id: 'avocado', title: 'Acrid Avocado', emoji: '🥑', color: '#648000', darkText: false },
  { id: 'orange', title: 'Oderous Orange', emoji: '🍊', color: '#ffa836', darkText: false },
  { id: 'watermelon', title: 'Watersmellon', emoji: '🍉', color: '#e37383', darkText: false },
  { id: 'appleGreen', title: 'Sour Crapple', emoji: '🍏', color: '#78a24c', darkText: false },
]);

export const DEFAULT_FRUIT_ID = FRUITS[0].id;

const TEXT_SHIFT = 30;
const CONTRAST_SHIFT = 50;
const EDGE_WHITE_MIX = 0.15;

/**
 * Case-insensitive lookup.
 * @param {string | null | undefined} id
 * @returns {number} index into FRUITS, or -1
 */
export function fruitIndex(id) {
  if (!id) return -1;
  const needle = String(id).toLowerCase();
  return FRUITS.findIndex((f) => f.id.toLowerCase() === needle);
}

/** @param {string | null | undefined} id */
export function findFruit(id) {
  const i = fruitIndex(id);
  return i < 0 ? null : FRUITS[i];
}

/** Wraps around in both directions. */
export function stepFruit(index, delta) {
  const n = FRUITS.length;
  return (((index + delta) % n) + n) % n;
}

/** @param {string} hex '#rrggbb' */
export function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgbToHex([r, g, b]) {
  const h = (n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/** Shift HSL lightness by `amount` percent (negative darkens), clamped. */
export function shiftLightness(hex, amount) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const next = Math.min(1, Math.max(0, l + amount / 100));
  return rgbToHex(hslToRgb([h, s, next]));
}

/** Linear RGB mix: t=0 → a, t=1 → b. */
export function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((v, i) => v + (cb[i] - v) * t));
}

/**
 * All colours a fruit page needs.
 * @param {Fruit} fruit
 */
export function fruitPalette(fruit) {
  const sign = fruit.darkText ? -1 : 1;
  return {
    bg: fruit.color,
    bgEdge: mixHex(fruit.color, '#ffffff', EDGE_WHITE_MIX),
    text: shiftLightness(fruit.color, sign * TEXT_SHIFT),
    contrast: shiftLightness(fruit.color, sign * CONTRAST_SHIFT),
  };
}
