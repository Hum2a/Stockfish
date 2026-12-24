# Recorder API: Cloudflare Worker + Neon

The extension records every game locally first. This Worker is the optional
cloud copy: it accepts the game and its moves over HTTPS and stores them in a
Neon Postgres database.

The extension never sends engine output, evaluations, or commentary. It sends
only the board moves and the game metadata needed to identify the game.

## 1. Create the database

1. Create a project at [console.neon.tech](https://console.neon.tech).
2. Open **Connect** and copy the connection string for the database you want.
   The pooled `-pooler` host is fine.
3. Apply the schema from this folder:

   ```powershell
   cd deploy/api
   npm install
   $env:DATABASE_URL="postgresql://user:password@ep-....neon.tech/neondb?sslmode=require"
   npm run migrate
   ```

   On macOS/Linux use `DATABASE_URL="..." npm run migrate`.

   This creates the `games` and `moves` tables. It is safe to run again.

   GitHub Actions applies the same schema on push to `master` when
   `deploy/api/schema.sql` (or the migrate script) changes, and on
   **Actions → Migrate → Run workflow**. Store the Neon connection string
   as the `DATABASE_URL` repository secret.

## 2. Choose a token

The Worker accepts one bearer token. Generate a long random value and keep it
out of Git:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use the same value as `RECORDER_TOKEN` in Cloudflare and as the **API token**
in the extension popup. If it leaks, rotate it with `wrangler secret put` and
paste the new value into the popup.

## 3. Deploy the Worker

```sh
cd deploy/api
npm install
npx wrangler login
npx wrangler secret put DATABASE_URL
npx wrangler secret put RECORDER_TOKEN
npm run deploy
```

Wrangler prints the deployed URL, for example
`https://stockfish-recorder.<account>.workers.dev`.

For local development, copy `.dev.vars.example` to `.dev.vars`, fill both
values, and run `npm run dev`. `.dev.vars` is ignored by Git.

## 4. Connect the extension

1. Open the extension popup.
2. Under **Cloud sync**, paste the Worker URL and the token.
3. Click **Save cloud settings** and allow the endpoint host when Chrome asks.
4. Play a game, or press **Sync now**. The recent-games list shows whether each
   game is local, waiting, synced, or failed.

The token is stored in `chrome.storage.local` on this browser profile. It is
sent only to the endpoint you saved.

## API

All routes except `GET /api/health` require:

```http
Authorization: Bearer <RECORDER_TOKEN>
```

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness and whether secrets are configured |
| `POST` | `/api/games` | Upsert a game and append new moves |
| `GET` | `/api/games?limit=50` | List recent games, newest first |
| `GET` | `/api/games/:id` | Read one game and all of its moves |
| `DELETE` | `/api/games/:id` | Delete a game and its moves |

`POST /api/games` body:

```json
{
  "game": {
    "id": "9f0d5f52-2a5a-4d6e-9d38-0f3a6e8b7c11",
    "site": "chess-com",
    "siteName": "Chess.com",
    "url": "https://www.chess.com/game/live/123",
    "gameKey": "www.chess.com/game/live/123",
    "username": "you",
    "players": ["you", "opponent"],
    "white": "you",
    "black": "opponent",
    "myColor": "w",
    "role": "player",
    "result": "1-0",
    "status": "finished",
    "startFen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "finalFen": "8/8/8/8/8/8/8/4K2k w - - 0 40",
    "partial": false,
    "truncated": false,
    "moveCount": 78,
    "startedAt": 1760000000000,
    "endedAt": 1760000900000
  },
  "moves": [
    { "ply": 1, "san": "e4", "uci": "e2e4", "fen": "...", "at": 1760000010000 }
  ]
}
```

The extension sends only moves after the last confirmed `uploadedPly`, so
retries stay small. The Worker upserts the game by `id` and ignores moves whose
`(game_id, ply)` already exists, which makes duplicate deliveries harmless.

## Schema notes

- `games.id` is the extension's UUID, so the same game can be retried.
- `moves` has a composite primary key `(game_id, ply)`.
- `games.move_count` uses `GREATEST` on update, so a late partial upload cannot
  shrink a finished game.
- Deleting a game cascades to its moves.
- The Worker connects with the database role in `DATABASE_URL`. Use a role that
  can only read and write these tables if you add more services later.
