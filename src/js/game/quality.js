/**
 * Watches per-frame *work* time (simulation + draw calls) and steps quality
 * down on slow devices. Work time, not frame interval, so a display capped
 * at 30 Hz (e.g. iOS Low Power Mode) isn't mistaken for a slow CPU:
 *   level 0 → full DPR (≤2), all particles
 *   level 1 → DPR 1, half particles
 * Never steps back up during a session (avoids oscillation).
 */
export const QUALITY_BUDGET_MS = 8; // half a 60 Hz frame
export const QUALITY_WINDOW = 90; // frames (~1.5 s at 60 fps)
export const MAX_DPR = 2;

export function createQualityGovernor({ budgetMs = QUALITY_BUDGET_MS, window = QUALITY_WINDOW } = {}) {
  let level = 0;
  let sum = 0;
  let frames = 0;

  return {
    get level() {
      return level;
    },
    /** @returns {boolean} true when the level just changed */
    sample(workMs) {
      if (level > 0) return false;
      // Ignore one-off stalls (GC, tab switch) — they're not steady load.
      if (workMs > 250) return false;
      sum += workMs;
      frames++;
      if (frames < window) return false;
      const avg = sum / frames;
      sum = 0;
      frames = 0;
      if (avg > budgetMs) {
        level = 1;
        return true;
      }
      return false;
    },
    dpr(deviceDpr) {
      return level === 0 ? Math.min(MAX_DPR, Math.max(1, deviceDpr || 1)) : 1;
    },
    particleScale() {
      return level === 0 ? 1 : 0.5;
    },
  };
}
