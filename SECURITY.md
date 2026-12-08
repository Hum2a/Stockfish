# Security policy

## Supported versions

Security fixes land on the default branch, `master`. There are no older release branches. The extension manifest version in source is the version to build from. The committed `extension/release/stockfish-analysis-board-1.4.0.zip` is an older package; build from current source rather than treating that zip as a supported release.

| Version | Supported |
| --- | --- |
| `master` | Yes |
| Older packaged zips | No |

## Reporting a vulnerability

Please report vulnerabilities privately. Use a [GitHub security advisory](https://github.com/Hum2a/Stockfish/security/advisories/new) on this repository so the report is not public while it is being read.

Include what you found, the component (`web-app`, `extension`, or `deploy/api`), and a way to reproduce it that does not require a real password or token. If you must include a connection string, redact the password.

Do not open a public GitHub issue for a vulnerability, and do not post tokens, `.env` contents, or Neon credentials in an issue or pull request.

Humza Butt ([@Hum2a](https://github.com/Hum2a)) maintains this repository and will acknowledge a report as soon as it has been read. There is no bug-bounty programme.

## Scope

In scope:

- The local server serving files outside `web-app/`, or binding in a way the documentation does not describe
- The extension reading tabs or origins the user did not grant
- The analysis bridge sending a position from the user’s own ongoing game
- The recorder Worker accepting requests without the bearer token, or storing data beyond the documented game and move fields
- Secrets committed to the tree, or example files that contain real credentials

Out of scope:

- Stockfish’s playing strength, or a request to show engine moves during your own game. That silence is intentional. See [docs/fair-play.md](docs/fair-play.md).
- Chess.com, Neon, or Cloudflare account security
- The upstream Stockfish engine, which has its own project

The recorder token and database URL are yours. Rotate a leaked token with `npx wrangler secret put RECORDER_TOKEN` and paste the new value into the extension popup.
