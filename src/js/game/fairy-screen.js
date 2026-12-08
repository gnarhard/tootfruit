import { FRUITS } from '../fruits.js';
import { asset, fruitImage, fruitSound, SOUNDS } from '../asset.js';
import { NAME_MAX_LENGTH, sanitizeName } from '../leaderboard.js';
import { World } from './world.js';
import { Renderer } from './renderer.js';
import { buildAtlas, disposeAtlas } from './atlas.js';
import { createTrail } from './trail.js';
import { createQualityGovernor } from './quality.js';
import { renderBoard, showBoardLoading } from './board-view.js';

const MAX_FRUIT_PX = 80;
const MAX_DT = 0.05; // clamp long frames so nothing tunnels after a hitch
const COUNT_UP_DELAY = 0.3;
const COUNT_UP_SECONDS = 1;
const NAME_FORM_DELAY_MS = 1200;
const EASTER_EGG_HOLD_MS = 3000;
const SNAGGED_SHOWN = 60;

const ICON_BACK =
  '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>';

const ICON_TROPHY =
  '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>';

function template() {
  return `
<canvas class="fairy-canvas" data-el="canvas"></canvas>
<header class="fairy-bar">
  <button class="icon-btn" type="button" data-el="back" aria-label="Back to the fruit">${ICON_BACK}</button>
  <h1>TOOT FAIRY</h1>
  <output class="fairy-score" data-el="score" aria-live="off" hidden>0</output>
  <button class="icon-btn icon-btn-end" type="button" data-el="board-open" aria-label="Leaderboard" aria-haspopup="dialog">${ICON_TROPHY}</button>
</header>
<dialog class="board-dialog" data-el="board-dialog" aria-labelledby="tf-board-title">
  <div class="board">
    <h3 id="tf-board-title">LEADERBOARD</h3>
    <ol data-el="dialog-list"></ol>
    <p class="board-note" data-el="dialog-note" hidden></p>
    <button type="button" class="text-btn" data-el="board-close">CLOSE</button>
  </div>
</dialog>
<div class="fairy-start" data-el="start">
  <div class="scene">
    <img class="scene-ring" src="${asset('img/all_fruits.webp')}" alt="" width="800" height="822" draggable="false">
    <img class="scene-cloud" src="${asset('img/cloud_simple.webp')}" alt="" width="1600" height="1075" draggable="false">
    <button class="scene-fairy" type="button" data-el="fairy" aria-label="Toot the fairy">
      <span class="scene-fairy-bob"><img data-el="fairy-img" src="${asset('img/toot_fairy.webp')}" alt="" width="404" height="638" draggable="false"></span>
    </button>
  </div>
  <div class="fairy-actions">
    <button class="bevel-btn" type="button" data-el="play">PLAY</button>
    <p>Swipe or tap the fruits before<br>they reach the bottom!</p>
  </div>
</div>
<div class="over" data-el="over" hidden>
  <div class="over-inner">
    <h2 class="over-title">GAME OVER</h2>
    <div class="over-score"><span>SCORE</span><strong data-el="final">0</strong></div>
    <p class="over-fruits" data-el="fruits"></p>
    <form class="over-name" data-el="name-form" hidden>
      <label for="tf-name">ENTER YOUR NAME</label>
      <input id="tf-name" data-el="name" maxlength="${NAME_MAX_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done">
      <div class="over-buttons">
        <button type="submit" class="text-btn">SUBMIT</button>
        <button type="button" class="text-btn text-btn-dim" data-el="skip">SKIP</button>
      </div>
    </form>
    <div class="board" data-el="board" hidden>
      <h3>LEADERBOARD</h3>
      <ol data-el="board-list"></ol>
      <p class="board-note" data-el="board-note" hidden></p>
      <button type="button" class="text-btn" data-el="again">PLAY AGAIN</button>
    </div>
  </div>
</div>`;
}

/**
 * Toot Fairy mini-game. Owns its DOM, canvas loop, input and lazy assets.
 * Loaded as a separate chunk only when the player opens the game.
 */
export class FairyScreen {
  /**
   * @param {{
   *   root: HTMLElement,
   *   audio: import('../audio.js').AudioEngine,
   *   leaderboard: { startRun(): void, top(): Promise<any[]>, submit(name: string, score: number): Promise<any> },
   *   onBack: () => void,
   * }} deps
   */
  constructor({ root, audio, leaderboard, onBack }) {
    this._root = root;
    this._audio = audio;
    this._leaderboard = leaderboard;
    this._onBack = onBack;
    root.innerHTML = template();
    /** @type {Record<string, HTMLElement>} */
    this._el = {};
    for (const node of root.querySelectorAll('[data-el]')) this._el[node.dataset.el] = node;

    this._world = new World({ kinds: FRUITS.length, onSlice: (kind) => this._onSlice(kind) });
    this._renderer = new Renderer(this._el.canvas);
    this._trail = createTrail();
    this._quality = createQualityGovernor();
    this._pointers = new Map();
    this._originX = 0;
    this._originY = 0;
    this._atlas = null;
    this._images = null;
    this._raf = 0;
    this._last = 0;
    this._playing = false;
    this._overTime = 0;
    this._shownScore = -1;
    this._active = false;
    this._frame = (t) => this._tick(t);

    this._bindUi();
    this._bindInput();
    this._resizeObserver = new ResizeObserver(() => this._resize());
  }

  activate() {
    this._active = true;
    this._root.hidden = false;
    this._showStart();
    this._resizeObserver.observe(this._root);
    this._loadAssets();
    if (this._audio.isUnlocked) this._audio.play(SOUNDS.fairyIntro);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  deactivate() {
    this._active = false;
    this._closeBoard();
    this._root.hidden = true;
    this._stopLoop();
    this._playing = false;
    this._audio.stopAll();
    this._resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this._onVisibility);
    // Dispose GPU-backed bitmaps; they're rebuilt quickly on return.
    disposeAtlas(this._atlas);
    this._atlas = null;
    this._renderer.setAtlas(null);
    this._renderer.resize(0, 0, 1);
  }

  // ── lifecycle ───────────────────────────────────────────────────────────

  _loadAssets() {
    this._audio.load(SOUNDS.button);
    this._audio.load(SOUNDS.fairy);
    for (const f of FRUITS) this._audio.load(fruitSound(f.id));
    if (!this._images) {
      this._images = FRUITS.map((f) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = fruitImage(f.id);
        return img;
      });
    }
    this._imagesReady = Promise.all(this._images.map((img) => img.decode().catch(() => {})));
  }

  async _ensureAtlas() {
    await this._imagesReady;
    const dpr = this._renderer.dpr;
    const cell = Math.ceil(MAX_FRUIT_PX * dpr);
    if (this._atlas && this._atlas.layout.cell === cell) return;
    disposeAtlas(this._atlas);
    this._atlas = buildAtlas(this._images, FRUITS.map((f) => f.color), cell);
    this._renderer.setAtlas(this._atlas);
  }

  _resize() {
    const w = this._root.clientWidth;
    const h = this._root.clientHeight;
    if (!w || !h) return;
    const rect = this._el.canvas.getBoundingClientRect();
    this._originX = rect.left;
    this._originY = rect.top;
    this._renderer.resize(w, h, this._quality.dpr(globalThis.devicePixelRatio));
    this._world.resize(w, h);
    if (this._playing) this._renderer.draw(this._world, this._trail);
  }

  _onVisibility = () => {
    if (document.hidden) this._stopLoop();
    else if (this._playing || this._world.over) this._startLoop();
  };

  async _startGame() {
    this._audio.stopAll();
    this._audio.play(SOUNDS.button);
    this._resize();
    await this._ensureAtlas();
    if (!this._active) return;
    this._leaderboard.startRun();
    this._world.particleScale = this._quality.particleScale();
    this._world.reset(this._root.clientWidth, this._root.clientHeight);
    this._trail.clear();
    this._pointers.clear();
    this._overTime = 0;
    this._shownScore = -1;
    this._playing = true;
    this._el.start.hidden = true;
    this._el.over.hidden = true;
    this._el.over.classList.remove('is-shown');
    this._el['name-form'].hidden = true;
    this._el.board.hidden = true;
    this._el.score.hidden = false;
    this._el['board-open'].hidden = true;
    this._closeBoard();
    this._updateScore();
    this._startLoop();
  }

  _showStart() {
    this._playing = false;
    this._stopLoop();
    this._el.start.hidden = false;
    this._el.over.hidden = true;
    this._el.score.hidden = true;
    this._el['board-open'].hidden = false;
    this._renderer.ctx.clearRect(0, 0, this._renderer.canvas.width, this._renderer.canvas.height);
  }

  // ── loop ────────────────────────────────────────────────────────────────

  _startLoop() {
    if (this._raf) return;
    this._last = 0;
    this._raf = requestAnimationFrame(this._frame);
  }

  _stopLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _tick(now) {
    this._raf = 0;
    if (this._last === 0) {
      this._last = now;
      this._raf = requestAnimationFrame(this._frame);
      return;
    }
    const frameMs = now - this._last;
    this._last = now;
    const dt = Math.min(MAX_DT, frameMs / 1000);

    const workStart = performance.now();
    const wasOver = this._world.over;
    this._world.update(dt);
    this._trail.expire(workStart);
    this._renderer.draw(this._world, this._trail);
    this._updateScore();

    if (this._quality.sample(performance.now() - workStart)) {
      this._world.particleScale = this._quality.particleScale();
      this._resize();
      this._ensureAtlas();
    }

    if (!wasOver && this._world.over) this._gameOver();
    if (this._world.over) {
      this._overTime += dt;
      this._countUp();
      const effectsDone = this._world.particles.count === 0 && this._world.halves.count === 0;
      if (effectsDone && this._overTime > COUNT_UP_DELAY + COUNT_UP_SECONDS) return; // idle: stop
    }
    this._raf = requestAnimationFrame(this._frame);
  }

  _updateScore() {
    const s = this._world.score;
    if (s !== this._shownScore) {
      this._shownScore = s;
      this._el.score.textContent = String(s);
    }
  }

  // ── slicing ─────────────────────────────────────────────────────────────

  _onSlice(kind) {
    this._audio.play(fruitSound(FRUITS[kind].id));
  }

  _bindInput() {
    const canvas = this._el.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this._playing || this._world.over) return;
      this._audio.unlock();
      canvas.setPointerCapture?.(e.pointerId);
      const x = e.clientX - this._originX;
      const y = e.clientY - this._originY;
      this._pointers.set(e.pointerId, { x, y });
      this._world.tapAt(x, y);
      this._trail.clear();
      this._trail.push(x, y, performance.now());
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = this._pointers.get(e.pointerId);
      if (!last) return;
      // Coalesced events give every sample the hardware produced, so fast
      // flicks on high-rate touchscreens can't skip over a fruit.
      const samples = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
      const now = performance.now();
      if (samples && samples.length) {
        for (const s of samples) this._sliceTo(last, s.clientX - this._originX, s.clientY - this._originY, now);
      } else {
        this._sliceTo(last, e.clientX - this._originX, e.clientY - this._originY, now);
      }
    });
    const end = (e) => this._pointers.delete(e.pointerId);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _sliceTo(last, x, y, now) {
    this._world.slicePath(last.x, last.y, x, y);
    last.x = x;
    last.y = y;
    this._trail.push(x, y, now);
  }

  // ── game over / leaderboard ─────────────────────────────────────────────

  _gameOver() {
    this._playing = false;
    this._pointers.clear();
    const el = this._el;
    el.final.textContent = '0';
    const kinds = this._world.sliced;
    const shown = kinds.slice(0, SNAGGED_SHOWN).map((k) => FRUITS[k].emoji).join('');
    const extra = kinds.length > SNAGGED_SHOWN ? ` +${kinds.length - SNAGGED_SHOWN} more` : '';
    el.fruits.textContent = shown + extra;
    el.fruits.hidden = kinds.length === 0;
    el.over.hidden = false;
    // Next frame so the CSS entrance animations restart.
    requestAnimationFrame(() => el.over.classList.add('is-shown'));
    setTimeout(() => {
      if (!this._world.over || !this._active) return;
      el['name-form'].hidden = false;
      el.name.value = '';
      if (matchMedia('(pointer: fine)').matches) el.name.focus();
    }, NAME_FORM_DELAY_MS);
  }

  _countUp() {
    const t = Math.min(1, Math.max(0, (this._overTime - COUNT_UP_DELAY) / COUNT_UP_SECONDS));
    this._el.final.textContent = String(Math.round(t * this._world.score));
  }

  async _finish(submit) {
    const el = this._el;
    const name = sanitizeName(el.name.value);
    if (submit && !name) return;
    this._audio.play(SOUNDS.button);
    el['name-form'].hidden = true;
    el.fruits.hidden = true;
    el.board.hidden = false;
    showBoardLoading(el['board-list'], el['board-note']);
    let entries;
    let rank = -1;
    let offline = false;
    if (submit) {
      ({ entries, rank, offline = false } = await this._leaderboard.submit(name, this._world.score));
    } else {
      entries = await this._leaderboard.top();
    }
    renderBoard(el['board-list'], el['board-note'], entries, rank, offline);
  }

  /** Leaderboard dialog, opened from the trophy on the start screen. */
  async _openBoard() {
    const el = this._el;
    const dialog = /** @type {HTMLDialogElement} */ (el['board-dialog']);
    if (dialog.open) return;
    this._audio.unlock();
    this._audio.play(SOUNDS.button);
    showBoardLoading(el['dialog-list'], el['dialog-note']);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    const entries = await this._leaderboard.top();
    if (dialog.open) renderBoard(el['dialog-list'], el['dialog-note'], entries);
  }

  _closeBoard() {
    const dialog = /** @type {HTMLDialogElement} */ (this._el['board-dialog']);
    if (!dialog.open) return;
    if (dialog.close) dialog.close();
    else dialog.removeAttribute('open');
  }

  _bindUi() {
    const el = this._el;
    el.back.addEventListener('click', () => {
      this._audio.unlock();
      this._audio.stopAll();
      this._audio.play(SOUNDS.button);
      this._onBack();
    });
    el.play.addEventListener('click', () => {
      this._audio.unlock();
      this._startGame();
    });
    el.again.addEventListener('click', () => this._startGame());
    el['board-open'].addEventListener('click', () => this._openBoard());
    el['board-close'].addEventListener('click', () => this._closeBoard());
    // Tap outside the panel (on the backdrop) closes; Escape closes natively.
    el['board-dialog'].addEventListener('click', (e) => {
      if (e.target === el['board-dialog']) this._closeBoard();
    });
    el.skip.addEventListener('click', () => this._finish(false));
    el['name-form'].addEventListener('submit', (e) => {
      e.preventDefault();
      this._finish(true);
    });
    el.name.addEventListener('input', () => {
      const clean = el.name.value.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, NAME_MAX_LENGTH);
      if (clean !== el.name.value) el.name.value = clean;
    });

    // Fairy: tap to toot; hold 3 s for the hidden exit (kept from the app).
    const fairy = el.fairy;
    let holdTimer = 0;
    const cancelHold = () => {
      clearTimeout(holdTimer);
      holdTimer = 0;
    };
    fairy.addEventListener('pointerdown', () => {
      cancelHold();
      holdTimer = setTimeout(() => {
        holdTimer = 0;
        this._audio.stopAll();
        this._onBack();
      }, EASTER_EGG_HOLD_MS);
    });
    fairy.addEventListener('pointerup', cancelHold);
    fairy.addEventListener('pointercancel', cancelHold);
    fairy.addEventListener('pointerleave', cancelHold);
    fairy.addEventListener('click', () => {
      cancelHold();
      this._audio.unlock();
      this._audio.play(SOUNDS.fairy).then((seconds) => this._wobbleFairy(seconds ?? 0.34));
    });
  }

  _wobbleFairy(seconds) {
    const img = this._el['fairy-img'];
    if (!img.animate) return;
    img.getAnimations().forEach((a) => a.cancel());
    img.animate(
      [
        { transform: 'scale(1)', easing: 'ease-out' },
        { transform: 'scale(1.25)', offset: 0.5, easing: 'ease-in' },
        { transform: 'scale(1)' },
      ],
      { duration: 400 },
    );
    const iterations = 2 * Math.max(1, Math.ceil((seconds * 1000) / 160));
    img.animate([{ transform: 'rotate(0rad)' }, { transform: 'rotate(0.5rad)' }], {
      duration: 80,
      iterations,
      direction: 'alternate',
      composite: 'add',
    });
  }
}
