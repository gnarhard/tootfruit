export const BOARD_EMPTY_TEXT = 'No scores yet!';
export const BOARD_LOADING_TEXT = '…';
export const BOARD_OFFLINE_TEXT = 'Offline: saved on this device';

/**
 * Display rows for a leaderboard list.
 * @param {{ name: string, score: number }[]} entries
 * @param {number} rank index of the player's entry, or -1
 * @returns {{ position: string, name: string, score: string, isPlayer: boolean }[]}
 */
export function boardRows(entries, rank = -1) {
  return entries.map((entry, i) => ({
    position: `${i + 1}.`,
    name: entry.name,
    score: String(entry.score),
    isPlayer: i === rank,
  }));
}

function messageItem(text) {
  const li = document.createElement('li');
  li.className = 'board-empty';
  li.textContent = text;
  return li;
}

/** Shows a placeholder row while scores load. */
export function showBoardLoading(list, note) {
  list.replaceChildren(messageItem(BOARD_LOADING_TEXT));
  note.hidden = true;
}

/**
 * Renders entries into a list. Names are user input: textContent only.
 * @param {HTMLOListElement} list
 * @param {HTMLElement} note
 */
export function renderBoard(list, note, entries, rank = -1, offline = false) {
  const rows = boardRows(entries, rank);
  if (rows.length === 0) {
    list.replaceChildren(messageItem(BOARD_EMPTY_TEXT));
  } else {
    list.replaceChildren(
      ...rows.map((row) => {
        const li = document.createElement('li');
        if (row.isPlayer) li.className = 'is-player';
        for (const text of [row.position, row.name, row.score]) {
          const span = document.createElement('span');
          span.textContent = text;
          li.append(span);
        }
        return li;
      }),
    );
  }
  note.hidden = !offline;
  note.textContent = offline ? BOARD_OFFLINE_TEXT : '';
}
