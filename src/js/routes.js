import { FRUITS, findFruit } from './fruits.js';

export const SCREEN_TOOT = 'toot';
export const SCREEN_FAIRY = 'fairy';
export const FAIRY_PATH = '/toot-fairy';

const FAIRY_SEGMENTS = new Set(['toot-fairy', 'toot_fairy']);
const TOOT_PREFIX = 'toot';

/**
 * @typedef {{ screen: 'toot' | 'fairy', fruit: string | null }} Route
 */

function segmentsOf(path) {
  return path
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));
}

function routeFromSegments(segments) {
  if (segments.length === 0) return null;
  const [first, second] = segments;
  const head = first.toLowerCase();
  if (FAIRY_SEGMENTS.has(head)) return { screen: SCREEN_FAIRY, fruit: null };
  if (head === TOOT_PREFIX) {
    return { screen: SCREEN_TOOT, fruit: findFruit(second)?.id ?? null };
  }
  const fruit = findFruit(first);
  return fruit ? { screen: SCREEN_TOOT, fruit: fruit.id } : null;
}

/**
 * Resolves canonical paths (`/banana`, `/toot-fairy`) plus every legacy
 * Flutter form (`/toot/banana`, `/#/banana`, `/#/toot/banana`, `?fruit=`).
 * Unknown values fall back to the toot screen with no fruit preference.
 *
 * @param {{ pathname: string, hash?: string, search?: string }} loc
 * @returns {Route}
 */
export function resolveRoute({ pathname, hash = '', search = '' }) {
  const fromHash = hash.startsWith('#/') ? routeFromSegments(segmentsOf(hash.slice(1))) : null;
  if (fromHash) return fromHash;

  const fromPath = routeFromSegments(segmentsOf(pathname));
  if (fromPath) return fromPath;

  const queryFruit = findFruit(new URLSearchParams(search).get('fruit'));
  return { screen: SCREEN_TOOT, fruit: queryFruit?.id ?? null };
}

/** @param {string} fruitId */
export function fruitPath(fruitId) {
  return `/${fruitId}`;
}

export const ALL_FRUIT_PATHS = FRUITS.map((f) => fruitPath(f.id));
