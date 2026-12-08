# Changelog

Notable changes to Stockfish Chess Studio, taken from the history of `master`. The project has no GitHub releases yet. Extension versions are the `version` field in `extension/src/manifest.json`. The website and extension npm packages have stayed at 1.0.0.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- `@hum2a/stockfish-studio`, a GPL-3.0-or-later analysis package: Stockfish 19 lite in a worker or in Node, a typed UCI wrapper, and the commentary text helpers. The app and the extension are unchanged, and the own-game block stays in place. The package is not published from CI until trusted publishing is enabled; see `packages/stockfish-studio/README.md`.
- GPL-3.0 licence text, contributing guide, Contributor Covenant, security policy, support guide, changelog, issue and pull-request templates, code owners, and EditorConfig.
- Guides under `docs/` for architecture, development, deployment, and fair play.

## [1.5.0] — 2026-11-28

### Added

- Automatic game recording for Chess.com and for other chess apps registered from the popup. Games stay in `chrome.storage.local`, with PGN copy and a JSON export.
- Optional Cloudflare Worker and Neon schema in `deploy/api`. Sync sends moves and game metadata, not engine output.
- Portfolio case-study notes and studio screenshots.

### Changed

- Engine overrides take effect and survive a worker restart. They still cannot turn analysis on for your own ongoing game.

## [1.4.0] — 2026-11-28

### Added

- The analysis board can watch a Chess.com tab after that origin is allowed in the popup.
- Finished games can be read for review.
- Auto overrides for commentary. The own-game block stays in place: a page override cannot reveal a move while you are playing.

### Changed

- Commentary stays on the page the chosen tab is actually showing.

### Fixed

- The store zip stays valid on Node.js 22.0, and filenames are marked as UTF-8.

## [1.3.0] — 2026-11-28

### Added

- The extension detects the chosen Chess.com tab on its own.
- `npm run package` writes a store zip with the manifest at the root of the archive.

## [1.2.0] — 2026-11-28

### Added

- Commentary overlay that stays silent during your own games, with an on-page card and an OBS relay.
- The `offscreen` permission, used to keep the Stockfish document running.

## 2026-11-07

### Added

- Launch video and shot plan in `brag-output/`. No extension version bump.

## [1.1.0] — 2026-10-21

### Added

- Opt-in tracking of a selected chessboard tab, into the extension studio or stockfish.humza.website.
- Reproducible setup (`npm run setup`), root `.env.example`, and `.nvmrc` for Node.js 22.
- Separate web and extension build commands.

### Changed

- Studio redesign, with light and dark themes and the study tools (shared links, keyboard navigation, PGN export of the full game).
- Clearer Chess.com install notes, optional host permissions, and more specific board-reading errors.

## [1.0.0] — 2026-10-20

### Added

- Local analysis board running Stockfish 19 WebAssembly, with FEN and PGN, a position editor, and engine lines.
- Chromium extension that opens the same board, including the toolbar action and the “Analyse with Stockfish” context menu.
- Cloudflare configuration for the static site.
- The official Stockfish tree as an optional git submodule. The apps use the npm WebAssembly build.
