# Install the extension locally

This loads the Stockfish analysis board from this repository. You do not need the Chrome Web Store.

## 1. Build it

Install **Node.js 22 or newer**, then in the repository root:

```sh
npm install
npm run build
```

When it works, the last lines look like:

```text
Extension built in:
  …\Stockfish\extension\dist
```

That `extension/dist` folder is what the browser loads. Do not pick `extension` or `extension/src`.

`npm run build` and `npm run build:extension` do the same thing. After you change code, run `npm run build` again.

## 2. Load it in the browser

### Chrome, Edge, or Brave

1. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked**.
4. Select the `extension/dist` folder inside this repository, then confirm.
5. You should see **Stockfish Analysis Board** in the list, with no errors.
6. Optional: click the puzzle-piece icon in the toolbar and **pin** the extension.

### Check that it works

Click the extension icon, then **Open studio without tracking**. The analysis board should open. To follow a live game, open a Chess.com board tab, click the extension again, and choose **Start tracking**.

## Recording games

Recording is on by default for Chess.com. Open Chess.com and the toolbar badge
shows `ON`. Open a game and play; the badge changes to `REC` and each move is
saved as it is played. No popup is needed.

To add another chess app:

1. Click the extension and find **Live game recording**.
2. Enter the app's address, such as `https://lichess.org`, and a name.
3. Click **Register this app** and choose **Allow** when Chrome asks for access
   to that origin.
4. Open the app and play. The badge changes to `REC` when a game is detected.

The popup lists recent games. **Copy PGN** copies one game; **Export all games**
downloads a JSON file. **Stop** ends recording for the current game and leaves
that game alone until you start it again.

Games are stored in this browser first. To also keep them in Neon, follow
[`deploy/api/README.md`](../deploy/api/README.md), then paste the Worker URL and
token into **Cloud sync** and click **Save cloud settings**. Allow the endpoint
host when Chrome asks. Without those two fields, nothing leaves the browser.

## Commentary and OBS

Build and load the extension as above, then:

1. Open a Chess.com page you are allowed to analyse (a broadcast, someone else’s game, the analysis board, or a finished game).
2. Click the extension. Choose that tab, or check **Follow the focused tab in this window**, then press **Start commentary**. The extension keeps watching that tab through reloads and new games.
3. The OBS relay is unchanged: run `npm start` from the repository root, leave **Send it to the OBS overlay** on, and point a Browser source at `http://127.0.0.1:8080/overlay.html`, about 440×640, with a transparent background.

A store zip (do not upload it from this guide) is `npm run package`, which writes `extension/release/stockfish-analysis-board-<version>.zip`.

The on-page card and the fair-play rules are described in [README.md](README.md#commentary-overlay). The extension will not show or calculate engine moves during your own live or daily games, and a stream delay does not change that.

## Using it on Chess.com

Do not try to install the extension from Chess.com itself. After it is loaded unpacked:

1. Open a page that already shows a board, such as [chess.com/analysis](https://www.chess.com/analysis) or an in-progress game.
2. Click the Stockfish toolbar icon **on that tab**.
3. Choose **Start tracking**. If Chrome asks to allow access to chess.com, click **Allow**.

The Chess.com homepage, news pages, and Play lobby before a game starts have no board the extension can read.

## 3. After you change code

```sh
npm run build
```

Then on `chrome://extensions` (or Edge/Brave), click **Reload** on the Stockfish card. Tracking sessions do not survive a reload; start tracking again if you were following a board.

After `git pull`, run `npm install` if dependencies changed, then `npm run build`, then reload the extension.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `Load unpacked` is missing | Turn on **Developer mode** first. |
| Manifest / file not found | You selected the wrong folder. Choose `extension/dist` (it must contain `manifest.json`). |
| Build fails with missing `vendor` or `chess.js` | From the repo root: `npm install`, then `npm run build`. |
| `Node.js 22 or newer is required` | Install Node 22+ (see `.nvmrc`) and open a new terminal. |
| Extension card shows an error after a rebuild | Click **Reload**. If it persists, **Remove** the extension and **Load unpacked** again. |
| Studio opens but the engine never starts | Rebuild (`npm run build`) and confirm `extension/dist/vendor/` contains the `.wasm` file, then reload. |
| Popup says no chessboard on Chess.com | Open [chess.com/analysis](https://www.chess.com/analysis) or a game that already shows pieces, then click the extension on **that** tab. Reload the unpacked extension after rebuilding. |

Firefox can load `extension/dist/manifest.json` as a temporary add-on from `about:debugging#/runtime/this-firefox`, but it is cleared when Firefox restarts. Chrome, Edge, and Brave are the supported local install path.
