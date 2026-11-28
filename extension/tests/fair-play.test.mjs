import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyChessPage, decideFairPlay, planTick, releaseForContext, toPublicUpdate, userIsPlayer,
} from '../src/fair-play.js';

const live = 'https://www.chess.com/game/live/555';
const daily = 'https://www.chess.com/game/daily/555';
const leaked = {
  sentence: 'The best move is Nf3', san: 'Nf3', uci: 'g1f3', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  evalText: '+1.3', lines: [{ san: 'Nf3' }], arrow: { from: 'g1', to: 'f3' }, mistakes: [{ san: 'Qh5' }],
};

function assertHidden(update) {
  assert.equal(update.showEngine, false);
  for (const key of ['sentence', 'san', 'uci', 'fen', 'evalText', 'lines', 'arrow', 'mistakes', 'pv']) {
    assert.equal(update[key], null, key);
  }
}

test('page classification stays narrow', () => {
  assert.equal(classifyChessPage('https://www.chess.com/analysis'), 'analysis');
  assert.equal(classifyChessPage('https://www.chess.com/analysis/game/live/1'), 'analysis');
  assert.equal(classifyChessPage('https://www.chess.com/events/candidates'), 'broadcast');
  assert.equal(classifyChessPage('https://chess.com/play/tv'), 'broadcast');
  assert.equal(classifyChessPage('https://www.chess.com/tv'), 'broadcast');
  assert.equal(classifyChessPage('https://www.chess.com/es/tv'), 'broadcast');
  assert.equal(classifyChessPage('https://www.chess.com/fr/analysis'), 'analysis');
  assert.equal(classifyChessPage(live), 'live');
  assert.equal(classifyChessPage('https://www.chess.com/games/view/249648'), 'live');
  assert.equal(classifyChessPage('https://www.chess.com/games/view'), 'live');
  assert.equal(classifyChessPage('https://www.chess.com/games/viewer'), 'other');
  assert.equal(classifyChessPage('https://www.chess.com/play/online'), 'live');
  assert.equal(classifyChessPage(daily), 'daily');
  assert.equal(classifyChessPage('https://www.chess.com/play/computer'), 'computer');
  assert.equal(classifyChessPage('https://www.chess.com/puzzles/rush'), 'puzzle');
  assert.equal(classifyChessPage('https://www.chess.com/news'), 'other');
  assert.equal(classifyChessPage('https://lichess.org/abc'), 'external');
  assert.equal(classifyChessPage('not a url'), 'unknown');
});

test('a logged-in player is detected case-insensitively, and missing names are unknown', () => {
  assert.equal(userIsPlayer('Nora', ['nora', 'Magnus']), true);
  assert.equal(userIsPlayer('@Nora', ['Nora', 'Magnus']), true);
  assert.equal(userIsPlayer('Nora', ['Magnus', 'Hikaru']), false);
  assert.equal(userIsPlayer(null, ['Magnus', 'Hikaru']), null);
  assert.equal(userIsPlayer('Nora', []), null);
  assert.equal(userIsPlayer('Guest', ['Guest', 'Magnus']), null);
});

test('your own live or daily game produces no engine output and does not compute', () => {
  for (const url of [live, daily, 'https://www.chess.com/play/online']) {
    const ctx = { url, username: 'Nora', players: ['Magnus', 'Nora'], gameOver: false };
    const plan = planTick({ delayMs: 30000, gameEndedAt: 1, fen: null, observedAt: 0 }, { ctx, fen: leaked.fen, now: 10_000_000 });
    assert.equal(plan.action, 'stop', url);
    assert.equal(plan.release.compute, false);
    assert.equal(plan.release.release, false);
    assert.equal(plan.gameEndedAt, null);
    assertHidden(toPublicUpdate(plan.release, leaked));
  }
});

test('an unfinished own game with an unknown result stays off', () => {
  const ctx = { url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: null };
  const plan = planTick({ delayMs: 0 }, { ctx, fen: leaked.fen, now: 50 });
  assert.equal(plan.action, 'stop');
  assert.equal(decideFairPlay(ctx).reason, 'own-game-unsure');
  assertHidden(toPublicUpdate(plan.release, leaked));
});

test('missing username or player names default off on a game page', () => {
  const noUser = planTick({}, { ctx: { url: live, username: null, players: ['Magnus', 'Hikaru'], gameOver: false }, fen: leaked.fen, now: 1 });
  const noPlayers = planTick({}, { ctx: { url: live, username: 'Nora', players: [], gameOver: false }, fen: leaked.fen, now: 1 });
  assert.equal(noUser.action, 'stop');
  assert.equal(noPlayers.action, 'stop');
  assert.equal(noUser.release.reason, 'unsure-players');
});

test('spectating, broadcasts, and the analysis board may analyse', () => {
  const spectate = planTick({ delayMs: 0 }, {
    ctx: { url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: false },
    fen: leaked.fen,
    now: 20,
  });
  assert.equal(spectate.action, 'analyse');
  assert.equal(spectate.release.release, true);
  assert.equal(spectate.release.reason, 'spectating');

  const broadcast = decideFairPlay({ url: 'https://www.chess.com/events/candidates', username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: false });
  assert.equal(broadcast.mode, 'allow');
  assert.equal(broadcast.reason, 'broadcast');

  const analysis = decideFairPlay({ url: 'https://www.chess.com/analysis', username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false });
  assert.equal(analysis.reason, 'analysis-board');
  assert.equal(analysis.compute, true);

  const finished = decideFairPlay({ url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: true });
  assert.equal(finished.reason, 'finished-game');
});

test('a spectating label never overrides your own ongoing game', () => {
  const ctx = { url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false, spectating: true, loggedOut: false };
  const plan = planTick({ delayMs: 0 }, { ctx, fen: leaked.fen, now: 10 });
  assert.equal(plan.action, 'stop');
  assert.equal(plan.release.compute, false);
  assertHidden(toPublicUpdate(plan.release, leaked));
});

test('logged-out broadcast may run, and a live game without a spectating label stays off', () => {
  const tv = decideFairPlay({ url: 'https://www.chess.com/tv', username: null, players: [], gameOver: null, loggedOut: true });
  assert.equal(tv.reason, 'broadcast');
  assert.equal(tv.compute, true);
  const guest = decideFairPlay({ url: live, username: null, players: ['Magnus', 'Hikaru'], gameOver: false, loggedOut: true });
  assert.equal(guest.reason, 'unsure-players');
  assert.equal(guest.compute, false);
  const watching = decideFairPlay({ url: live, username: null, players: ['Magnus', 'Hikaru'], gameOver: false, spectating: true });
  assert.deepEqual(watching, { mode: 'allow', reason: 'spectating', compute: true });
  const puzzleOnAnalysis = decideFairPlay({ url: 'https://www.chess.com/analysis', puzzleUi: true });
  assert.deepEqual(puzzleOnAnalysis, { mode: 'block', reason: 'puzzle', compute: false });
  const finished = decideFairPlay({ url: live, username: null, players: ['Magnus', 'Hikaru'], gameOver: true, loggedOut: true });
  assert.equal(finished.reason, 'finished-game');
});

test('a page with no board is a non-game and stays off', () => {
  assert.deepEqual(decideFairPlay({ url: 'https://www.chess.com/news', hasBoard: false }), { mode: 'block', reason: 'non-game', compute: false });
  assert.deepEqual(decideFairPlay({ url: 'https://www.chess.com/news' }), { mode: 'block', reason: 'unsure-page', compute: false });
});

test('a broadcast or computer game you are playing is blocked until it ends', () => {
  const event = { url: 'https://www.chess.com/tv', username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false };
  assert.equal(decideFairPlay(event).reason, 'own-game-ongoing');
  const computer = { url: 'https://www.chess.com/play/computer', username: 'Nora', players: ['Nora', 'Martin'], gameOver: false };
  assert.equal(planTick({}, { ctx: computer, fen: leaked.fen, now: 5 }).action, 'stop');
  assert.equal(decideFairPlay({ url: 'https://www.chess.com/puzzles', username: 'Nora', players: [] }).reason, 'puzzle');
  assert.equal(decideFairPlay({ url: 'https://www.chess.com/news' }).reason, 'unsure-page');
});

test('stream delay never releases your own game before it ends', () => {
  const playing = { url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false };
  const held = releaseForContext(playing, { now: 50_000, delayMs: 0, observedAt: 0, gameEndedAt: 1 });
  assert.equal(held.compute, false);
  assert.equal(held.release, false);

  const over = { ...playing, gameOver: true };
  const tooSoon = planTick({ delayMs: 10_000, gameEndedAt: 1_000 }, { ctx: over, fen: leaked.fen, now: 5_000 });
  assert.equal(tooSoon.action, 'recap');
  assert.equal(tooSoon.release.compute, true);
  assert.equal(tooSoon.release.release, false);
  assert.equal(tooSoon.release.reason, 'stream-delay-after-end');
  assertHidden(toPublicUpdate(tooSoon.release, leaked));

  const ready = planTick({ delayMs: 10_000, gameEndedAt: 1_000 }, { ctx: over, fen: leaked.fen, now: 11_000 });
  assert.equal(ready.release.release, true);
  assert.equal(ready.release.reason, 'own-game-finished');
  const shown = toPublicUpdate(ready.release, { ...leaked, mode: 'recap', kind: 'recap' });
  assert.equal(shown.showEngine, true);
  assert.equal(shown.san, 'Nf3');
  assert.equal(shown.sentence, 'The best move is Nf3');
});

test('a spectator delay holds the overlay without pretending the user is playing', () => {
  const ctx = { url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: false };
  const first = planTick({ delayMs: 5_000, fen: null }, { ctx, fen: leaked.fen, now: 10_000 });
  assert.equal(first.action, 'analyse');
  assert.equal(first.release.compute, true);
  assert.equal(first.release.release, false);
  assertHidden(toPublicUpdate(first.release, leaked));
  const later = planTick({ delayMs: 5_000, fen: leaked.fen, observedAt: 10_000 }, { ctx, fen: leaked.fen, now: 15_000 });
  assert.equal(later.action, 'keep');
  assert.equal(later.release.release, true);
});

test('an external study board is allowed, and a released update keeps SAN', () => {
  const plan = planTick({ delayMs: 0 }, { ctx: { url: 'https://lichess.org/broadcast' }, fen: leaked.fen, now: 3 });
  assert.equal(plan.release.reason, 'external-board');
  const update = toPublicUpdate(plan.release, leaked);
  assert.equal(update.showEngine, true);
  assert.equal(update.sentence, 'The best move is Nf3');
  assert.equal(update.evalText, '+1.3');
});
