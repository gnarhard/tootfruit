export const STORAGE_KEYS = Object.freeze({
  fruit: 'tootfruit.fruit',
  leaderboard: 'tootfruit.leaderboard',
  device: 'tootfruit.device',
});

/**
 * Exception-safe key/value store. Private browsing and disabled storage
 * degrade to an in-memory map instead of throwing.
 *
 * @param {Storage | null} backend
 */
export function createStore(backend) {
  const memory = new Map();
  return {
    get(key) {
      let value = null;
      try {
        value = backend ? backend.getItem(key) : null;
      } catch {
        value = null;
      }
      return value ?? memory.get(key) ?? null;
    },
    set(key, value) {
      memory.set(key, value);
      try {
        backend?.setItem(key, value);
      } catch {
        /* quota or disabled: memory copy still serves this session */
      }
    },
    getJson(key, fallback) {
      const raw = this.get(key);
      if (raw == null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    setJson(key, value) {
      this.set(key, JSON.stringify(value));
    },
  };
}

export function browserStore() {
  let backend = null;
  try {
    backend = globalThis.localStorage ?? null;
  } catch {
    backend = null;
  }
  return createStore(backend);
}
