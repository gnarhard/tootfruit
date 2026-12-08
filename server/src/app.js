import { isPlausibleScore } from './score-bounds.js';

export const NAME_MAX_LENGTH = 8;
/** Same pattern the client generates (src/js/leaderboard.js). */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9-]{16,64}$/;
const MAX_BODY_BYTES = 1024;
const PREFLIGHT_MAX_AGE = '86400';

/** Same rule as the client: uppercase A–Z, 0–9, space; max 8. */
export function sanitizeName(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .trim()
    .slice(0, NAME_MAX_LENGTH);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY_BYTES) {
      req.resume(); // drain without buffering so the 413 can still be sent
      reject(new HttpError(413, 'body too large'));
      return;
    }
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'body too large'));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new HttpError(400, 'invalid json'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * HTTP handler for the leaderboard API.
 *
 *   GET  /scores                       → { entries }
 *   POST /runs                         → { runId }        (call when a game starts)
 *   POST /scores { runId, deviceId, name, score } → { entries, rank }
 *   GET  /healthz                      → ok
 *
 * A score must be submitted with a fresh run id, and can't exceed what the
 * spawn schedule allows in the server-measured time since that run began.
 * One entry per device + name is kept (the best score). Clients without a
 * valid deviceId (pages loaded before it existed) get a per-run key, so
 * their scores never merge.
 *
 * @param {{
 *   store: ReturnType<import('./store.js').createStore>,
 *   allowedOrigins: string[],
 *   limits: { runs: { take(k: string, now: number): boolean }, scores: { take(k: string, now: number): boolean } },
 *   now?: () => number,
 * }} deps
 */
export function createApp({ store, allowedOrigins, limits, now = Date.now }) {
  const origins = new Set(allowedOrigins);

  function cors(req, res) {
    const origin = req.headers.origin;
    if (origin && (origins.has(origin) || origins.has('*'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }

  function send(res, status, body) {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, {
      'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
      'cache-control': 'no-store',
    });
    res.end(payload);
  }

  function clientKey(req) {
    // Fly's proxy sets Fly-Client-IP; fall back to the socket for local runs.
    return String(req.headers['fly-client-ip'] ?? req.socket.remoteAddress ?? 'unknown');
  }

  async function route(req, res) {
    const { pathname } = new URL(req.url, 'http://x');
    const t = now();

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      res.setHeader('Access-Control-Max-Age', PREFLIGHT_MAX_AGE);
      res.writeHead(204);
      return res.end();
    }

    if (pathname === '/healthz' && req.method === 'GET') return send(res, 200, 'ok');

    if (pathname === '/scores' && req.method === 'GET') return send(res, 200, { entries: store.top() });

    if (pathname === '/runs' && req.method === 'POST') {
      if (!limits.runs.take(clientKey(req), t)) throw new HttpError(429, 'slow down');
      return send(res, 201, { runId: store.startRun(t) });
    }

    if (pathname === '/scores' && req.method === 'POST') {
      if (!limits.scores.take(clientKey(req), t)) throw new HttpError(429, 'slow down');
      const body = await readJson(req);
      const name = sanitizeName(body.name);
      if (!name) throw new HttpError(400, 'name required');
      if (typeof body.runId !== 'string') throw new HttpError(400, 'runId required');
      const started = store.takeRun(body.runId, t);
      if (started === null) throw new HttpError(409, 'unknown or used run');
      if (!isPlausibleScore(body.score, (t - started) / 1000)) throw new HttpError(422, 'implausible score');
      const device =
        typeof body.deviceId === 'string' && DEVICE_ID_PATTERN.test(body.deviceId) ? body.deviceId : `run-${body.runId}`;
      return send(res, 201, store.addScore(device, name, body.score, t));
    }

    throw new HttpError(404, 'not found');
  }

  return async function handler(req, res) {
    cors(req, res);
    try {
      await route(req, res);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'internal error' : err.message });
    }
  };
}
