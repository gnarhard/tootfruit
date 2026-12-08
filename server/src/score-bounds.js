/**
 * Upper bound on how many fruits can exist after `seconds` of play, so the
 * server can reject impossible scores. Continuous-time version of the
 * client's spawn schedule; the client's frame-stepped schedule only ever
 * spawns later, so this is a safe ceiling.
 *
 * Keep in sync with GAME_CONFIG in src/js/game/world.js (a root test checks).
 */
export const SPAWN_SCHEDULE = Object.freeze({
  initialSpawnInterval: 1.5,
  difficultyMultiplier: 0.85,
  difficultyPeriod: 5,
});

/** Latency/clock slack added on top of the theoretical maximum. */
export const SCORE_SLACK = 2;

export function maxSpawns(seconds, s = SPAWN_SCHEDULE) {
  let t = 0;
  let interval = s.initialSpawnInterval;
  let nextDifficulty = s.difficultyPeriod;
  let n = 0;
  while (t + interval <= seconds) {
    t += interval;
    n++;
    while (t >= nextDifficulty) {
      interval *= s.difficultyMultiplier;
      nextDifficulty += s.difficultyPeriod;
    }
  }
  return n;
}

export function isPlausibleScore(score, seconds) {
  return Number.isInteger(score) && score >= 0 && score <= maxSpawns(seconds) + SCORE_SLACK;
}
