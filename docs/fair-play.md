# Fair play and usage limits

Chess.com forbids engine assistance in your own games. Stockfish Chess Studio follows that. It does not try to evade Chess.com’s detection: it does not click the board, play moves, disguise its traffic, or hide itself.

These limits are part of the product. Pull requests that weaken them are not accepted. The behaviour below is what the extension and the analysis-board bridge do today.

Chess.com’s published guidance is at <https://www.chess.com/cheating>.

## When the engine may run

Live best-move analysis runs only when you are:

- spectating someone else’s game
- watching a broadcast or TV game
- standing on the analysis board
- reviewing a finished game

When the logged-in account is a player in an ongoing live or daily game, the card shows no move, evaluation, or arrow, and Stockfish is not started. The same silence is the default when the page is unclear: a missing username, an unreadable player list, or an unexpected URL.

Puzzles stay off unless you explicitly override the page type.

A public finished game (`/games/view/…`, `/game/live/…`, or `/game/daily/…` after the result is on the page) is a finished review: the players, the score, and the moves are read, and the engine may run. An in-progress game on a public events page is a broadcast. A logged-out visit to `/game/live/…` is often redirected by Chess.com to the play lobby; that lobby is not treated as spectating.

After your own game ends, the recap lists the sharpest mistakes (“The best move was Nf3”) once the delay has passed. Opening the same game on the analysis board is also allowed, because that page is not an ongoing game.

## What cannot be overridden

The popup’s **Overrides** section can pin a tab, force a page type, flip the board, paste a FEN or PGN, change depth, and turn the card or the relay on or off. One choice cannot be overridden.

When the logged-in account is a player in an ongoing live or daily game, including when the result is still unreadable, the page, position, analysis, recap, and engine overrides are ignored. Following the focused tab, the card, its animation, the relay, and the board orientation still apply, but Stockfish does not start, and the card does not show a move, an evaluation, or an arrow. The popup says the page override is ignored. Forcing spectating, analysis, review, a pasted FEN, or analyse-on-demand does not bypass that.

An unclear page that is not your game can be forced on. After your own game has ended, the recap and the other overrides apply again.

## Stream delay

A stream delay only postpones an overlay that is already allowed. For your own games it releases a post-game recap after the game has ended, plus the delay. It never releases analysis mid-game, and it is not a way to compute a move early and hold it.

While commentary is withheld, the OBS relay sends a card with no move and no evaluation, including an explicit clear so a previous move does not stay on stream.

## The analysis board in another tab

The local board (`http://localhost` or `http://127.0.0.1`, any port) and `https://stockfish.humza.website` can ask the extension to list Chess.com tabs. The page click only requests access. The popup’s **Allow this analysis board** is the consent, stored for that exact origin. **Allow this origin** adds another https studio. Chess.com cannot be added, so a chess page cannot ask for other tabs. Until you allow the site, it receives no tab list and no position.

The same fair-play rule crosses the bridge. Your own ongoing live or daily game is not sent: no FEN, no moves, no evaluation, even if every override says to analyse, and even when a page override says otherwise. A game you are playing is never listed as a position. Puzzles and other blocked pages are not sent either. An unclear page that is not your game can be forced on, and then the position is sent.

## Recording is not analysis

The extension can record games you play. Recording is not commentary. Moves are never sent to the engine, the analysis bridge, or the OBS relay. Your own ongoing game is recorded but never analysed.

Recording stores board positions, moves, player names, result, and the game URL. It does not store evaluations, engine lines, chat, or anything typed on the page. Cloud upload is opt-in and goes only to the endpoint you save.

## What the reader will not do

The source reader returns only board positions, orientation, adapter name, and hostname. It never clicks the source board or makes moves. Positions are analysed locally. Tracking sessions are not sent to a backend.

It supports Chess.com’s square classes, Chessground piece geometry, `data-fen` boards, and annotated `data-square` / `data-piece` boards. It does not recognise video, canvas-only boards, or boards inside frames. Site markup changes may require an adapter update.

Without full FEN data, midgame en passant and earlier move counters are unknown. Start capture from the starting position for complete move history and rights. Two missed half-moves can be recovered; larger unknown jumps require resync.

Use board tracking for study and replay where the source site’s rules allow engine assistance.

## Permissions that exist so the limits can be applied

Chess.com is readable after the popup closes because the extension requests `https://www.chess.com/*`. The `tabs` permission lets the popup list windows and tab titles so you can pick a target. Other sites still need the optional permission used by board tracking. `alarms` wakes the service worker about once a minute while commentary is running, and only restarts the offscreen engine when that document is gone.

`activeTab` and `scripting` read only the tab you select with the toolbar, using temporary access. No blanket host access is requested at install time. A content script on `stockfish.humza.website`, `localhost`, and `127.0.0.1` relays the analysis board’s requests. Extra https origins are registered only after you add them in the popup. The board cannot inject scripts or read a game you are playing.
