# Stockfish Chess Studio portfolio entry brief

This note was written for a portfolio site and moved here from the repository root so the product documentation can stay in the README. The public studio and extension guides are the source of truth for how the software behaves.



## 1. Project identity

- **Working title** — Stockfish Chess Studio, based on the studio wordmark. The browser extension is named Stockfish Analysis Board.
- **`id`** — `stockfish-studio`. Portfolio route `/stockfish-studio`.
- **One-line description** — A browser-based chess studio for players and teachers to compare Stockfish lines, replay games, and share positions for lessons.
- **Categories** — `["website", "extension"]`.
- **Suggested `dateAdded`** — `2026-10-20`, when the first app implementation and Cloudflare deployment configuration entered Git history. The exact first public deployment date is **UNKNOWN**. [Deployment setup commit](https://github.com/Hum2a/Stockfish/commit/09578bf)
- **Suggested `dateUpdated`** — `2026-10-21`, when the redesign, tracking, and extension access improvements landed. The 7 November commit added launch media. [Studio redesign](https://github.com/Hum2a/Stockfish/commit/58ab7e3), [Extension update](https://github.com/Hum2a/Stockfish/commit/228902f), [Launch media commit](https://github.com/Hum2a/Stockfish/commit/d378ea3)

## 2. Links and deployment

- **Production** — `liveUrl` is `https://stockfish.humza.website/`. On 23 November 2026 the public page returned HTTP 200 and ran a Stockfish search in Chrome. The checked-in Cloudflare Workers configuration uses the same custom domain. [Live studio](https://stockfish.humza.website/), [Cloudflare deployment config](https://github.com/Hum2a/Stockfish/blob/d378ea3/deploy/cloudflare.config.ts)
- **Staging or preview** — **UNKNOWN**. Local development defaults to `http://localhost:8080`.
- **Repository** — `repoUrl` is `https://github.com/Hum2a/Stockfish`. Public. [Project repository](https://github.com/Hum2a/Stockfish)
- **Embed policy** — `embeddable: true`. A Chrome test from a separate local origin loaded the production studio in regular and sandboxed iframes, ran the engine, and played the suggested move. The production response had neither `X-Frame-Options` nor a CSP `frame-ancestors` directive.
- **Public API** — Local engine and browser storage handle the product's data and analysis. The Cloudflare deployment serves static files.

## 3. Tech stack and tooling

| Area | Verified implementation |
| --- | --- |
| Repository | npm workspaces monorepo with `web-app` and `extension`. The `deploy` package has its own lockfile. |
| UI | Vanilla JavaScript ES modules, HTML, and CSS. The web workspace is version 1.0.0. The same board ships as a static website and as an extension page. |
| Engine and rules | Stockfish 19 via npm `stockfish` **19.0.1**, using its lite single-threaded WebAssembly build in a Web Worker. The UI communicates with the worker via UCI. `chess.js` **1.4.0** validates positions and moves and handles notation. The official Stockfish C++ repository is a reference submodule. |
| Extension | Chromium Manifest V3. The manifest declares extension version **1.1.0**. It uses a service worker, a toolbar popup, and a studio bridge. The npm workspace version is **1.0.0**. |
| Runtime and hosting | Node.js **22+** for build, test, and the local HTTP server. `.nvmrc` selects 22. Cloudflare Workers Static Assets serves the web build. Deploy lockfile pins `cf` **1.0.0-beta.19** and Wrangler **4.151.3**. |
| Data | `localStorage` saves games and preferences. Browser session storage keeps captured game state. Extension session storage keeps tab bindings. Analysis runs on the device. |
| Integrations | Cloudflare observability is enabled in configuration. Repository inspection found no app login, payment, email, or client analytics integrations. |
| Testing and CI | Node.js test runner via `node --test`. All 27 tests passed on Node.js 26.11.0, including a real Stockfish search, notation and position validation, tracked history, and extension board-reader and session tests. No CI workflow is checked in. |

The web entry points are `web-app/index.html` and `web-app/app.js`, with `web-app/engine.js` wrapping the worker and `web-app/server.js` serving local development. The extension entry points are `extension/src/manifest.json`, `extension/src/popup.html`, and `extension/src/background.js`. The build packages the shared studio as `extension/dist/analysis.html`. [App package and lockfile](https://github.com/Hum2a/Stockfish/blob/d378ea3/package-lock.json), [Engine vendoring](https://github.com/Hum2a/Stockfish/blob/d378ea3/web-app/scripts/vendor.mjs), [Extension build](https://github.com/Hum2a/Stockfish/blob/d378ea3/extension/build.mjs), [Deploy lockfile](https://github.com/Hum2a/Stockfish/blob/d378ea3/deploy/package-lock.json)

## 4. Case-study narrative (portfolio-ready)

**Claim** — Compare Stockfish's strongest moves on the board and play through the ideas behind them.

**Role** — Developer — chess studio, browser extension, and Cloudflare deployment setup.

**Timeline** — October 2026 · web studio and browser extension

| Value | Label |
| --- | --- |
| 2 | Ways to open the studio |
| 5 | Maximum engine lines |
| 8–30 | Search depth range |

**Problem**

When teaching chess, you often need to pause at a position and ask what would happen if a player chose a different move. A useful lesson needs a board students can follow, candidate moves they can compare, and a way to return to the game.

Positions can come from a diagram, a saved game, or an analysis tab. The studio brings them onto one board so teachers and learners can explore the same position and share it for later study.

### Make engine lines playable

I built an interactive board that puts Stockfish's best move, evaluation, and candidate lines beside the position. Players can adjust search depth and line count, compare the best move for either side, and click a candidate line to play its first move. Arrows show where those moves start and end.

**Image** — `/images/StockfishStudio/hero.png`  
**Alt** — Light-mode chess studio showing a Ruy Lopez position, a best-move arrow for Re8, and three Stockfish lines.

### Bring a position to a lesson

The studio accepts FEN positions and PGN games, and the board editor lets a teacher set up a position by hand. Students can open a shared position or game link. Move history makes it possible to return to an earlier decision, while PGN export includes the full game even when an earlier move is selected.

**Image** — `/images/StockfishStudio/detail.png`  
**Alt** — Dark-mode studio with 7.Bb3 selected in the Ruy Lopez move history and the FEN and PGN fields visible below.

### Follow a board in a separate tab

The browser extension lets users select a supported board in an analysis or replay tab and follow it in the studio. Exploring a variation pauses mirroring while the extension keeps capturing the source. Return to source restores the latest synchronized position. When a source provides only piece placement midgame, the user can supply missing turn and castling information to start the capture.

**Image** — `/images/StockfishStudio/tracking.png`  
**Alt** — Expanded Follow a board panel with instructions for connecting a browser tab and choosing a studio destination.

### Technical decisions

| Choice | Why | Tradeoff |
| --- | --- | --- |
| Run Stockfish in a Web Worker | A lite WebAssembly build keeps analysis on the device and leaves the board responsive during search. | The single-threaded build has less search capacity than a full multithreaded engine. |
| Share the studio between the website and extension | Both entry points offer the same board, engine controls, and study tools from one implementation. | Tab tracking still needs extension permissions and browser-specific packaging. |
| Read a selected board and wait for stable snapshots | Users choose the source tab, and requiring two matching snapshots helps filter out transient states during moves and animations. | Mirroring has a short delay. Midgame captures can need manual position setup, and site markup changes can affect compatibility. |

**Outcome**

The browser studio is live with on-device Stockfish analysis, a position editor, and FEN and PGN workflows. The Chromium extension is available as an unpacked build from the public source and can open the same studio or follow a supported analysis or replay board. [Live studio](https://stockfish.humza.website/), [Extension install guide](https://github.com/Hum2a/Stockfish/blob/d378ea3/extension/INSTALL.md)

Use board tracking for study and replay where the source site's rules allow engine assistance. The repository documents limitations for canvas-only and video sources. [Tracking documentation](https://github.com/Hum2a/Stockfish/blob/d378ea3/README.md#follow-a-chessboard-tab), [Chess.com fair play guidance](https://www.chess.com/cheating)

## 5. Tech stack badges (for filtering)

JavaScript, WebAssembly, Stockfish, chess.js, Web Workers, Browser Extension, Manifest V3, Cloudflare Workers, Chess, EdTech, WebApp, Node.js, HTML, CSS, Local Storage, npm Workspaces.

## 6. Visual branding

- **Primary colors** — Forest green `#315C45`, deep green `#23392F`, ivory `#F5F4EE`, sage `#83967B`, and pale board square `#ECECDA`. The logo tile is a slightly brighter green. [Studio stylesheet](https://github.com/Hum2a/Stockfish/blob/d378ea3/web-app/style.css)
- **Suggested gradient** — `linear-gradient(135deg, #23392F 0%, #315C45 50%, #83967B 100%)`.
- **Logo** — The project extension icon is a white knight on a rounded green tile. Use the existing square 128 × 128 PNG, copied as `StockfishStudio.png`. [Extension icon](https://github.com/Hum2a/Stockfish/blob/d378ea3/extension/src/icons/icon128.png)

## 7. Media assets for the portfolio

The supplied [asset tree](../portfolio-assets/public/) mirrors the portfolio's `public/` paths. Copy its contents into the portfolio's `public/` directory.

| Supplied file | Portfolio destination | Caption or alt text |
| --- | --- | --- |
| [StockfishStudio.png](../portfolio-assets/public/logos/StockfishStudio.png) | `public/logos/StockfishStudio.png` | White chess knight on a rounded green square. Copied from `extension/src/icons/icon128.png`. |
| [hero.png](../portfolio-assets/public/images/StockfishStudio/hero.png) | `public/images/StockfishStudio/hero.png` | Light-mode chess studio showing a Ruy Lopez position, a best-move arrow for Re8, and three Stockfish lines. |
| [detail.png](../portfolio-assets/public/images/StockfishStudio/detail.png) | `public/images/StockfishStudio/detail.png` | Dark-mode studio with 7.Bb3 selected in the Ruy Lopez move history and the FEN and PGN fields visible below. |
| [tracking.png](../portfolio-assets/public/images/StockfishStudio/tracking.png) | `public/images/StockfishStudio/tracking.png` | Expanded Follow a board panel with instructions for connecting a browser tab and choosing a studio destination. |

The three screenshots are fresh captures of the public studio using sample moves. The repository declares GPL-3.0-or-later and uses the upstream Stockfish engine through Stockfish.js under GPLv3 and chess.js under BSD-2-Clause. The extension icon has been tracked since the initial app implementation. Its original artwork provenance and any separate reuse terms are **UNKNOWN**. [Project license statement](https://github.com/Hum2a/Stockfish/blob/d378ea3/README.md#license), [Stockfish.js license](https://github.com/nmrugg/stockfish.js/blob/master/Copying.txt), [chess.js license](https://github.com/jhlywa/chess.js/blob/v1.4.0/LICENSE), [Initial icon commit](https://github.com/Hum2a/Stockfish/commit/307f267)

## 8. Live demo section

**Recommended** — Use the iframe for the standalone analysis board with `hero.png` as the preview fallback. Keep the outbound link available so visitors can open the full studio and use extension tracking in its own tab.

The tested iframe used `sandbox="allow-scripts allow-same-origin allow-downloads"` and `allow="clipboard-write"`. Scripts and origin access support the app and its worker. Downloads and clipboard access affect PGN export and FEN copy, respectively. Browser privacy settings may change whether an embedded session can access persistent storage. This check used a separate test origin and verified engine startup and playing a suggested move. The actual portfolio's iframe settings and browser coverage are **UNKNOWN**. [Live studio](https://stockfish.humza.website/), [Extension tracking documentation](https://github.com/Hum2a/Stockfish/blob/d378ea3/extension/README.md)

## 9. Visibility and ordering hints

- **`visible`** — `true`. The studio is publicly usable and has a complete case study.
- **`featured`** — `false`. The project fits the main grid as a focused engineering and teaching tool.
- **`priority`** — `2`.
- **`comingSoon`** — Omit. The web studio has already launched.

## 10. JSON snippet for `projects.json`

```json
{
  "id": "stockfish-studio",
  "name": "Stockfish Chess Studio",
  "description": "A browser-based chess studio for players and teachers to compare Stockfish lines, replay games, and share positions for lessons.",
  "logo": "StockfishStudio.png",
  "gradient": "linear-gradient(135deg, #23392F 0%, #315C45 50%, #83967B 100%)",
  "route": "/stockfish-studio",
  "tags": [
    "JavaScript",
    "WebAssembly",
    "Stockfish",
    "chess.js",
    "Web Workers",
    "Browser Extension",
    "Manifest V3",
    "Cloudflare Workers",
    "Chess",
    "EdTech",
    "WebApp",
    "Node.js",
    "HTML",
    "CSS",
    "Local Storage",
    "npm Workspaces"
  ],
  "visible": true,
  "featured": false,
  "priority": 2,
  "categories": ["website", "extension"],
  "dateAdded": "2026-10-20",
  "dateUpdated": "2026-10-21",
  "embeddable": true,
  "liveUrl": "https://stockfish.humza.website/",
  "repoUrl": "https://github.com/Hum2a/Stockfish",
  "caseStudy": {
    "claim": "Compare Stockfish's strongest moves on the board and play through the ideas behind them.",
    "role": "Developer — chess studio, browser extension, and Cloudflare deployment setup.",
    "timeline": "October 2026 · web studio and browser extension",
    "metrics": [
      { "value": "2", "label": "Ways to open the studio" },
      { "value": "5", "label": "Maximum engine lines" },
      { "value": "8–30", "label": "Search depth range" }
    ],
    "problem": "When teaching chess, you often need to pause at a position and ask what would happen if a player chose a different move. A useful lesson needs a board students can follow, candidate moves they can compare, and a way to return to the game.\n\nPositions can come from a diagram, a saved game, or an analysis tab. The studio brings them onto one board so teachers and learners can explore the same position and share it for later study.",
    "sections": [
      {
        "title": "Make engine lines playable",
        "body": "I built an interactive board that puts Stockfish's best move, evaluation, and candidate lines beside the position. Players can adjust search depth and line count, compare the best move for either side, and click a candidate line to play its first move. Arrows show where those moves start and end.",
        "image": "/images/StockfishStudio/hero.png",
        "imageAlt": "Light-mode chess studio showing a Ruy Lopez position, a best-move arrow for Re8, and three Stockfish lines."
      },
      {
        "title": "Bring a position to a lesson",
        "body": "The studio accepts FEN positions and PGN games, and the board editor lets a teacher set up a position by hand. Students can open a shared position or game link. Move history makes it possible to return to an earlier decision, while PGN export includes the full game even when an earlier move is selected.",
        "image": "/images/StockfishStudio/detail.png",
        "imageAlt": "Dark-mode studio with 7.Bb3 selected in the Ruy Lopez move history and the FEN and PGN fields visible below."
      },
      {
        "title": "Follow a board in a separate tab",
        "body": "The browser extension lets users select a supported board in an analysis or replay tab and follow it in the studio. Exploring a variation pauses mirroring while the extension keeps capturing the source. Return to source restores the latest synchronized position. When a source provides only piece placement midgame, the user can supply missing turn and castling information to start the capture.",
        "image": "/images/StockfishStudio/tracking.png",
        "imageAlt": "Expanded Follow a board panel with instructions for connecting a browser tab and choosing a studio destination."
      }
    ],
    "decisions": [
      {
        "choice": "Run Stockfish in a Web Worker",
        "why": "A lite WebAssembly build keeps analysis on the device and leaves the board responsive during search.",
        "tradeoff": "The single-threaded build has less search capacity than a full multithreaded engine."
      },
      {
        "choice": "Share the studio between the website and extension",
        "why": "Both entry points offer the same board, engine controls, and study tools from one implementation.",
        "tradeoff": "Tab tracking still needs extension permissions and browser-specific packaging."
      },
      {
        "choice": "Read a selected board and wait for stable snapshots",
        "why": "Users choose the source tab, and requiring two matching snapshots helps filter out transient states during moves and animations.",
        "tradeoff": "Mirroring has a short delay. Midgame captures can need manual position setup, and site markup changes can affect compatibility."
      }
    ],
    "outcome": "The browser studio is live with on-device Stockfish analysis, a position editor, and FEN and PGN workflows. The Chromium extension is available as an unpacked build from the public source and can open the same studio or follow a supported analysis or replay board.\n\nUse board tracking for study and replay where the source site's rules allow engine assistance. The repository documents limitations for canvas-only and video sources."
  }
}
```

## 11. Open questions

- **UNKNOWN** — Exact date of the first public deploy and whether the 7 November launch media was published externally. The JSON dates use the first checked-in deployment setup and the last substantive app update.
- **UNKNOWN** — Public staging or preview URL and any Chrome Web Store or Edge Add-ons listing. The repository documents an unpacked installation and has no GitHub releases. [Install guide](https://github.com/Hum2a/Stockfish/blob/d378ea3/extension/INSTALL.md), [GitHub releases](https://github.com/Hum2a/Stockfish/releases)
- **UNKNOWN** — Original artist and separate reuse terms for the extension icon.
- **UNKNOWN** — Whether Humza prefers a different public role title. Git history credits Humza Butt for the studio, extension, and deploy setup changes. [Project history](https://github.com/Hum2a/Stockfish/commits/master/)
- **UNKNOWN** — The portfolio's iframe sandbox and permissions settings. Cross-origin framing and engine interaction were verified in Chrome using the settings in §8.
