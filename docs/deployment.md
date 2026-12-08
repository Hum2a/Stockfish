# Deployment

Two deploys exist, and they are independent. The website is a static build on Cloudflare. The recorder is a separate Worker plus a Neon database. You can run the studio and the extension with neither.

Both require an account you control. `npm run setup` does not log in and does not deploy. The checked-in website config targets the original project’s domain, `stockfish.humza.website`. If you fork the repository, change that domain and the Worker name to something on your own Cloudflare account before you deploy. Do not point a fork at the existing hostname.

## Website

Prerequisites: Node.js 22+, a Cloudflare account, and the deploy tools.

```sh
npm run setup -- --with-deploy
npm run deploy:check
npm run deploy
```

What that does:

1. `web-app/scripts/build-site.mjs` writes `web-app/dist`.
2. The `cf` CLI (pinned in `deploy/package-lock.json` with Wrangler) publishes those files as static assets.
3. `deploy/cloudflare.config.ts` sets the Worker name `stockfish`, a compatibility date, observability, and `domains: ["stockfish.humza.website"]`.
4. `deploy/wrangler.config.ts` sets `assetsDirectory` to `../web-app/dist`.

The live site, when this config is what is deployed, is <https://stockfish.humza.website/>. It serves the analysis board only. It does not run the recorder and it does not hold API keys. Games and preferences stay in the visitor’s browser.

`deploy/.cloudflare/` is a local cache. It is gitignored and recreated by the deploy commands.

`npm run deploy:check` is the same build with a dry run.

## Recorder API

Follow [deploy/api/README.md](../deploy/api/README.md) for the click-by-click path. In short:

1. Create a Neon project and copy a connection string. Keep it out of Git.
2. Apply `deploy/api/schema.sql` with `npm run api:migrate` and `DATABASE_URL` set in the environment for that command.
3. Generate a long random `RECORDER_TOKEN`.
4. From `deploy/api`, `npx wrangler login`, then `npx wrangler secret put DATABASE_URL` and `npx wrangler secret put RECORDER_TOKEN`. Use the pooled Neon host for the Worker secret.
5. `npm run api:deploy`. Wrangler prints a `*.workers.dev` URL. The Worker name in `deploy/api/wrangler.toml` is `stockfish-recorder`.
6. Paste that URL and the same token into the extension popup under **Cloud sync**.

`npm run api:check` dry-runs the Worker deploy. Local development uses `deploy/api/.dev.vars`, copied from `.dev.vars.example`. That file is gitignored.

The Worker’s routes:

| Method | Route | Auth |
| --- | --- | --- |
| `GET` | `/api/health` | none |
| `POST` | `/api/games` | bearer token |
| `GET` | `/api/games?limit=50` | bearer token |
| `GET` | `/api/games/:id` | bearer token |
| `DELETE` | `/api/games/:id` | bearer token |

The extension uploads moves and game metadata only. It does not upload evaluations or commentary. Retries are safe: the game id is the primary key, and moves use `(game_id, ply)`.

## What not to commit

- Filled-in `.env` or `.dev.vars`
- Cloudflare API tokens, Neon passwords, or `RECORDER_TOKEN`
- `deploy/.cloudflare/` and `node_modules/`

Placeholder names and dummy URLs belong in `.env.example` and `deploy/api/.dev.vars.example` only.
