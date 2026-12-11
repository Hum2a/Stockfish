# @hum2a/stockfish-studio

On-device [Stockfish 19](https://stockfishchess.org/) for study and review. The package speaks [UCI](https://backscattering.de/chess/uci/) from a Web Worker in the browser, and from the same lite WebAssembly build in Node. It returns parsed evaluations and principal variations, and it includes the commentary text helpers used by Stockfish Chess Studio.

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)

This is a pure analysis library. It does not read Chess.com, Lichess, or any other live site, and it does not ship the studio's browser extension.

## Fair play

Chess.com forbids engine assistance in your own games. Stockfish Chess Studio follows that, and this package is not a way around it.

Use the engine for teaching, for looking at a position you set up, for spectating someone else's game, or for reviewing a game that is already over. Do not offer a best move, an evaluation, or an arrow for a live game the user is playing.

The package cannot see the page the user is on. The studio app and extension keep that decision in their own fair-play code, and those guards are unchanged. If your host knows the user is playing, do not call `analyse`, or call it with `playingOwnGame: true` so the search is refused:

```js
await engine.analyse({ fen, playingOwnGame: true });
// rejects with OwnGameRefusedError, and Stockfish is not started on that position
```

`FAIR_PLAY_INTENT` exports the same rule as a string you can show in a UI.

## Install

```sh
npm install @hum2a/stockfish-studio
```

Node.js 22 or newer. The licence is GPL-3.0-or-later, the same as this repository, because the package contains Stockfish.

## What is in the box

| File | Role | Size |
| --- | --- | --- |
| `engine/stockfish-19-lite-single.js` | Stockfish.js 19.0.1 worker | 28 KB |
| `engine/stockfish-19-lite-single.wasm` | Lite single-threaded engine. The small neural net (`nn-61e7af4bb97d`) is inside this file. | 1.8 MB |

There is no separate NNUE download. The full Stockfish network is about 90 MB and is not shipped. Pass `workerUrl` (browser) or `enginePath` (Node) if you want another Stockfish.js build, and keep the `.wasm` file next to the script. The lite single-threaded build does not need cross-origin isolation. `setoption name Threads` has no effect on it beyond one thread.

`chess.js` is a runtime dependency (BSD-2-Clause) used to turn UCI into SAN. It is not copied into the tarball.

## Browser

Serve both engine files from the same directory. The worker fetches the `.wasm` by its own URL. With Vite, import the script as a URL and copy the wasm beside it (Vite does not bundle a `fetch` inside that worker):

```js
import { createEngine, FAIR_PLAY_INTENT } from '@hum2a/stockfish-studio';
import workerUrl from '@hum2a/stockfish-studio/engine/stockfish-19-lite-single.js?url';
import wasmUrl from '@hum2a/stockfish-studio/engine/stockfish-19-lite-single.wasm?url';

// Place the wasm where the worker expects it: same folder, same filename.
// A static host can copy both files from node_modules/@hum2a/stockfish-studio/engine/.
console.log(FAIR_PLAY_INTENT);

const engine = createEngine({ workerUrl });
await engine.ready;

const stop = engine.on('info', (info) => {
  console.log(info.multipv, info.depth, info.scoreType, info.score, info.pv[0]);
});

const result = await engine.analyse({
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  depth: 12,
  multipv: 3,
});

console.log(result.bestMove, result.views[0].san, result.views[0].evalText);
stop();
engine.terminate();
```

`result.views` is the commentary shape: SAN, a short eval (`+0.3` or `mate in 2`), the principal variation, and White's share of an eval bar.

A search limit is either `depth` (default 12) or `movetime` in milliseconds. When `movetime` is set, it is what Stockfish receives. `multipv` defaults to 1. `moves` appends UCI moves after the FEN.

A newer `analyse` stops the search in progress. The promise from the old call rejects with `AnalysisSupersededError`. `stop()` rejects the active promise with `AnalysisStoppedError`. `terminate()` rejects with `EngineClosedError`.

```js
engine.on('bestmove', (result) => {
  console.log(result.bestMove, result.ponder);
});
```

## Node

```js
import { createNodeEngine } from '@hum2a/stockfish-studio/node';

const engine = createNodeEngine();
try {
  const result = await engine.analyse({
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
    depth: 8,
    multipv: 2,
  });
  console.log(result.bestMove); // d8h4
} finally {
  engine.terminate();
}
```

`createNodeEngine({ enginePath })` loads a different Stockfish.js script from disk. The CommonJS build is `require('@hum2a/stockfish-studio/node')`. `engine/package.json` marks the worker script as CommonJS so Node can load it from this ESM package; browsers ignore that file.

The browser entry does not import Node built-ins. In Node, use the `/node` entry so the WASM file is loaded with `require`.

## Commentary helpers

These are the same text helpers as the studio. They do not decide whether commentary is allowed.

```js
import { buildLiveModel, findKeyMistakes, formatCommentaryEval } from '@hum2a/stockfish-studio';

formatCommentaryEval({ type: 'cp', value: 130 }); // "+1.3"

const card = buildLiveModel(fen, result.lines);
// card.sentence, card.san, card.evalText, card.arrow, card.lines

const mistakes = findKeyMistakes(moves, { thresholdCp: 100, limit: 3 });
```

Also exported: `parseInfo`, `parseBestMove`, `pvToSan`, `uciToSan`, `formatScore`, `whiteScore`, `whitePercent`, `checkPosition`, `positionsFromSans`, `buildRecapModel`.

## Build

The package is TypeScript, bundled with tsup to ESM and CommonJS, with `.d.ts` and `.d.cts`.

```sh
npm ci
npm test
npm run build
```

Tests cover UCI parsing, the stop/restart handshake (the worker is faked), commentary text, the own-game refusal, and one real mate-in-one search on the bundled engine.

## Releasing

Humza publishes `@hum2a/stockfish-studio` from GitHub Actions. Open the **Actions** tab, choose **Release**, run the workflow, and pick the bump (`patch`, `minor`, or `major`; `patch` is the default). Leave **dry run** off to publish. A dry run installs, builds, tests, and bumps locally, then stops before `npm publish`, the push, and the GitHub Release.

The workflow checks out `master` with full history, installs from `packages/stockfish-studio/package-lock.json`, runs `npm test` and `npm run build`, runs `npm version`, publishes with provenance, pushes the version commit and `vX.Y.Z` tag to `master`, and opens a GitHub Release with generated notes. It refuses to run if the tree is dirty or that version is already on npm.

`master` must allow the Actions `GITHUB_TOKEN` to push commits and tags. This workflow does not use a personal access token. If branch protection rejects the push, npm can already have the version while git does not, and a rerun stops because that version exists on npm. Recover by pushing the version commit and `vX.Y.Z` tag yourself (the bump is only on the failed runner, so repeat `npm version` locally to the version npm already has, commit it, tag it, and push to `master`), then create the GitHub Release for that tag. Do not publish that version again.

One-time setup on npmjs.com, after the package exists (the first publish can use an `NPM_TOKEN` repository secret; later publishes use trusted publishing and do not need the token):

**Package settings → Trusted publisher → GitHub Actions**

- Owner: `Hum2a`
- Repository: `Stockfish`
- Workflow filename: `release.yml`
- Environment: leave empty (this workflow does not set one)

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Stockfish and the bundled Stockfish.js binary are GPL. If you distribute an application that includes this package, that application is under the GPL as well.
