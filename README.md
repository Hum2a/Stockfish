# Stockfish Chess Studio

**See the next possibility.** A teaching studio that runs [Stockfish 19](https://stockfishchess.org/) on your own device, so a class can pause a position, compare the engine’s ideas, and come back to the game.

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/node.js-22%2B-339933.svg)](https://nodejs.org/)
[![Stockfish 19](https://img.shields.io/badge/engine-Stockfish%2019-315C45.svg)](https://github.com/official-stockfish/Stockfish)
[![Live studio](https://img.shields.io/badge/demo-stockfish.humza.website-23392F.svg)](https://stockfish.humza.website/)

The same board ships three ways:

| Piece | What it is |
| --- | --- |
| [Live studio](https://stockfish.humza.website/) | The analysis board, hosted as static files. |
| [`web-app/`](web-app/) | That board, served locally at <http://127.0.0.1:8080>. |
| [`extension/`](extension/) | **Stockfish Analysis Board** for Chrome, Edge, and Brave: the studio, automatic game recording, and an opt-in commentary overlay. |
| [`deploy/api/`](deploy/api/) | Optional Cloudflare Worker and Neon schema for a cloud copy of recorded games. |
| [`Stockfish/`](Stockfish/) | The official Stockfish source, as a git submodule, for reference. The apps use the prebuilt WebAssembly engine from npm. |

Engine help stays off while you are playing your own game. The rules are in [Fair play](#fair-play) and, in full, in [docs/fair-play.md](docs/fair-play.md).

## Contents

- [Features](#features)
- [Fair play](#fair-play)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Commands](#commands)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Using the studio](#using-the-studio)
- [Extension](#extension)
- [Game recording](#game-recording)
- [Commentary and OBS](#commentary-and-obs)
- [Deployment](#deployment)
- [Documentation](#documentation)
- [Releasing](#releasing)
- [Contributing](#contributing)
- [Licence](#licence)
- [Contact](#contact)

## Features

- **On-device analysis.** Stockfish 19 (lite, single-threaded WebAssembly) runs in a Web Worker. Depth is 8–30. You can ask for 1, 3, or 5 lines.
- **Either side to move.** Switch the side to move and see the best move for White or Black in the same position. **Play best move**, or click a line, to try it.
- **Study tools.** Click or drag pieces, edit a position by hand, paste FEN or PGN, copy the current FEN, and export the full game as PGN even when you are looking at an earlier ply. Shared `?fen=` links open straight into a position and take priority over a saved game.
- **Keyboard.** **← / →** step through the game, **Home / End** jump to the ends, **F** flips the board, **A** toggles engine arrows, **Escape** clears the selection. Board squares and move-history entries also activate with Enter or Space.
- **Light and dark.** Games, orientation, depth, line count, and arrow preference are stored in the browser on that device.
- **Follow a board.** The extension can mirror a Chess.com board, a Chessground board, a `data-fen` board, or an annotated `data-square` / `data-piece` board into the studio. Canvas-only boards, video, and boards inside frames are not read.
- **Commentary overlay.** On a page the fair-play rules allow, a card shows the best move in SAN, a small board with an arrow, the evaluation, and two alternative lines. The same card can feed an OBS browser source.
- **Recording, kept separate from analysis.** Games you play can be saved locally. Moves from a recording are never sent to the engine, the commentary card, or the OBS relay.

## Fair play

Chess.com forbids engine assistance in your own games. This project follows that, and it does not try to evade detection: it does not click the board, play moves, disguise its traffic, or hide itself.

Live engine output is allowed only while you are spectating someone else’s game, watching a broadcast or TV game, standing on the analysis board, or reviewing a finished game. While you are a player in an ongoing live or daily game, the extension shows nothing and does not run the engine.

The same silence is the default when the page is unclear: a missing username, an unreadable player list, or an unexpected URL. Puzzles stay off unless you explicitly override the page type.

A stream delay only postpones an overlay that is already allowed. For your own games it releases a post-game recap after the game has ended, plus the delay. It never releases analysis mid-game, and it is not a way to compute a move early and hold it.

One choice cannot be overridden. When the logged-in account is a player in an ongoing live or daily game, including when the result is still unreadable, the page, position, analysis, recap, and engine overrides are ignored. Following the focused tab, the card, its animation, the relay, and the board orientation still apply, but Stockfish does not start, and the card does not show a move, an evaluation, or an arrow. Forcing spectating, analysis, review, a pasted FEN, or analyse-on-demand does not bypass that. An unclear page that is not your game can be forced on. After your own game has ended, the recap and the other overrides apply again.

The same rule crosses into the website. A game you are playing is never listed as a position and never analysed, including when a page override says otherwise. No FEN, no moves, and no evaluation are sent across the bridge. Puzzles and other blocked pages are not sent either.

Recording is separate from commentary. Your own ongoing game can be recorded, and those moves still never go to the engine, the commentary card, or the OBS relay.

Use board tracking for study and replay only where the source site’s rules allow engine assistance. The full classification, permissions, and withheld-overlay behaviour are in [docs/fair-play.md](docs/fair-play.md). Chess.com’s published guidance is at <https://www.chess.com/cheating>.

## Screenshots

The analysis room, with Stockfish’s best move and three lines beside a Ruy Lopez position:

![Light-mode chess studio showing a Ruy Lopez position, a best-move arrow for Re8, and three Stockfish lines](portfolio-assets/public/images/StockfishStudio/hero.png)

Move history, FEN, and PGN in the dark theme:

![Dark-mode studio with a move selected in the Ruy Lopez history and the FEN and PGN fields visible](portfolio-assets/public/images/StockfishStudio/detail.png)

Choosing a browser tab to follow:

![Follow a board panel with instructions for connecting a browser tab and choosing a studio destination](portfolio-assets/public/images/StockfishStudio/tracking.png)

The extension popup and the transparent commentary card used by OBS:

![Commentary card in the extension popup](extension/docs/popup.png)

![The same card on the transparent OBS overlay, shown on a dark page so it is visible](extension/docs/overlay.png)

A short launch clip is in [`brag-output/brag.mp4`](brag-output/brag.mp4). Open the [live studio](https://stockfish.humza.website/) to try the board without installing anything. The extension is not listed on the Chrome Web Store from this repository; load it unpacked, as below.

## Tech stack

| Area | Used here |
| --- | --- |
| Language and UI | Vanilla JavaScript (ES modules), HTML, and CSS. No frontend framework. |
| Engine | npm `stockfish` **19.0.1**, file `stockfish-19-lite-single`, in a Web Worker, spoken to with UCI. |
| Rules and notation | `chess.js` **1.4.0** (BSD-2-Clause). |
| Extension | Chromium Manifest V3, version **1.5.0**. Service worker, popup, offscreen engine document, and content scripts. |
| Local runtime | Node.js **22 or newer** (`.nvmrc` is `22`). The dev server is `web-app/server.js`. |
| Tests | Node.js built-in test runner. Optional Playwright end-to-end script for the commentary overlay. |
| Website hosting | Cloudflare Workers static assets. The checked-in config serves `https://stockfish.humza.website/`. |
| Optional recorder | Cloudflare Worker (`stockfish-recorder`) and Neon Postgres (`@neondatabase/serverless`). |
| Repository layout | npm workspaces for `web-app` and `extension`. `deploy/` has its own lockfile. |

Analysis, preferences, and recorded games stay on the device unless you opt in to cloud sync. There is no app login, payment, or client analytics integration in this repository.

## Getting started

### Prerequisites

- **Node.js 22 or newer**, including npm. If you use nvm, `nvm use` reads `.nvmrc`.
- **Git**, to clone the repository. A downloaded archive can still run the apps; fetching the upstream engine source needs a Git clone.
- A **Chromium browser** (Chrome, Edge, or Brave) if you want the extension. Firefox can load the manifest as a temporary add-on, and that load is cleared when Firefox restarts.
- Free disk space on the project drive and the npm cache drive. Setup downloads the engine and, if you ask for them, the deployment tools.
- Nothing else for the board itself. API keys are not required. Cloudflare and Neon are only for the optional deploy and recorder steps.

### Install and run

```sh
git clone https://github.com/Hum2a/Stockfish.git
cd Stockfish
npm run setup
npm start
```

Open <http://127.0.0.1:8080> (or <http://localhost:8080>). The server listens on `127.0.0.1` only.

`npm run setup` works on Windows, macOS, and Linux before any dependencies are installed. It installs exact app versions from the lockfile, creates `.env` from `.env.example` when that file is missing, generates `web-app/vendor/`, builds `web-app/dist/` and `extension/dist/`, and runs the app and extension tests. Running it again keeps your existing `.env` and rebuilds generated files. Internet access is required the first time, for dependency downloads.

Optional flags, which can be combined:

```sh
npm run setup -- --with-deploy    # also install deploy/package-lock.json
npm run setup -- --with-source    # git submodule update for upstream Stockfish
npm run setup -- --help
```

If installation fails, fix the reported issue and rerun the same setup command. Setup does not sign in or publish anything.

After pulling updates:

```sh
git pull
npm run setup
```

Then reload the extension on `chrome://extensions` if it is installed unpacked.

## Commands

Run these from the repository root.

| Command | What it does |
| --- | --- |
| `npm run setup` | Installs locked dependencies, creates `.env` if needed, builds both apps, and runs tests |
| `npm start` | Serves the web app at <http://127.0.0.1:8080> |
| `npm test` | Builds the extension, then runs every workspace’s tests |
| `npm run test:e2e` | Builds the extension and runs the Playwright commentary script |
| `npm run build` | Builds the loadable extension into `extension/dist/` |
| `npm run build:extension` | Same as `npm run build` |
| `npm run build:web` | Builds the website into `web-app/dist/` |
| `npm run package` | Builds the extension and writes `extension/release/stockfish-analysis-board-<version>.zip` |
| `npm run vendor` | Copies `chess.js` and the Stockfish WASM build into `web-app/vendor/` |
| `npm run deploy` | Builds the site and deploys it with the Cloudflare `cf` CLI |
| `npm run deploy:check` | Dry-run of that site deploy |
| `npm run api:install` | Installs the recorder Worker’s dependencies |
| `npm run api:check` | Dry-run of the recorder Worker deploy |
| `npm run api:deploy` | Deploys the recorder Worker |
| `npm run api:migrate` | Applies `deploy/api/schema.sql` using `DATABASE_URL` |

`npm test` builds the extension first because the tests import `extension/dist/background.js`.

## Environment variables

No secret belongs in Git. Copy names from the examples and fill them only on your machine.

Root `.env` (created from [`.env.example`](.env.example)). The local server reads it. Existing shell variables win.

| Name | Purpose |
| --- | --- |
| `PORT` | Local server port. Default `8080`. Also the OBS relay port. |
| `DATABASE_URL` | Optional. Direct Neon connection string used by `npm run api:migrate`. |
| `DATABASE_URL_POOLED` | Optional note in the example file. The Worker’s secret named `DATABASE_URL` should be the pooled host (the hostname contains `-pooler`). |
| `RECORDER_TOKEN` | Optional. Long random bearer token shared by the Worker and the extension popup. |

Recorder local development uses `deploy/api/.dev.vars`, copied from [`deploy/api/.dev.vars.example`](deploy/api/.dev.vars.example), with placeholder values only:

```sh
DATABASE_URL=postgresql://user:password@ep-example.us-east-2.aws.neon.tech/neondb?sslmode=require
RECORDER_TOKEN=replace-with-a-long-random-token
```

Generate a real token with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set production Worker secrets with `npx wrangler secret put`, not by committing them. `.env`, `.env.*` (except `.env.example`), `deploy/api/.dev.vars`, and `deploy/.cloudflare/` are gitignored.

## Project structure

```text
.
├── web-app/          Analysis board, local server, OBS overlay, engine wrapper
├── packages/stockfish-studio/  Reusable Stockfish 19 analysis package (@hum2a/stockfish-studio)
├── extension/        Manifest V3 extension (src/), tests, and install guide
├── deploy/           Cloudflare static-asset config for the website
├── deploy/api/       Optional recorder Worker, SQL schema, and its README
├── scripts/          setup, test runner, and store-zip packaging
├── docs/             Architecture, development, deployment, and fair-play guides
├── portfolio-assets/ Logo and studio screenshots
├── brag-output/      Launch clip and its shot plan
└── Stockfish/        Optional submodule: official engine source
```

Generated and not committed: `web-app/vendor/`, `web-app/dist/`, `extension/dist/`, `node_modules/`.

The extension manifest version is **1.5.0**. `npm run package` names the zip from that version. The tree still contains `extension/release/stockfish-analysis-board-1.4.0.zip` from an earlier package; it does not include later recording changes. Build a fresh `extension/dist` (or a new zip) instead of loading that archive.

## Using the studio

From a running local server, or from <https://stockfish.humza.website/>:

- Set up or paste any position. Impossible positions (missing kings, pawns on the back rank, the wrong side in check) are rejected with a reason.
- Share a position with `?fen=` on the URL. URL-encode the FEN.
- **Export PGN** downloads the whole game, including moves ahead of the ply you are viewing.
- Preferences and the current game are saved in `localStorage` on that browser profile.

A page cannot read other tabs by itself. Tracking a Chess.com tab needs the extension, and only after you allow that exact studio origin. The built-in origins are localhost, `127.0.0.1`, and `https://stockfish.humza.website`. Another https studio can be added from the popup. Chess.com itself cannot be added, so a chess page cannot ask for other tabs.

Walkthrough:

1. `npm start`, and leave it running. Open <http://127.0.0.1:8080>.
2. `npm run build`, then `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/dist`.
3. On the analysis board, click **Connect Chess.com tabs**.
4. Open the extension popup and choose **Allow this analysis board** for that address.
5. Pick a window and a Chess.com tab, then **Watch this game**.

Reload the extension after a rebuild, then reload the analysis board. Tracking sessions do not survive a reload or a browser restart.

### Follow a chessboard tab

Open a supported board, click the extension, select the board and a destination (**Extension studio** or **stockfish.humza.website**), and press **Start tracking**. Only the tab you select receives temporary access. Tracking stops reading when the studio closes or you press **Stop tracking**.

The reader polls about every 800 ms and waits for two stable snapshots before updating. Starting from the initial position preserves legal move history, castling, and en passant. When you join midgame without a complete FEN, set the side to move and the known castling rights under **Position setup & recovery**, then **Resync position**. Unknown en passant and earlier move counters are not reconstructed. Unsupported jumps need a resync; a full FEN can recover on its own. Clicking or playing in the studio pauses mirroring while the source history keeps being captured. **Return to source** catches up. PGN export contains the captured game only, not moves played before capture began.

Right-click **Analyse with Stockfish** to send a highlighted FEN or move list from an article into the board.

## Extension

Full local install, including troubleshooting: [extension/INSTALL.md](extension/INSTALL.md). Behaviour, permissions, and the overlay: [extension/README.md](extension/README.md).

```sh
npm install
npm run build
```

Then open `chrome://extensions`, `edge://extensions`, or `brave://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `extension/dist` (the folder that contains `manifest.json`). Pin **Stockfish Analysis Board** if you want the toolbar button handy.

`npm run package` writes a versioned zip with the manifest at the archive root. That file is what you would upload to the Chrome Web Store. This repository does not upload it.

## Game recording

The extension can record games you play on Chess.com or on another chess app you register. Opening the app wakes the extension. A game board starts recording, and each move is saved locally as it is played. No button is required for a Chess.com game.

- The toolbar badge shows `ON` when a registered app is open, `REC` while a game is recording, `✓` after it is saved, and `OFF` after you stop.
- Games live in `chrome.storage.local` with no network. The archive keeps the 60 most recent games and up to 600 moves per game.
- The popup can turn automatic recording off, start or stop the current tab by hand, copy a finished game’s PGN, or export the archive as JSON.
- A registered app is Chess.com, plus any https origin (or `localhost`) you add. Adding one asks the browser for access to that origin.
- If the page only exposes positions, the recorder follows legal moves forward. A jump of more than two half-moves marks the record as desynced instead of inventing moves.

Cloud storage is optional. [deploy/api/README.md](deploy/api/README.md) walks through a Neon database, the Worker, and the popup’s **Cloud sync** section. Without that setup, everything stays on the browser profile. Uploads are idempotent: the game UUID is the primary key and moves use `(game_id, ply)`.

## Commentary and OBS

The overlay classifies the Chess.com tab on its own: broadcast, a game you are spectating, the analysis board, a finished game, a puzzle, a page that is not a game, or your own ongoing game. It keeps reading as moves are played, and it starts over when that tab reloads, changes route, or opens another game.

In the popup, every automatic decision has an **Auto** choice, and **Reset all to auto** restores them. Those choices are saved in `chrome.storage.local` and apply to a commentary session that is already running. They cannot turn the engine on for your own ongoing game. See [Fair play](#fair-play).

The card can sit in the top-right of the Chess.com page (it does not take clicks) or in OBS:

1. From the repository root, run `npm start` and leave it running.
2. In the popup, turn on **Send it to the OBS overlay** and press **Start commentary**. Allow `http://127.0.0.1` if the browser asks. The default relay port is **8080**.
3. In OBS, add a **Browser** source:
   - URL: `http://127.0.0.1:8080/overlay.html`
   - Width **440**, height **640**
   - Transparent background, if that OBS version has the checkbox
4. Leave custom CSS empty. Do not point OBS at a `chrome-extension://` URL.

The extension publishes JSON to `ws://127.0.0.1:8080/commentary`. While commentary is withheld, the relay sends a card with no move and no evaluation, including an explicit clear so a previous move does not stay on stream. `overlay.html?demo=1` shows a sample card for framing, with no engine.

Screenshots of the override controls and the tab picker are in [extension/docs/](extension/docs/).

## Deployment

The public site is <https://stockfish.humza.website/>. The checked-in Cloudflare configuration targets that domain. Deploying from a fork means your own Cloudflare login and a domain or account you control. Setup never logs in or deploys.

```sh
npm run setup -- --with-deploy
npm run deploy:check
npm run deploy
```

The site deploy publishes the static `web-app/dist` build. It does not deploy the recorder. The recorder is a separate Worker; its steps, routes, and schema notes are in [deploy/api/README.md](deploy/api/README.md) and [docs/deployment.md](docs/deployment.md).

## Documentation

| Guide | Read it for |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | How the board, extension, relay, and recorder fit together |
| [docs/development.md](docs/development.md) | Local workflow, tests, and generated files |
| [docs/deployment.md](docs/deployment.md) | Website and recorder deploy, without putting secrets in Git |
| [docs/fair-play.md](docs/fair-play.md) | The usage limits, kept in one place |
| [extension/INSTALL.md](extension/INSTALL.md) | Unpacked install and the usual failures |
| [extension/README.md](extension/README.md) | Extension behaviour and permissions |
| [web-app/README.md](web-app/README.md) | The local board on its own |
| [deploy/api/README.md](deploy/api/README.md) | Neon schema and Worker API |
| [docs/portfolio-entry-brief.md](docs/portfolio-entry-brief.md) | Portfolio case-study notes and asset map |

## Releasing

`@hum2a/stockfish-studio` (in [`packages/stockfish-studio/`](packages/stockfish-studio/)) is published from the **Actions** tab: run **Release**, pick `patch`, `minor`, or `major`, and leave dry run off. That bumps the version, publishes to npm, pushes the commit and tag to `master`, and opens a GitHub Release. `master` must allow the Actions `GITHUB_TOKEN` to push. If the push is rejected after npm already has the version, push that commit and tag yourself and do not publish again.

One-time setup on npmjs.com: package **Settings → Trusted publisher → GitHub Actions**, owner `Hum2a`, repository `Stockfish`, workflow filename `release.yml`, and no environment. Details are in [packages/stockfish-studio/README.md](packages/stockfish-studio/README.md#releasing).

## Contributing

Contributions are welcome under the [GPL-3.0-or-later](LICENSE) licence and the [Contributor Covenant](CODE_OF_CONDUCT.md). Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Changes that weaken the fair-play limits in [docs/fair-play.md](docs/fair-play.md) will not be accepted. Questions that are not bugs belong in [SUPPORT.md](SUPPORT.md). Vulnerability reports belong in [SECURITY.md](SECURITY.md).

## Licence

Copyright (C) 2026 Humza Butt.

Stockfish Chess Studio is free software. You can redistribute it and modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. The full text is in [LICENSE](LICENSE). There is no warranty.

The Stockfish engine, including the npm WebAssembly build, is copyright the Stockfish developers and is licensed under the GNU GPL, version 3 or later. `chess.js` is BSD-2-Clause. This repository does not relicense either of those projects. The upstream engine tree is the `Stockfish` submodule ([official-stockfish/Stockfish](https://github.com/official-stockfish/Stockfish)).

## Contact

**Humza Butt** — GitHub [@Hum2a](https://github.com/Hum2a).

- Issues and feature requests: <https://github.com/Hum2a/Stockfish/issues>
- Live studio: <https://stockfish.humza.website/>
- Security: see [SECURITY.md](SECURITY.md)
