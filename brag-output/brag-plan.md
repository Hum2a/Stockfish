# Stockfish launch video plan

**Angle:** A strong engine used as a chess teacher: see the idea behind the move.
**Format:** 20 seconds, 1920x1080, 30fps, 120 BPM, original soundtrack, cuts on the beat.

| Time | Type | On screen |
|---|---|---|
| 0-3s | title | Why was that the move? |
| 3-6s | title | See the next possibility. |
| 6-13s | shot | Real capture |
| 13-16s | list | Two ways to study |
| 16-20s | outro | Explore a line. Find your edge. |

## Source and stand-ins
- The analysis board ran locally from web-app/dist, with the real engine and an opening I played for the capture.
- The Chess.com board tracking is left out on purpose.

Public sites were loaded signed out with /api, /v1 and third-party requests blocked. No secrets or .env files were read.

## Check before posting
- The extension can follow a Chess.com board live. Check it can't be used for help in rated games and that this fits their fair play rules before promoting it.
