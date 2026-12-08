import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export const LEADERBOARD_SIZE = 10;
const KEEP_ROWS = 500; // prune below this rank; nobody scrolls that far
const RUN_TTL_MS = 30 * 60 * 1000;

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
      name TEXT NOT NULL,
      score INTEGER NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS scores_rank ON scores (score DESC, ts ASC);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      started INTEGER NOT NULL
    );
  `);

  const topStmt = db.prepare('SELECT id, name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?');
  const insertScore = db.prepare('INSERT INTO scores (name, score, ts) VALUES (?, ?, ?)');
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

    /** @returns {{ entries: object[], rank: number }} rank is 0-based in the top list, or -1 */
    addScore(name, score, now) {
      const { lastInsertRowid } = insertScore.run(name, score, now);
      prune.run();
      const rows = topStmt.all(LEADERBOARD_SIZE);
      return { entries: rows.map(toEntry), rank: rows.findIndex((r) => r.id === Number(lastInsertRowid)) };
    },

    close() {
      db.close();
    },
  };
}
