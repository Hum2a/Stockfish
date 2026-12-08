/**
 * Fair-play intent for this package.
 *
 * Stockfish Chess Studio does not offer engine help while the logged-in
 * player is in their own ongoing game. This package is the engine and the
 * notation helpers only. It does not read a live chess site, and it does
 * not replace the guards in the studio extension.
 *
 * Hosts must not call `analyse` for a game the user is playing. Pass
 * `playingOwnGame: true` when that is the case; the search is refused.
 */
export const FAIR_PLAY_INTENT =
  'Use this engine for study, teaching, spectating, and reviewing finished games. Do not offer engine help for a live game the user is playing. This package does not connect to live chess sites and does not bypass the fair-play guards in Stockfish Chess Studio.';

export class OwnGameRefusedError extends Error {
  constructor() {
    super('Engine help is refused while the user is playing their own game.');
    this.name = 'OwnGameRefusedError';
  }
}
