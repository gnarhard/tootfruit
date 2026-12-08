import { AudioEngine } from './audio.js';
import { browserStore, STORAGE_KEYS } from './storage.js';
import { resolveRoute, fruitPath, FAIRY_PATH, SCREEN_FAIRY } from './routes.js';
import { DEFAULT_FRUIT_ID, findFruit } from './fruits.js';
import { TootScreen } from './toot-screen.js';
import { createLeaderboard } from './leaderboard.js';

const FAIRY_TITLE = 'Toot Fairy · Toot Fruit';

const store = browserStore();
const audio = new AudioEngine();
const tootRoot = /** @type {HTMLElement} */ (document.getElementById('toot'));
const fairyRoot = /** @type {HTMLElement} */ (document.getElementById('fairy'));
const apiBase = document.querySelector('meta[name="tootfruit-api"]')?.getAttribute('content') ?? '';

const toot = new TootScreen({ root: tootRoot, audio, store, onOpenFairy: openFairy });

/** @type {Promise<import('./game/fairy-screen.js').FairyScreen> | null} */
let fairyPromise = null;
let fairy = null;

/** The game is a separate chunk, fetched only when it's about to be used. */
function loadFairy() {
  fairyPromise ??= import('./game/fairy-screen.js').then(({ FairyScreen }) => {
    fairy = new FairyScreen({
      root: fairyRoot,
      audio,
      leaderboard: createLeaderboard({ apiBase, store }),
      onBack: closeFairy,
    });
    return fairy;
  });
  return fairyPromise;
}

async function showFairy() {
  toot.deactivate();
  document.title = FAIRY_TITLE;
  (await loadFairy()).activate();
}

function showToot() {
  fairy?.deactivate();
  toot.activate();
}

function openFairy() {
  history.pushState({ fairy: true }, '', FAIRY_PATH);
  showFairy();
}

function closeFairy() {
  if (history.state?.fairy) {
    history.back(); // popstate → showToot
  } else {
    history.replaceState(null, '', fruitPath(toot.fruit.id));
    showToot();
  }
}

function applyRoute() {
  const route = resolveRoute(location);
  if (route.fruit && route.fruit !== toot.fruit.id) toot.setFruit(route.fruit);
  if (route.screen === SCREEN_FAIRY) showFairy();
  else showToot();
}

function boot() {
  const route = resolveRoute(location);
  const fruit = route.fruit ?? findFruit(store.get(STORAGE_KEYS.fruit))?.id ?? DEFAULT_FRUIT_ID;
  if (route.fruit) store.set(STORAGE_KEYS.fruit, route.fruit);
  if (fruit !== tootRoot.dataset.fruit) toot.setFruit(fruit);
  applyRoute();
  document.documentElement.removeAttribute('data-pending');

  window.addEventListener('popstate', applyRoute);
  // Warm the game chunk as soon as the player reaches for it.
  tootRoot
    .querySelector('[data-el=fairy-link]')
    ?.addEventListener('pointerdown', () => loadFairy(), { once: true });
}

boot();
