import http from 'node:http';
import { createStore } from './store.js';
import { createApp } from './app.js';
import { createRateLimiter } from './rate-limit.js';

const PORT = Number(process.env.PORT ?? 8080);
const DATABASE_PATH = process.env.DATABASE_PATH ?? '/data/leaderboard.db';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (ALLOWED_ORIGINS.length === 0) console.warn('ALLOWED_ORIGINS is empty: browsers will be blocked by CORS');

const store = createStore(DATABASE_PATH);
const app = createApp({
  store,
  allowedOrigins: ALLOWED_ORIGINS,
  limits: {
    runs: createRateLimiter({ capacity: 30, refillPerSecond: 0.5 }),
    scores: createRateLimiter({ capacity: 10, refillPerSecond: 0.1 }),
  },
});

const server = http.createServer(app);
server.keepAliveTimeout = 5_000;
server.listen(PORT, '0.0.0.0', () => console.log(`leaderboard listening on :${PORT} (db ${DATABASE_PATH})`));

// Fly stops idle machines with SIGINT; close cleanly so the WAL is checkpointed.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
