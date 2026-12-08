import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export const LEADERBOARD_SIZE = 10;
const KEEP_ROWS = 500; // prune below this rank; nobody scrolls that far
const RUN_TTL_MS = 30 * 60 * 1000;

/** v1 tables had no device column: give each old row its own device. */
function migrate(db) {
  const columns = db.prepare('PRAGMA table_info(scores)').all().map((c) => c.name);
  if (columns.includes('device')) return;
  db.exec(`
    ALTER TABLE scores ADD COLUMN device TEXT NOT NULL DEFAULT '';
    UPDATE scores SET device = 'legacy-' || id;
  `);
}

/**
 * SQLite persistence for scores and single-use game runs.
 * @param {string} path file path, or ':memory:' for tests
 */
export function createStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS scores (
      id INTEGER PRIMARY KEY,
      device TEXT NOT NULL,
      name TEXT NOT NULL,
      score INTEGER NOT NULL,
      ts INTEGER NOT NULL
    );
  `);
  migrate(db);
  db.exec(`
    CREATE INDEX IF NOT EXISTS scores_rank ON scores (score DESC, ts ASC);
    CREATE UNIQUE INDEX IF NOT EXISTS scores_device_name ON scores (device, name);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      started INTEGER NOT NULL
    );
  `);

  const topStmt = db.prepare('SELECT id, name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?');
  // One row per device + name; only a higher score replaces it.
  const upsertScore = db.prepare(`
    INSERT INTO scores (device, name, score, ts) VALUES (?, ?, ?, ?)
    ON CONFLICT (device, name) DO UPDATE SET score = excluded.score, ts = excluded.ts
    WHERE excluded.score > scores.score
  `);
  const findScore = db.prepare('SELECT id FROM scores WHERE device = ? AND name = ?');
  const prune = db.prepare(
    `DELETE FROM scores WHERE id NOT IN (SELECT id FROM scores ORDER BY score DESC, ts ASC LIMIT ${KEEP_ROWS})`,
  );
  const insertRun = db.prepare('INSERT INTO runs (id, started) VALUES (?, ?)');
  const takeRun = db.prepare('DELETE FROM runs WHERE id = ? RETURNING started');
  const expireRuns = db.prepare('DELETE FROM runs WHERE started < ?');

  const toEntry = ({ name, score, ts }) => ({ name, score, ts });

  return {
    top(limit = LEADERBOARD_SIZE) {
      return topStmt.all(limit).map(toEntry);
    },

    startRun(now) {
      expireRuns.run(now - RUN_TTL_MS);
      const id = randomUUID();
      insertRun.run(id, now);
      return id;
    },

    /** Consumes a run. @returns start time (ms) or null if unknown/used/expired. */
    takeRun(id, now) {
      const row = takeRun.get(id);
      if (!row || now - row.started > RUN_TTL_MS) return null;
      return row.started;
    },

    /**
     * Records a score, keeping the device's best per name.
     * @returns {{ entries: object[], rank: number }} rank of that device+name entry (0-based) in the top list, or -1
     */
    addScore(device, name, score, now) {
      upsertScore.run(device, name, score, now);
      prune.run();
      const own = findScore.get(device, name);
      const rows = topStmt.all(LEADERBOARD_SIZE);
      return { entries: rows.map(toEntry), rank: own ? rows.findIndex((r) => r.id === own.id) : -1 };
    },

    close() {
      db.close();
    },
  };
}
