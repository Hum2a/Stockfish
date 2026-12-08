# Development

Work from the repository root. The app needs Node.js 22 or newer. `.nvmrc` selects 22. `npm run setup` refuses older Node.

## First run and daily loop

```sh
npm run setup
npm start
```

Setup installs the lockfile (`npm ci`), copies `.env.example` to `.env` when `.env` is absent, vendors the engine, builds `web-app/dist` and `extension/dist`, and runs workspace tests. It also installs and tests `packages/stockfish-studio` from that package's own lockfile. A second run leaves `.env` alone.

Flags:

| Flag | Effect |
| --- | --- |
| `--with-deploy` | `npm ci` inside `deploy/`, from `deploy/package-lock.json` |
| `--with-source` | `git submodule update --init --recursive --depth 1` for upstream Stockfish. Requires a Git clone, not a source zip. |
| `--help` | Prints the same summary |

After you change `web-app/` or `extension/src/`, rebuild and reload:

```sh
npm run build          # extension/dist
npm run build:web      # web-app/dist
```

On `chrome://extensions` (or Edge or Brave), click **Reload** on Stockfish Analysis Board. Tracking and commentary sessions do not survive a reload. Recording starts again on its own when a registered chess app is open.

The local server listens on `127.0.0.1` and the port in `.env` (`PORT`, default 8080). Shell environment variables override the file. The OBS overlay is `http://127.0.0.1:<PORT>/overlay.html`.

## Tests

```sh
npm test
```

That builds the extension, then runs `node --test` in `web-app/tests` and `extension/tests` through `scripts/run-tests.mjs`, then runs the `@hum2a/stockfish-studio` vitest suite. The extension tests import `extension/dist/background.js`, which is why the build comes first. The package has its own lockfile; `npm run setup` installs it, and `npm run test:package` runs only that suite.

Coverage includes position and notation helpers, engine stop/restart handling, a real Stockfish search, tracked history, the fair-play decisions, board reading, page classification, overrides, and the recorder.

The optional browser script loads the unpacked extension with Playwright:

```sh
npm run test:e2e
```

It uses saved HTML fixtures for “you are playing”, because the script cannot log in to Chess.com. Public Chess.com pages are loaded live. Screenshots it writes under `extension/docs/` are the ones linked from the extension guide. `extension/e2e/artifacts/` is gitignored.

## Generated files

Do not edit these by hand. They are recreated by the scripts above.

| Path | Produced by |
| --- | --- |
| `web-app/vendor/` | `web-app/scripts/vendor.mjs` (also the extension prebuild and `npm run vendor`) |
| `web-app/dist/` | `web-app/scripts/build-site.mjs` |
| `extension/dist/` | `extension/build.mjs` |
| `extension/release/*.zip` | `scripts/package-extension.mjs` via `npm run package` |

`web-app/vendor/` receives `chess.js`, `stockfish-19-lite-single.js`, the matching `.wasm`, and Stockfish’s `Copying.txt`.

`npm run package` puts `manifest.json` at the root of the zip, marks filenames as UTF-8, and leaves test fixtures out. Load `extension/dist` while developing. The committed `extension/release/stockfish-analysis-board-1.4.0.zip` is an older package; the manifest is 1.5.0, so build a new zip when you need one.

## Conventions

- Indentation and newlines: [`.editorconfig`](../.editorconfig). JavaScript in this repo uses two spaces.
- Keep secrets out of commits. `.env`, `deploy/api/.dev.vars`, and `deploy/.cloudflare/` are local.
- Fair-play behaviour lives in `extension/src/fair-play.js` and is described in [fair-play.md](fair-play.md). Tests in `extension/tests/fair-play.test.mjs` lock the decisions. Do not add a path that shows engine output for the logged-in player’s ongoing game.
- The extension and the website are meant to stay one studio. A board change usually needs a rebuild of both.

## More detail

Install failures and the unpacked-load checklist are in [extension/INSTALL.md](../extension/INSTALL.md). The recorder’s local `wrangler dev` loop is in [deploy/api/README.md](../deploy/api/README.md).
