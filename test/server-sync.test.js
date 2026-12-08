import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_CONFIG } from '../src/js/game/world.js';
import {
  NAME_MAX_LENGTH as CLIENT_NAME_MAX,
  DEVICE_ID_PATTERN as CLIENT_DEVICE_ID,
  sanitizeName as clientSanitize,
} from '../src/js/leaderboard.js';
import { SPAWN_SCHEDULE } from '../server/src/score-bounds.js';
import {
  NAME_MAX_LENGTH as SERVER_NAME_MAX,
  DEVICE_ID_PATTERN as SERVER_DEVICE_ID,
  sanitizeName as serverSanitize,
} from '../server/src/app.js';

test('server score bound uses the same spawn schedule as the game', () => {
  for (const key of Object.keys(SPAWN_SCHEDULE)) assert.equal(SPAWN_SCHEDULE[key], GAME_CONFIG[key], key);
});

test('client and server sanitize names identically', () => {
  assert.equal(CLIENT_NAME_MAX, SERVER_NAME_MAX);
  for (const raw of ['amy', ' b0b!! ', 'ÆØÅ x', 'abcdefghijk', '']) {
    assert.equal(clientSanitize(raw), serverSanitize(raw), raw);
  }
});

test('client device ids match what the server accepts', () => {
  assert.equal(CLIENT_DEVICE_ID.source, SERVER_DEVICE_ID.source);
});
