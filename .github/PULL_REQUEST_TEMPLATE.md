## Summary

<!-- What changed, and why. Link an issue if there is one. -->

## How to test

<!-- Commands you ran, and the browser path you clicked through. -->

- [ ] `npm test`
- [ ] Extension reloaded from `extension/dist`, if `extension/` or `web-app/` changed

## Fair play

<!-- Delete the line that does not apply. -->

- [ ] This change does not alter when the engine may run
- [ ] This change touches fair-play behaviour, and [docs/fair-play.md](https://github.com/Hum2a/Stockfish/blob/master/docs/fair-play.md) plus `extension/tests/fair-play.test.mjs` are updated. It still withholds engine output during the logged-in player’s own ongoing game.

## Checklist

- [ ] No secrets, `.env` values, or connection strings are included
- [ ] Documentation matches the behaviour, if the user-facing steps changed
