import { STORAGE_KEYS } from './storage.js';

export const LEADERBOARD_SIZE = 10;
export const NAME_MAX_LENGTH = 8;
const REQUEST_TIMEOUT_MS = 5000;

/** @typedef {{ name: string, score: number, ts: number }} Entry */
/** @typedef {{ entries: Entry[], rank: number, offline?: boolean }} SubmitResult */

/** Uppercase, printable ASCII letters/digits/space only, max 8 chars. */
export function sanitizeName(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .trim()
    .slice(0, NAME_MAX_LENGTH);
}

/**
 * Pure: insert `entry`, sort by score desc (earlier timestamp wins ties),
 * keep the top `size`. rank is the 0-based index, or -1 if it fell off.
 * @param {Entry[]} entries
 * @param {Entry} entry
 */
export function insertEntry(entries, entry, size = LEADERBOARD_SIZE) {
  const next = [...entries, entry].sort((a, b) => b.score - a.score || a.ts - b.ts).slice(0, size);
  return { entries: next, rank: next.indexOf(entry) };
}

function isEntry(e) {
  return e && typeof e.name === 'string' && Number.isFinite(e.score) && Number.isFinite(e.ts);
}

/** Leaderboard kept in this browser only. */
export function createLocalLeaderboard(store, key = STORAGE_KEYS.leaderboard) {
  const read = () => {
    const raw = store.getJson(key, []);
    return Array.isArray(raw) ? raw.filter(isEntry) : [];
  };
  return {
    /** No server, nothing to start. */
    startRun() {},
    async top() {
      return read();
    },
    /** @returns {Promise<SubmitResult>} */
    async submit(name, score, now = Date.now()) {
      const result = insertEntry(read(), { name: sanitizeName(name), score, ts: now });
      store.setJson(key, result.entries);
      return result;
    },
  };
}

/**
 * Global leaderboard over HTTP (server/ on Fly.io). Contract:
 *   POST {base}/runs                         → { runId }   (at game start)
 *   GET  {base}/scores                       → { entries: Entry[] }
 *   POST {base}/scores {runId, name, score}  → { entries: Entry[], rank: number }
 * The server bounds each score by the time since its run started. Starting
 * the run at PLAY also wakes a scaled-to-zero machine before game over.
 * Falls back to the local board when the network or server fails, so the
 * game never blocks on a cold or missing backend.
 */
export function createRemoteLeaderboard({ baseUrl, fetchFn = (...a) => fetch(...a), fallback }) {
  const base = baseUrl.replace(/\/$/, '');
  const request = async (path, init) => {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetchFn(base + path, { ...init, signal: ctrl?.signal });
      if (!res.ok) throw new Error(`leaderboard ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  let runId = null;
  return {
    startRun() {
      runId = request('/runs', { method: 'POST' })
        .then((body) => body.runId ?? null)
        .catch(() => null);
    },
    async top() {
      try {
        const body = await request('/scores', { method: 'GET' });
        return (body.entries ?? []).filter(isEntry);
      } catch {
        return fallback.top();
      }
    },
    async submit(name, score) {
      try {
        const id = await runId;
        runId = null;
        if (!id) throw new Error('no run');
        const body = await request('/scores', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId: id, name: sanitizeName(name), score }),
        });
        return { entries: (body.entries ?? []).filter(isEntry), rank: body.rank ?? -1 };
      } catch {
        return { ...(await fallback.submit(name, score)), offline: true };
      }
    },
  };
}

/** Remote when an API base is configured, local otherwise. */
export function createLeaderboard({ apiBase, store, fetchFn }) {
  const local = createLocalLeaderboard(store);
  return apiBase ? createRemoteLeaderboard({ baseUrl: apiBase, fetchFn, fallback: local }) : local;
}
