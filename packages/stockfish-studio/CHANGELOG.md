# Changelog

Notable changes to `@hum2a/stockfish-studio`. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- First release of the on-device analysis library: a typed UCI wrapper around Stockfish 19 lite (single-threaded WebAssembly), parsed evaluations, and the studio's commentary text helpers.
- Browser entry `createEngine({ workerUrl })` and Node entry `createNodeEngine()` from `@hum2a/stockfish-studio/node`.
- The lite-single worker and its WASM file, about 1.8 MB together. A different Stockfish.js build can be loaded with `workerUrl` or `enginePath`.
- Fair-play contract: the package is for study, spectating, and finished games, and `playingOwnGame: true` refuses a search. It does not connect to live chess sites.

[Unreleased]: https://github.com/Hum2a/Stockfish/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Hum2a/Stockfish/releases/tag/v0.1.0
