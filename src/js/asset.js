/* global __ASSETS__ */

/**
 * Maps a logical asset path (e.g. 'fruit/peach.svg') to its deployed,
 * content-hashed URL. The build injects __ASSETS__; unbuilt sources
 * (tests) fall back to the plain path.
 */
const MANIFEST = typeof __ASSETS__ === 'undefined' ? {} : __ASSETS__;

/** @param {string} path */
export function asset(path) {
  return MANIFEST[path] ?? `/assets/${path}`;
}

export const fruitImage = (id) => asset(`fruit/${id}.svg`);
export const fruitSound = (id) => asset(`audio/${id}.mp3`);

export const SOUNDS = Object.freeze({
  fairyIntro: asset('audio/toot_fairy_intro.mp3'),
  fairy: asset('audio/toot_fairy.mp3'),
  button: asset('audio/fart_button.mp3'),
});
