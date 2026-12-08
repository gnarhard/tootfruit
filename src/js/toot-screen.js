import { FRUITS, fruitIndex, fruitPalette, stepFruit, DEFAULT_FRUIT_ID } from './fruits.js';
import { fruitImage, fruitSound } from './asset.js';
import { fruitPath } from './routes.js';
import { STORAGE_KEYS } from './storage.js';
import { createGestureTracker, GESTURE_NEXT, GESTURE_PREV, GESTURE_TAP } from './gestures.js';

export const PAGE_TRANSITION_MS = 320;
const FADE_IN_TURNS = 0.35;
const FADE_IN_MIN_SCALE = 0.82;
const REST_SCALE = 0.7;
const SCALE_UP_MS = 200;
const WOBBLE_HALF_MS = 80;
const WOBBLE_RAD = 0.5;
const DEFAULT_TOOT_SECONDS = 0.45;
const LINEAR = 'linear';

/**
 * The main fruit page: swipe/arrow to change fruit, tap/space to toot.
 * All motion is compositor-only (transform/opacity) via WAAPI.
 */
export class TootScreen {
  /**
   * @param {{
   *   root: HTMLElement,
   *   audio: import('./audio.js').AudioEngine,
   *   store: ReturnType<import('./storage.js').createStore>,
   *   onOpenFairy: () => void,
   * }} deps
   */
  constructor({ root, audio, store, onOpenFairy }) {
    this._root = root;
    this._audio = audio;
    this._store = store;
    this._onOpenFairy = onOpenFairy;
    this._title = root.querySelector('[data-el=title]');
    this._fruitButton = root.querySelector('[data-el=fruit]');
    this._scaleEl = root.querySelector('[data-el=scale]');
    this._wobbleEl = root.querySelector('[data-el=wobble]');
    this._layers = [...root.querySelectorAll('[data-el=layer]')];
    this._themeMeta = document.querySelector('meta[name=theme-color]');
    this._front = 0;
    this._index = Math.max(0, fruitIndex(root.dataset.fruit));
    this._active = false;
    this._gesture = createGestureTracker();
    this._gestureOnFruit = false;
    this._bind();
  }

  get fruit() {
    return FRUITS[this._index];
  }

  /** Jump to a fruit with no transition (initial load). */
  setFruit(id) {
    const i = fruitIndex(id);
    this._index = i < 0 ? fruitIndex(DEFAULT_FRUIT_ID) : i;
    const front = this._layers[this._front];
    const back = this._layers[1 - this._front];
    front.src = fruitImage(this.fruit.id);
    front.style.opacity = '1';
    back.style.opacity = '0';
    this._applyFruit();
  }

  activate() {
    this._active = true;
    this._root.hidden = false;
    this._syncUrl();
    this._prefetchAround();
  }

  deactivate() {
    this._active = false;
    this._root.hidden = true;
  }

  next() {
    this._go(1);
  }

  prev() {
    this._go(-1);
  }

  toot() {
    this._audio.unlock();
    const url = fruitSound(this.fruit.id);
    const known = this._audio.duration(url);
    this._audio.play(url);
    this._animateToot(known ?? DEFAULT_TOOT_SECONDS);
  }

  _go(delta) {
    const fromLayer = this._layers[this._front];
    this._front = 1 - this._front;
    const toLayer = this._layers[this._front];
    this._index = stepFruit(this._index, delta);
    this._resetTootAnimation();

    toLayer.src = fruitImage(this.fruit.id);
    if (fromLayer.animate) {
      fromLayer.getAnimations?.().forEach((a) => a.cancel());
      toLayer.getAnimations?.().forEach((a) => a.cancel());
      const timing = { duration: PAGE_TRANSITION_MS, easing: LINEAR, fill: 'both' };
      fromLayer.animate([{ opacity: 1 }, { opacity: 0 }], timing);
      toLayer.animate(
        [
          { opacity: 0, transform: `rotate(${FADE_IN_TURNS}turn) scale(${FADE_IN_MIN_SCALE})` },
          { opacity: 1, transform: 'none' },
        ],
        timing,
      );
    } else {
      fromLayer.style.opacity = '0';
      toLayer.style.opacity = '1';
    }

    this._applyFruit();
    this._store.set(STORAGE_KEYS.fruit, this.fruit.id);
    this._syncUrl();
    this._prefetchAround();
  }

  _applyFruit() {
    const fruit = this.fruit;
    const p = fruitPalette(fruit);
    const s = this._root.style;
    s.setProperty('--bg', p.bg);
    s.setProperty('--bg-edge', p.bgEdge);
    s.setProperty('--text', p.text);
    s.setProperty('--contrast', p.contrast);
    this._root.dataset.fruit = fruit.id;
    this._title.textContent = fruit.title;
    this._fruitButton.setAttribute('aria-label', `Play ${fruit.title} toot`);
    this._themeMeta?.setAttribute('content', p.bg);
  }

  _syncUrl() {
    if (!this._active) return;
    const path = fruitPath(this.fruit.id);
    if (location.pathname !== path || location.hash || location.search) {
      history.replaceState(history.state, '', path);
    }
    document.title = `${this.fruit.title} · Toot Fruit`;
  }

  _prefetchAround() {
    for (const d of [0, 1, -1]) {
      const id = FRUITS[stepFruit(this._index, d)].id;
      this._audio.prefetch(fruitSound(id)).catch(() => {});
      if (d !== 0) preloadImage(fruitImage(id));
    }
  }

  _animateToot(seconds) {
    if (!this._scaleEl.animate) return;
    this._resetTootAnimation();
    this._scaleEl.animate(
      [
        { transform: `scale(${REST_SCALE})`, easing: 'ease-out' },
        { transform: 'scale(1)', offset: 0.5, easing: 'ease-in' },
        { transform: `scale(${REST_SCALE})` },
      ],
      { duration: SCALE_UP_MS * 2 },
    );
    // Even iteration count so the wobble always settles back at 0.
    const iterations = 2 * Math.max(1, Math.ceil((seconds * 1000) / (WOBBLE_HALF_MS * 2)));
    this._wobbleEl.animate(
      [{ transform: 'rotate(0rad)' }, { transform: `rotate(${WOBBLE_RAD}rad)` }],
      { duration: WOBBLE_HALF_MS, iterations, direction: 'alternate', easing: LINEAR },
    );
  }

  _resetTootAnimation() {
    this._scaleEl.getAnimations?.().forEach((a) => a.cancel());
    this._wobbleEl.getAnimations?.().forEach((a) => a.cancel());
  }

  _bind() {
    const root = this._root;

    root.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button > 0 || e.target.closest('a, [data-el=nav]')) return;
      this._gestureOnFruit = this._fruitButton.contains(e.target);
      this._gesture.start(e.clientX, e.clientY, e.timeStamp);
    });
    root.addEventListener('pointermove', (e) => {
      if (e.isPrimary) this._gesture.move(e.clientX, e.clientY, e.timeStamp);
    });
    root.addEventListener('pointercancel', () => this._gesture.cancel());
    root.addEventListener('pointerup', (e) => {
      if (!e.isPrimary) return;
      const verdict = this._gesture.end(e.clientX, e.clientY, e.timeStamp);
      if (verdict === GESTURE_NEXT) this.next();
      else if (verdict === GESTURE_PREV) this.prev();
      else if (verdict === GESTURE_TAP && this._gestureOnFruit) this.toot();
    });

    // Keyboard activation of the focused fruit button (Enter); pointer
    // clicks are already handled by the gesture tracker (detail > 0).
    this._fruitButton.addEventListener('click', (e) => {
      if (e.detail === 0) this.toot();
    });
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    root.querySelector('[data-el=prev]').addEventListener('click', () => this.prev());
    root.querySelector('[data-el=next]').addEventListener('click', () => this.next());
    root.querySelector('[data-el=fairy-link]').addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      this._audio.unlock();
      this._onOpenFairy();
    });

    window.addEventListener('keydown', (e) => {
      if (!this._active || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        this.toot();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.key === 'ArrowRight') this.next();
        else this.prev();
      }
    });
  }
}

const preloaded = new Set();
function preloadImage(url) {
  if (preloaded.has(url)) return;
  preloaded.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}
