# Stockfish Analysis Board: browser extension

A Chrome / Edge extension with Stockfish 19 built in, for studying and teaching.

- **Toolbar button**: opens a board picker for the current tab. Start tracking in the extension studio or on stockfish.humza.website, or open a standalone studio without tracking.
- **Right-click → "Analyse with Stockfish"**: highlight a FEN or a list of moves on a page (an article, a blog, an ebook) and open it on the board.

## Follow a board

1. Open a Chess.com board (analysis, replay, or another board page).
2. Click the extension toolbar button. Select the board if the page has several.
3. Choose **Extension studio** or **stockfish.humza.website**, then **Start tracking**.
4. Keep the source tab open. New stable positions update the studio automatically.
5. For midgame positions without full FEN data, use **Position setup & recovery** to set the side to move and known castling rights, then **Resync position**.
6. Explore variations locally to pause mirroring; **Return to source** catches up. **Stop tracking** ends the session.

The source reader also supports Chessground-style boards, `data-fen` boards, and annotated `data-square` / `data-piece` markup. It does not recognize video, canvas-only boards, or boards inside frames. Site markup changes may require an adapter update. Without full FEN data, midgame en passant and earlier move counters are unknown. Start capture from the starting position for complete move history and rights. Two missed half-moves can be recovered; larger unknown jumps require resync.

## Live game recording

The extension can record the games you play on a registered chess app. Open the
app and play normally: when a board appears, the extension starts recording and
saves each move as it happens. No button is needed for a game on Chess.com.

- **Registered apps** are Chess.com plus any https origin (or `localhost`) you
  add in the popup. Adding one asks Chrome for access to that origin and
  registers a small watcher content script there.
- **The badge** shows `ON` as soon as a registered chess app is open, `REC`
  while a game is recording, `✓` after it is saved, and `OFF` after you stop.
- **Local first.** Games live in `chrome.storage.local` even with no network.
  The archive keeps the 60 most recent games and up to 600 moves per game.
- **Separate from analysis.** Recording is not commentary. Moves are never sent
  to the engine, the analysis bridge, or the OBS relay, and the fair-play rules
  below are unchanged: your own ongoing game is recorded but never analysed.
- **In the popup** you can turn automatic recording off, start or stop the
  current tab by hand, copy a finished game's PGN, or export every game as
  JSON.

Recording is offline-first, so it works before any database exists. A game is
read from the board and from the page's move list when one is available. If the
page only exposes positions, the recorder follows legal moves forward; a jump
of more than two half-moves marks the record as desynced instead of inventing
moves.

### Optional cloud sync (Neon)

The repository includes a standalone Cloudflare Worker in
[`deploy/api`](../deploy/api/README.md) that writes to Neon Postgres. Setup:

1. Create a Neon project and copy its connection string.
2. In `deploy/api`, run `npm install`, set `DATABASE_URL`, and run
   `npm run migrate` to create the tables.
3. Create a long random token, then deploy the Worker with `wrangler` and set
   `DATABASE_URL` and `RECORDER_TOKEN` as secrets.
4. In the extension popup's **Cloud sync** section, paste the Worker URL and the
   token, then click **Save cloud settings** and allow the endpoint host.

Uploads are idempotent: the game UUID is the primary key and moves use
`(game_id, ply)`, so retries and repeated syncs do not duplicate anything. The
token is stored in `chrome.storage.local` and sent only to the endpoint you
saved. Leave the fields empty to keep everything local.

## Commentary overlay

Commentary is a card that reads “The best move is Nf3”, with a mini board and arrow, the moving piece, an eval bar (`+1.3` or `mate in 3`), and the next two lines. It animates in when the move changes. In the toolbar popup, choose the Chess.com tab — or follow whichever tab is focused in a window. The extension then decides for itself whether that page is a broadcast, a game you are spectating, the analysis board, a finished game, a puzzle, a page that is not a game, or your own ongoing game. It keeps reading as moves are played, and it starts over when that tab reloads, changes route, or opens another game.

### Overrides

The popup’s **Overrides** section has an **Auto** choice for each automatic decision, and **Reset all to auto** puts every control back. The choices are saved in `chrome.storage.local` and apply to a commentary session that is already running.

Auto means: follow the tab you picked, detect the page, use the board’s orientation and side to move, read the position from the page, analyse when that position changes, search to depth 12 with 3 lines, show White’s eval in pawns, show the card with its animation, use no stream delay, recap your own finished game, and send the relay. You can instead pin the window’s focused tab, force spectating, broadcast, analysis, review, or off, flip the board, set the side to move, paste a FEN or PGN, freeze the position, pause, freeze, or demand analysis, set depth or movetime, MultiPV, threads, and hash, switch the eval to the side to move or to centipawns, hide the card or its animation, set a stream delay, turn the recap on or off, and turn the relay on or off.

![Override controls, each set to Auto](docs/popup-overrides.png)

![Choose the Chess.com tab to watch](docs/popup-targets.png)

![Commentary card in the extension popup](docs/popup.png)

![The same card on the transparent OBS overlay, shown here on a dark page so it is visible](docs/overlay.png)

Two places can show it:

- **On the Chess.com page**, in the top-right corner. It does not take clicks, so it does not press the board.
- **In OBS**, as a browser source. The page background is transparent.

### Fair play

The same limits are collected in [docs/fair-play.md](../docs/fair-play.md).

Chess.com forbids engine assistance in your own games. This extension follows that, and it does not try to evade Chess.com’s detection: it does not click the board, play moves, disguise its traffic, or hide itself.

Live best-move analysis runs only when you are spectating someone else’s game, watching a broadcast or TV game, standing on the analysis board, or reviewing a finished game. When the logged-in account is a player in an ongoing live or daily game, the card shows no move, eval, or arrow, and Stockfish is not started. The same silence is the default when the page is unclear — a missing username, an unreadable player list, or an unexpected URL.

A stream delay only postpones an overlay that is already allowed. For your own games it releases a post-game recap after the game has ended, plus the delay. It never releases analysis mid-game, and it is not a way to compute a move early and hold it. Puzzles stay off unless you explicitly override the page type.

One choice cannot be overridden. When the logged-in account is a player in an ongoing live or daily game, including when the result is still unreadable, the page, position, analysis, recap, and engine overrides are ignored. Following the focused tab, the card, its animation, the relay, and the board orientation still apply, but Stockfish does not start, and the card does not show a move, eval, or arrow. The popup says the page override is ignored. Forcing spectating, analysis, review, a pasted FEN, or analyse-on-demand does not bypass that. An unclear page that is not your game can be forced on. After your own game has ended, the recap and the other overrides apply again.

After your own game ends, the recap lists the sharpest mistakes (“The best move was Nf3”) once the delay has passed. Opening the same game on the analysis board is also allowed, because that page is not an ongoing game.

Chess.com is readable after the popup closes because the extension requests `https://www.chess.com/*`. The `tabs` permission is what lets the popup list windows and tab titles so you can pick a target. Other sites still need the optional permission used by board tracking. `alarms` wakes the service worker about once a minute while commentary is running, and only restarts the offscreen engine when that document is gone.

A public finished game (`/games/view/…`, `/game/live/…`, or `/game/daily/…` after the result is on the page) is a finished review: the players, the score, and the moves are read, and the engine may run. An in-progress game on a public events page is a broadcast. A logged-out visit to `/game/live/…` is often redirected by Chess.com to the play lobby; that lobby is not treated as spectating.

### Analysis board in another tab

The local board (`http://localhost` or `http://127.0.0.1`, any port) and `https://stockfish.humza.website` can ask the extension to list Chess.com tabs. The page click only requests access. The popup’s **Allow this analysis board** is the consent, stored for that exact origin. **Allow this origin** adds another https studio. Chess.com cannot be added, so a chess page cannot ask for other tabs. Until you allow the site, it receives no tab list and no position.

The same fair-play rule crosses the bridge. Your own ongoing live or daily game is not sent: no FEN, no moves, no evaluation, even if every override says to analyse. Puzzles and other blocked pages are not sent either. An unclear page that is not your game can be forced on, and then the position is sent.

### Store package

`npm run package` builds `extension/dist` and writes `extension/release/stockfish-analysis-board-1.5.0.zip`, using the version in the manifest. The manifest is at the root of the zip. The writer runs on Node 22.0 and marks filenames as UTF-8. Load `extension/dist` unpacked while developing, or unzip the package and load that folder for a clean install. The zip is the file to upload to the Chrome Web Store; this repository does not publish it. An older archive, `extension/release/stockfish-analysis-board-1.4.0.zip`, is still in the tree and does not include later recording changes. Build a fresh package instead of loading that zip.

### End-to-end setup

1. From the repository root, `npm install` and `npm start`. Open <http://127.0.0.1:8080>.
2. `npm run build`, then load `extension/dist`. Or `npm run package`, unzip `extension/release/stockfish-analysis-board-1.5.0.zip`, and load that folder.
3. On the analysis board, click **Connect Chess.com tabs**.
4. Open the extension popup and choose **Allow this analysis board**.
5. Pick the window and Chess.com tab, then **Watch this game**.

### OBS browser source

1. From the repository root, run `npm start`. Leave it running.
2. In the extension popup, turn on **Send it to the OBS overlay** and press **Start commentary**. Allow `http://127.0.0.1` if Chrome asks. The default relay port is **8080** (the same `PORT` as the local server).
3. In OBS, add a **Browser** source:
   - URL: `http://127.0.0.1:8080/overlay.html`
   - Width **440**, height **640**
   - Turn on transparent background if your OBS version has that checkbox. The page itself has no background color.
4. Custom CSS can stay empty. Do not point OBS at a `chrome-extension://` URL; OBS cannot see the extension, so the local page is the source.

The extension publishes JSON to `ws://127.0.0.1:8080/commentary`. The overlay subscribes to that socket. A local WebSocket is used because a `BroadcastChannel` cannot cross from the extension into OBS. While commentary is withheld, the relay sends a card with no move and no evaluation, including an explicit clear so a previous move does not stay on stream.

`overlay.html?demo=1` shows a sample card without the extension, which is useful for framing the source.

## Access and data

- `activeTab` and `scripting` read only the tab you select with the toolbar, using temporary access. Starting tracking may ask for optional access to that site so the studio can keep reading after the popup closes. No blanket host access is requested at install time.
- `storage` keeps source/viewer session bindings in browser-session storage so service-worker restarts do not lose the connection. Closing the source or viewer clears its binding. Recorded games and their sync state use `chrome.storage.local`; the live tab map uses session storage.
- A small `site-watch.js` content script runs on Chess.com and on each chess app you register. It only reports that the page changed; the service worker reads the board and decides whether to record. It does not read or store page content on its own.
- Recording stores board positions, moves, player names, result, and the game URL. It does not store evaluations, engine lines, chat, or anything typed on the page. Cloud upload is opt-in and goes only to the endpoint you save.
- A content script on `stockfish.humza.website`, `localhost`, and `127.0.0.1` relays the analysis board's requests. Extra https origins are registered only after you add them in the popup. The board can list and watch Chess.com tabs, and only after you allow that origin. It cannot inject scripts or read a game you are playing.
- The source reader returns only board positions, orientation, adapter name and hostname. It never clicks the source board or makes moves. Positions are analyzed locally; tracking sessions are not sent to a backend.
- `contextMenus` preserves manual FEN/PGN selection imports.

## Install

Step-by-step: [INSTALL.md](INSTALL.md)

```sh
npm install
npm run build
```

Then open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and choose `extension/dist/`.

After changing anything in `web-app` or `src`, run `npm run build` again and press **Reload** on the extension card.

Version 1.5.0 adds automatic game recording, the optional Neon sync, and the `site-watch.js` content script. Version 1.2.0 added the commentary overlay and the `offscreen` permission used to keep Stockfish running. Reload the unpacked extension after updating. Tracking and commentary sessions must be restarted after a reload or a browser restart; recording resumes on its own when a registered app is open.

## Tests

Run `npm test` from the repo root. It builds the extension first, because the tests use `dist/background.js`.
