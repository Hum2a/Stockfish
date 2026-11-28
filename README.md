# Stockfish teaching tools

Chess analysis tools built on Stockfish 19, for teaching.

| Folder | What it is |
| --- | --- |
| [`web-app/`](web-app/) | Analysis board that runs locally at http://localhost:8080 |
| [`extension/`](extension/) | Chrome / Edge extension with the same board built in, automatic game recording, and opt-in tracking of a selected chessboard tab. |
| [`deploy/api/`](deploy/api/) | Optional Cloudflare Worker and Neon schema that store recorded games in Postgres. |
| [`Stockfish/`](Stockfish/) | The official Stockfish engine source, as a git submodule. For reference; the apps use the prebuilt WebAssembly engine from npm. |

## Setup

Install **Node.js 22 or newer** (including npm) and Git, then run:

```sh
git clone https://github.com/Hum2a/Stockfish.git
cd Stockfish
npm run setup
npm start
```

Open <http://localhost:8080>. `npm run setup` works on Windows, macOS, and Linux, before installing any dependencies. It installs exact app versions from the lockfile, creates `.env` from `.env.example` if missing, generates `web-app/vendor/`, builds `web-app/dist/` and `extension/dist/`, and runs the app and extension tests. Rerunning it preserves your existing `.env` and rebuilds generated files. Internet access is required for dependency downloads.

No API keys are required for the board, extension, or local server. The optional recorder API in `deploy/api` needs your own Neon connection string and a Cloudflare account; see its README. The local server automatically reads the root `.env`; change `PORT` there if needed. Existing shell environment variables take priority. `.env` stays out of Git. Browser game history, Cloudflare credentials, and machine-specific caches are personal state, not shared setup files. Deployment caches under `deploy/.cloudflare/` are recreated by the deployment commands.

Allow free disk space on both the project drive and the npm cache drive for the engine and deployment-tool downloads. If installation fails, fix the reported issue and rerun the same setup command.

The upstream Stockfish Git submodule is reference source; the apps use the npm WebAssembly build. To fetch that source too, use `npm run setup -- --with-source`. Deployment tools are optional: `npm run setup -- --with-deploy` also installs exact versions from `deploy/package-lock.json`. For everything, including upstream source and deployment tools, run `npm run setup -- --with-deploy --with-source`. If you use nvm, `.nvmrc` selects Node 22. To load the extension in Chrome or Edge, see [Install the extension locally](extension/INSTALL.md).

After pulling updates:

```sh
git pull
npm run setup
```

Then reload the extension in `chrome://extensions`. Setup does not sign in or publish anything. To deploy, first run setup with `--with-deploy`; deploying requires your own Cloudflare authentication and adapting `deploy/cloudflare.config.ts` to a domain/account you control. The checked-in configuration targets the original project's domain.

## Commands (run from this folder)

| Command | Does |
| --- | --- |
| `npm run setup` | Installs dependencies, creates local configuration, generates both builds, and runs tests |
| `npm start` | Runs the web app at http://localhost:8080 |
| `npm run build` | Builds the loadable browser extension into `extension/dist/` |
| `npm run build:extension` | Same as `npm run build` |
| `npm run build:web` | Builds the website into `web-app/dist/` |
| `npm test` | Builds the extension, then runs every workspace's tests |
| `npm run api:install` | Installs the optional recorder Worker's dependencies in `deploy/api/` |
| `npm run api:check` | Dry-runs the recorder Worker deployment |
| `npm run api:deploy` | Deploys the recorder Worker to Cloudflare |
| `npm run api:migrate` | Applies `deploy/api/schema.sql` to `DATABASE_URL` |

## Game recording

The extension can record games you play on Chess.com or another registered
chess app. Opening the app wakes the extension. A game board starts recording,
and each move is saved locally as it is played. Positions are never sent to the
engine, the commentary card, or the OBS relay.
Open the extension popup to see the live status, add a site, copy a PGN, or
export the archive.

Cloud storage is optional. [`deploy/api/README.md`](deploy/api/README.md) walks
through creating a Neon database and deploying the Worker, then connecting it
from the popup's **Cloud sync** section. Without that setup, everything stays in
`chrome.storage.local` on the browser profile.

## Install the extension locally

Full walkthrough: [extension/INSTALL.md](extension/INSTALL.md)

```sh
npm install
npm run build
```

Then open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and select the `extension/dist` folder.

## Chess studio

The website and extension share a responsive analysis workspace with light and dark themes, animated piece moves, and reduced-motion support. Games, board orientation, engine depth, line count, and arrow preferences are saved locally on your device. Shared FEN or PGN links take priority over a saved game.

Click **Play best move** or an engine line to explore a recommendation. **Export PGN** downloads the full game, including moves ahead of the position currently being viewed. Use **← / →** to navigate, **Home / End** to jump to the first or last position, **F** to flip, **A** to toggle arrows, and **Escape** to clear selection. Board squares and move history also support keyboard activation with Enter or Space.

After rebuilding, reload an already installed unpacked extension in `chrome://extensions` to pick up changes.

## Connect the web app to a Chess.com tab

A page cannot read other tabs by itself. The extension does, and only after you allow that exact site.

1. From this folder, run `npm install`, then `npm start`. Leave that running and open <http://127.0.0.1:8080> (or <http://localhost:8080>).
2. Build and load the extension: `npm run build`, then `chrome://extensions` → **Developer mode** → **Load unpacked** → the `extension/dist` folder. A clean install from the store zip is the same folder layout: unzip `extension/release/stockfish-analysis-board-1.4.0.zip` and load that folder. It is not uploaded anywhere by these commands.
3. On the analysis board, click **Connect Chess.com tabs**.
4. Open the extension popup and choose **Allow this analysis board** for that address. Localhost, 127.0.0.1, and `https://stockfish.humza.website` are the built-in sites. Another https studio can be added from the popup; Chess.com itself cannot.
5. Back on the analysis board, pick a window and a Chess.com tab, then **Watch this game**. The board follows that tab's position. The extension's evaluation is shown when the fair-play rules allow the engine to run.

Reload the extension after a rebuild, then reload the analysis board. A game you are playing is never listed as a position and never analysed, including when a page override says otherwise.

## Commentary overlay

The extension can show a commentary card — the best move in SAN, a small board with an arrow, the evaluation, and two alternative lines — on a Chess.com tab or window you choose. It classifies that page on its own. Setup and the fair-play rules are in [extension/README.md](extension/README.md#commentary-overlay). `npm run package` writes a versioned zip for the Chrome Web Store.

Live engine output is allowed only while you are spectating, watching a broadcast, using the analysis board, or reviewing a finished game. While you are a player in an ongoing live or daily game, the extension shows nothing and does not run the engine. It does not try to hide from Chess.com.

## Follow a chessboard tab

Open Chess.com (or a supported DOM chessboard), click the Stockfish extension, select a board and destination, and press **Start tracking**. The extension studio works offline; the website destination uses the extension's bridge. A standalone website cannot read other tabs without the extension. Only the tab selected through the toolbar receives temporary access; tracking stops reading when the studio closes or you press **Stop tracking**.

The reader supports Chess.com's square classes, Chessground piece geometry, `data-fen` boards, and annotated `data-square` / `data-piece` boards. It polls the selected board about every 800 ms and waits for two stable snapshots before updating. Embedded frames, canvas-only boards, videos, and unrecognized markup need additional adapters. Compatibility depends on each site's current markup.

Starting from the initial position preserves legal move history, castling, and en passant. When joining midgame without a complete FEN, select the side to move and available castling rights under **Position setup & recovery**, then **Resync position**. Unknown en passant and earlier move counters are not reconstructed. Unsupported jumps require resync; full FEN sources can recover automatically. Clicking or playing in the studio pauses mirroring while source history continues to be captured. Use **Return to source** to catch up. PGN export contains the captured game only, not moves played before capture began.

## License

GPL-3.0-or-later, matching Stockfish.
