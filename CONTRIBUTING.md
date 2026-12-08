# Contributing

Thanks for looking at Stockfish Chess Studio. The maintainer is [Humza Butt](https://github.com/Hum2a) ([@Hum2a](https://github.com/Hum2a)).

By contributing, you agree that your contributions are licensed under the [GNU GPL, version 3 or any later version](LICENSE), the same licence as the rest of this repository. You also agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## What helps

- A bug report with the browser, the page you were on, and what the popup showed. Use the bug template.
- A focused change with a test when the behaviour is testable.
- Documentation that matches the code, including the fair-play limits.

## What will not be merged

Changes that let the engine show or compute a move during the logged-in player’s own ongoing live or daily game. That includes overrides, a stream delay, a pasted FEN, the analysis-board bridge, and the OBS relay. The current rules are in [docs/fair-play.md](docs/fair-play.md). Tests in `extension/tests/fair-play.test.mjs` are there to keep them.

Do not commit secrets, filled-in `.env` files, `deploy/api/.dev.vars`, Cloudflare credentials, or Neon connection strings.

## Setup

Install Node.js 22 or newer (`.nvmrc` selects 22), then:

```sh
git clone https://github.com/Hum2a/Stockfish.git
cd Stockfish
npm run setup
```

`npm test` is the check to run before a pull request. It builds the extension and runs the workspace tests. See [docs/development.md](docs/development.md) for the optional end-to-end script and for `--with-deploy` / `--with-source`.

## Pull requests

1. Fork the repository and create a branch from `master`.
2. Make the change. Match the existing style (two-space indentation; see `.editorconfig`).
3. Run `npm test`.
4. Open a pull request against `master`. Fill in the template: what changed, how you tested it, and whether fair-play behaviour is touched.
5. Keep the diff limited to the problem you are solving.

After an extension change, reload the unpacked extension and, if you were tracking a tab, start tracking again. `npm run build` refreshes `extension/dist`.

## Reporting issues

- Bugs and feature requests: [GitHub issues](https://github.com/Hum2a/Stockfish/issues), using the templates.
- Setup questions: [SUPPORT.md](SUPPORT.md).
- Vulnerabilities: [SECURITY.md](SECURITY.md). Please do not file those as public issues.
