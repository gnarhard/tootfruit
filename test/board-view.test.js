import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardRows } from '../src/js/game/board-view.js';

test('boardRows numbers entries and marks only the player', () => {
  const rows = boardRows(
    [
      { name: 'AMY', score: 12, ts: 1 },
      { name: 'BO', score: 7, ts: 2 },
    ],
    1,
  );
  assert.deepEqual(rows, [
    { position: '1.', name: 'AMY', score: '12', isPlayer: false },
    { position: '2.', name: 'BO', score: '7', isPlayer: true },
  ]);
});

test('boardRows without a rank marks nobody (trophy view)', () => {
  assert.ok(boardRows([{ name: 'A', score: 1 }]).every((r) => !r.isPlayer));
  assert.deepEqual(boardRows([]), []);
});
