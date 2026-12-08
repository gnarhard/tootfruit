# Toot Fruit

https://tootfruit.com — fruit, toots, and a fruit-slicing mini-game.

Plain HTML/CSS/JS. No framework, no runtime dependencies.

```bash
npm install
npm run dev      # rebuild on change + local server that routes like production (http://localhost:8788)
npm test         # node --test: client (routing, gestures, palette, leaderboard, game) + server
npm run build    # → dist/
```

## Deploy

Push to `main`. `.github/workflows/deploy.yml` runs the tests, then deploys the site to
Cloudflare and, when `server/` changed, the leaderboard to Fly. Pull requests run tests only.
Repo secrets: `CLOUDFLARE_API_TOKEN` (Workers scripts on the account, plus Workers routes and DNS on
tootfruit.com) and `FLY_API_TOKEN` (deploy token for `tootfruit-leaderboard`).

Manual deploys, if ever needed:

Site: Cloudflare Workers static assets (`cloudflare.config.ts`, worker `tootfruit`, domains
`tootfruit.com` + `www.tootfruit.com`). Requires `cf auth login`.

```bash
npm run deploy       # build with production SITE_ORIGIN / TOOTFRUIT_API, then cf deploy ./dist
```

| Build env | Meaning |
| --- | --- |
| `SITE_ORIGIN` | absolute origin for og:image / canonical (e.g. `https://tootfruit.com`) |
| `TOOTFRUIT_API` | leaderboard base URL; empty = per-device board only |

Leaderboard: `server/` on Fly.io (app `tootfruit-leaderboard`, volume `leaderboard_data`).

```bash
npm run deploy:api   # cd server && fly deploy
```

First-time setup (already done for production):

```bash
cd server
fly apps create tootfruit-leaderboard
fly volumes create leaderboard_data --region dfw --size 1
fly deploy --ha=false
```

The machine stops when idle (`auto_stop_machines = "stop"`, `min_machines_running = 0`) and
starts on the next request. The client starts a run when PLAY is pressed, which wakes it well
before game over. Fly takes daily volume snapshots (5-day retention).

## Layout

- `src/js/main.js`: boot and router. `toot-screen.js`: fruit page. `audio.js`: Web Audio engine.
- `src/js/game/`: lazy chunk. `world.js` is pure simulation (pooled, zero-alloc per frame),
  `renderer.js` is Canvas 2D from one runtime sprite atlas, `fairy-screen.js` is DOM, input and loop.
- `public/assets/`: content-hashed at build and served `immutable`.
- Build emits one pre-rendered page per fruit (`/banana` → `banana.html`), plus `_headers`
  and `_redirects` (legacy `/toot/:fruit`, `/toot_fairy`). Legacy `/#/…` links are handled client-side.

## Leaderboard API

```
POST /runs                          → { runId }          (at game start)
GET  /scores                        → { entries: [{ name, score, ts }] }
POST /scores { runId, deviceId, name, score } → { entries, rank }
```

Runs are single-use; scores are bounded by the time since their run started. Each device keeps
one entry per name: only a higher score replaces it. The client falls
back to the per-device board on errors or after 5 s. Local server: `npm --prefix server run dev`.
