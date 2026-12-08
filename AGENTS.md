# AGENTS.md

Guidance for AI agents working in this repository.

## Project

Toot Fruit: a static website that pairs 17 fruit characters with curated fart sounds.
Swipe, tap, arrow keys or space to change fruit and toot. `/toot-fairy` is an arcade
mini-game: slice falling fruit with swipes or taps, then submit to a global leaderboard.

Live: https://tootfruit.com (Cloudflare Workers static assets) and
https://tootfruit-leaderboard.fly.dev (leaderboard API on Fly.io, SQLite, scale-to-zero).

Version `3.0.0`. Plain HTML/CSS/JS. Zero runtime dependencies. Dev dependencies: `esbuild`, `cf`.
Node ≥ 22.18 (Node 24 recommended; the server uses built-in `node:sqlite`).

The Flutter app (v2) was removed in v3.0.0; it remains in git history.

## Commands

```bash
npm install
npm run dev          # watch build + local server at http://localhost:8788
npm test             # client tests (test/) + server tests (server/test/)
npm run build        # → dist/ (relative URLs, per-device leaderboard)
npm run build:prod   # → dist/ with SITE_ORIGIN and TOOTFRUIT_API set for production
npm run deploy       # build:prod + `cf deploy ./dist` (site)
npm run deploy:api   # `fly deploy` in server/ (leaderboard)
```

Pushing to `main` deploys to production via `.github/workflows/deploy.yml` (tests → site on
Cloudflare; leaderboard on Fly when `server/` changed). Do not push to `main` or run deploy
scripts unless the user asks.

## Layout

```
src/
  index.html            page template ({{placeholders}} filled by the build)
  css/app.css           all styles; inlined into each page at build
  js/
    main.js             boot, routing between fruit screen and game, history
    routes.js           URL → { screen, fruit } (handles legacy /#/ and /toot/ forms)
    fruits.js           fruit data + palette math
    toot-screen.js      fruit screen: transitions, toot animation, input
    gestures.js         swipe/tap classification
    audio.js            Web Audio engine (prefetch, decode on gesture, voice cap)
    storage.js          localStorage with in-memory fallback
    leaderboard.js      local + remote leaderboards (remote falls back to local)
    asset.js            hashed asset URL lookup (__ASSETS__ injected by build)
    game/               lazy-loaded chunk
      world.js          pure, deterministic simulation (inject rng); GAME_CONFIG
      pools.js          ObjectPool / ParticlePool (struct-of-arrays): no per-frame allocation
      atlas.js          runtime sprite atlas (SVGs rasterized once)
      renderer.js       Canvas 2D: setTransform + drawImage only, culls offscreen
      trail.js          ring-buffer blade trail
      quality.js        frame-work-time governor (drops DPR/particles once if over budget)
      geometry.js       segment-vs-circle hit test
      fairy-screen.js   DOM, input, loop, game-over + leaderboard UI
public/                 copied to dist/; everything under assets/ is content-hashed
scripts/build.mjs       esbuild bundle, hashing, per-fruit pages, _headers, _redirects, manifest
scripts/serve.mjs       local server matching production routing
cloudflare.config.ts    assets-only Worker "tootfruit", custom domains, SPA not-found handling
server/                 leaderboard API (Fly.io)
  src/main.js           entry: env, rate limits, graceful shutdown
  src/app.js            HTTP routes, validation, CORS
  src/store.js          SQLite (WAL) scores + single-use runs
  src/score-bounds.js   max plausible score for elapsed time (mirrors GAME_CONFIG)
  src/rate-limit.js     per-IP token bucket
  fly.toml, Dockerfile
test/                   node:test suites (client + client/server sync)
licenses/               asset licenses
```

## Routing and URLs

- `/` → stored fruit (or peach). `/<fruit>` → pre-rendered `<fruit>.html` with its own colors and OG tags.
- `/toot-fairy` → game.
- `_redirects`: `/toot/:fruit` → `/:fruit`, `/toot` → `/`, `/toot_fairy` → `/toot-fairy`, `/launch` → `/` (301).
- Legacy hash links (`/#/banana`, `/#/toot/banana`) and `?fruit=` are resolved client-side, then the URL is replaced with the canonical path.
- Unknown paths serve `index.html` (SPA not-found handling); fruit lookup is case-insensitive.

## Leaderboard API

```
POST /runs                          → 201 { runId }         at PLAY (also wakes the machine)
GET  /scores                        → 200 { entries: [{ name, score, ts }] }
POST /scores { runId, deviceId, name, score } → 201 { entries, rank } (rank 0-based in top 10, or -1)
GET  /healthz                       → ok
```

- Runs are single-use and expire after 30 min. A score above what the spawn schedule allows in the
  server-measured time since its run started is rejected with 422.
- `server/src/score-bounds.js` must match `GAME_CONFIG` spawn settings, and both `sanitizeName`s must agree.
  `test/server-sync.test.js` enforces this; update both sides together.
- One entry per device + name: a new score replaces it only if higher; `rank` points at the kept entry.
  `deviceId` is a random id the client keeps in localStorage (`tootfruit.device`); it is never returned.
  Missing/invalid ids get a per-run key (no merging). The local board applies the same rule per name.
- CORS origins come from `ALLOWED_ORIGINS` in `server/fly.toml`.
- The client times out after 5 s and falls back to the per-device board; the game never blocks on the network.

## Performance rules (keep these)

- First view: one HTML page with inlined CSS, one small entry script, one fruit SVG. Check the size report the build prints.
- The game is a lazy chunk, loaded on demand (warmed on pointerdown of the game link).
- Hashed assets are `immutable`; HTML is `max-age=0, must-revalidate` and edge-cached by Cloudflare.
- Game loop: no allocation per frame (use the pools), no DOM work per frame, draw only via the atlas,
  cull offscreen entities, clamp dt, pause on `visibilitychange`, DPR capped at 2.
- Audio: prefetch bytes early, decode once on a user gesture, cap simultaneous voices.
- Dispose the atlas when leaving the game.

## UI rules

- Render every fruit inside the same fixed square so fruit sizes stay consistent.
- Fruit changes interpolate page colors and fruit visuals **linearly** (no easing curves).
- Respect `prefers-reduced-motion`.
- Portrait-first layout; must work at small phone sizes.

## Coding standards

- Single-responsibility ES modules; inject dependencies (fetch, storage, audio context, rng, clock) so logic is testable without a browser.
- Keep simulation and data logic pure and separate from DOM code.
- Named constants instead of magic numbers and strings (e.g. `GAME_CONFIG`, `STORAGE_KEYS`).
- Render untrusted text (leaderboard names) with `textContent` only.
- JSDoc types on public functions. No `any`-style escape hatches without a reason.
- No new runtime dependencies without a strong reason.

## Testing requirements

- Every code change gets new or updated tests (`node --test`).
- Bug fixes: add a regression test that fails before the fix.
- Run `npm test` and `npm run build` before calling a task done. For UI changes, also check
  the page in a browser (`npm run dev`), including the game.
