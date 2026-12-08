# Architecture

Stockfish Chess Studio is an npm-workspaces monorepo. The website and the extension share one analysis board. A separate, optional Worker stores recorded games. Nothing in the analysis path calls that Worker.

```text
Browser tab (studio)                Chromium extension
  web-app/index.html                  extension/src/manifest.json
  web-app/app.js                      popup, service worker, content scripts
  web-app/engine.js  ── UCI ──►       offscreen engine-host.js
       │  Web Worker                        │
       ▼                                    ▼
  stockfish-19-lite-single.wasm       same vendored WASM build
       │
       └── chess.js checks positions and notation

Optional, and not on the analysis path:

  site-watch.js  →  recorder.js  →  chrome.storage.local
                                      │
                                      └── opt-in HTTPS  →  deploy/api Worker  →  Neon

Commentary, only when fair-play allows:

  page-read.js  →  fair-play.js  →  engine  →  in-page card
                                      │
                                      └── ws://127.0.0.1:<PORT>/commentary
                                            web-app/relay.js  →  overlay.html (OBS)
```

## Web app

`web-app/` is vanilla JavaScript, HTML, and CSS. There is no framework and no build step beyond copying dependencies and, for deploy, assembling `web-app/dist`.

| File | Role |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The analysis room: board, history, FEN/PGN, theme, and keyboard shortcuts |
| `engine.js` | Starts the Stockfish worker, sends UCI, and parses `info` lines |
| `chess-utils.js` | Position checks and notation helpers on top of `chess.js` |
| `tracked-game.js`, `tracker.js` | Mirrored games and the “return to source” behaviour |
| `server.js` | Static file server bound to `127.0.0.1`. Reads the root `.env`. |
| `relay.js`, `overlay.html`, `overlay.js` | Local WebSocket and the transparent OBS page |
| `commentary-card.js`, `commentary-format.js` | The card model shared with the extension |
| `scripts/vendor.mjs` | Copies `chess.js` and `stockfish-19-lite-single` into `web-app/vendor/` |
| `scripts/build-site.mjs` | Writes the static site consumed by Cloudflare |

The engine package is `stockfish` 19.0.1. The file in use is the lite single-threaded build, so a search cannot starve the board thread, and it has less strength than a full multithreaded Stockfish. The UI talks UCI (`position`, `go depth`, `MultiPV`). Default depth in the studio control is 20, clamped to 8–30. Line count is 1, 3, or 5.

`localStorage` keeps preferences (`stockfish-preferences`) and the open game (`stockfish-session`). Shared `?fen=` links win over the saved game.

The dev server refuses paths outside `web-app/`. It also attaches the commentary relay on the same port.

## Extension

`extension/src/manifest.json` is Manifest V3, version 1.5.0, name **Stockfish Analysis Board**. `extension/build.mjs` copies the shared studio into `extension/dist` as an extension page, along with the popup, service worker, and content scripts.

| Area | Modules |
| --- | --- |
| Popup and targets | `popup.html`, `popup.js`, `popup.css` |
| Service worker | `background.js` |
| Board reading | `board-reader.js`, `page-read.js`, `page-state.js`, `inspect.js` |
| Fair play | `fair-play.js` — the decision used before any engine output is shown or relayed |
| Commentary | `inpage.js`, `commentary-card.js`, `overrides.js`, `engine-host.html` |
| Studio bridge | `bridge.js`, `studio-bridge.js` |
| Recording | `recorder.js`, `recorder-service.js`, `site-watch.js`, `sites.js` |

Host permission at install is Chess.com only. Other sites, including a local studio on a non-default origin, use optional host permissions granted from the popup. `offscreen` keeps the engine document alive. `alarms` restarts that document if it disappears during commentary, about once a minute.

The upstream `Stockfish/` submodule is reference C++ source. The running engine is the npm WebAssembly build. Fetch the submodule with `npm run setup -- --with-source` when you want to read it. It is not required to build or run the apps.

## Recorder API

`deploy/api` is a Cloudflare Worker (`stockfish-recorder`) with `@neondatabase/serverless`. It accepts a bearer token, upserts a game by UUID, and inserts moves on `(game_id, ply)`. The extension sends moves only, plus the metadata needed to identify the game. Evaluations and commentary are not part of the payload. The schema is `deploy/api/schema.sql`. Routes are listed in [deploy/api/README.md](../deploy/api/README.md).

## Website deploy

`deploy/cloudflare.config.ts` names the Worker `stockfish`, enables observability, and attaches the custom domain `stockfish.humza.website`. `deploy/wrangler.config.ts` points static assets at `../web-app/dist`. That deploy path does not include the recorder Worker.
