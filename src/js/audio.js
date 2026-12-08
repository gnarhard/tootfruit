/**
 * Low-latency sound playback on the Web Audio API.
 *
 * - Bytes are fetched eagerly (no AudioContext needed, no autoplay warning).
 * - Decoding happens once per sound into an AudioBuffer; playback is then a
 *   zero-copy AudioBufferSourceNode start (no per-play decode cost).
 * - The context is created/resumed inside user gestures (iOS requirement).
 * - Polyphony is capped so a burst of slices can't overload weak devices.
 */
export const DEFAULT_MAX_VOICES = 6;

export class AudioEngine {
  /**
   * @param {{
   *   fetchFn?: typeof fetch,
   *   createContext?: () => AudioContext,
   *   maxVoices?: number,
   * }} [deps]
   */
  constructor({ fetchFn, createContext, maxVoices = DEFAULT_MAX_VOICES } = {}) {
    this._fetch = fetchFn ?? ((url) => fetch(url));
    this._createContext = createContext ?? defaultContextFactory;
    this._maxVoices = maxVoices;
    /** @type {AudioContext | null} */
    this._ctx = null;
    /** @type {Map<string, Promise<ArrayBuffer>>} */
    this._bytes = new Map();
    /** @type {Map<string, Promise<AudioBuffer | null>>} */
    this._buffers = new Map();
    /** @type {Map<string, AudioBuffer>} */
    this._ready = new Map();
    /** @type {{ node: AudioBufferSourceNode, url: string }[]} */
    this._voices = [];
    this._unlocked = false;
  }

  /** Starts downloading without decoding. Safe before any gesture. */
  prefetch(url) {
    if (!this._bytes.has(url)) {
      const p = this._fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${url}`))))
        .catch((err) => {
          this._bytes.delete(url);
          throw err;
        });
      this._bytes.set(url, p);
    }
    return this._bytes.get(url);
  }

  /** Must be called from a user-gesture handler (pointerup, keydown, click). */
  unlock() {
    this._unlocked = true;
    const ctx = this._context();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    return ctx;
  }

  /** True once a user gesture has unlocked audio (resume may still be settling). */
  get isUnlocked() {
    return this._unlocked && this._ctx !== null;
  }

  /** Decodes (once) and resolves the AudioBuffer, or null on failure. */
  load(url) {
    const ctx = this._context();
    if (!ctx) return Promise.resolve(null);
    if (!this._buffers.has(url)) {
      const p = this.prefetch(url)
        // decodeAudioData detaches its input; copy so prefetch cache stays valid.
        .then((bytes) => decode(ctx, bytes.slice(0)))
        .then((buffer) => {
          this._ready.set(url, buffer);
          return buffer;
        })
        .catch(() => {
          this._buffers.delete(url);
          return null;
        });
      this._buffers.set(url, p);
    }
    return this._buffers.get(url);
  }

  /** Seconds, or null if not decoded yet. */
  duration(url) {
    return this._ready.get(url)?.duration ?? null;
  }

  /**
   * Plays immediately when decoded, otherwise as soon as decoding finishes.
   * @returns {Promise<number | null>} duration in seconds
   */
  async play(url) {
    const ready = this._ready.get(url);
    if (ready) {
      this._start(url, ready);
      return ready.duration;
    }
    const buffer = await this.load(url);
    if (!buffer) return null;
    this._start(url, buffer);
    return buffer.duration;
  }

  stopAll() {
    for (const v of this._voices) safeStop(v.node);
    this._voices.length = 0;
  }

  _start(url, buffer) {
    const ctx = this._ctx;
    if (!ctx) return;
    while (this._voices.length >= this._maxVoices) {
      safeStop(this._voices.shift().node);
    }
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    const voice = { node, url };
    node.onended = () => {
      const i = this._voices.indexOf(voice);
      if (i >= 0) this._voices.splice(i, 1);
    };
    this._voices.push(voice);
    node.start();
  }

  _context() {
    if (!this._ctx) {
      try {
        this._ctx = this._createContext();
      } catch {
        this._ctx = null;
      }
    }
    return this._ctx;
  }
}

function defaultContextFactory() {
  // Let iOS play through the ringer/silent switch like a media app.
  const session = globalThis.navigator?.audioSession;
  if (session) {
    try {
      session.type = 'playback';
    } catch {
      /* unsupported value */
    }
  }
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  return new Ctor({ latencyHint: 'interactive' });
}

function decode(ctx, bytes) {
  // Callback form keeps older Safari working.
  return new Promise((resolve, reject) => ctx.decodeAudioData(bytes, resolve, reject));
}

function safeStop(node) {
  try {
    node.stop();
  } catch {
    /* already stopped */
  }
}
