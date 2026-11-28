import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTick, toPublicUpdate } from '../src/fair-play.js';
import {
  normalizeOverrides, overridesAreAuto, planCommentary, presentEval, runtimeFrom,
} from '../dist/overrides.js';

const live = 'https://www.chess.com/game/live/555';
const daily = 'https://www.chess.com/game/daily/555';
const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const leaked = {
  sentence: 'The best move is Nf3', san: 'Nf3', uci: 'g1f3', fen: start,
  evalText: '+1.3', lines: [{ san: 'Nf3', score: { type: 'cp', value: 130 } }], arrow: { from: 'g1', to: 'f3' }, mistakes: [{ san: 'Qh5' }],
};

function assertHidden(update) {
  assert.equal(update.showEngine, false);
  for (const key of ['sentence', 'san', 'uci', 'piece', 'pieceGlyph', 'evalText', 'whitePercent', 'fen', 'orientation', 'arrow', 'lines', 'mistakes', 'depth', 'pv']) {
    assert.equal(update[key], null, key);
  }
}

test('defaults are auto and a reset object normalizes back to them', () => {
  const fresh = normalizeOverrides(null);
  assert.equal(overridesAreAuto(fresh), true);
  assert.equal(fresh.page, 'auto');
  assert.equal(fresh.relay, 'auto');
  assert.equal(runtimeFrom(fresh).relay, true);
  assert.equal(runtimeFrom(fresh).follow, 'tab');
  assert.equal(runtimeFrom(fresh).engine.depth, 12);
  assert.equal(runtimeFrom(fresh).engine.multipv, 3);
  const numeric = normalizeOverrides({ multipv: '4', threads: '2', hash: '64' });
  assert.equal(numeric.multipv, 4);
  assert.equal(numeric.threads, 2);
  assert.equal(numeric.hash, 64);
  assert.equal(runtimeFrom(numeric).engine.multipv, 4);
  assert.equal(runtimeFrom(numeric).engine.threads, 2);
  assert.equal(runtimeFrom(numeric).engine.hash, 64);
  const custom = normalizeOverrides({ page: 'off', relay: 'off', limit: 'movetime', limitValue: 500, card: 'hide', animate: 'off' });
  assert.equal(overridesAreAuto(custom), false);
  assert.equal(runtimeFrom(custom).relay, false);
  assert.equal(runtimeFrom(custom).inPage, false);
  assert.equal(runtimeFrom(custom).animate, false);
  assert.equal(runtimeFrom(custom).engine.movetime, 500);
  assert.deepEqual(normalizeOverrides({}), fresh);
});

test('auto commentary matches the fair-play plan', () => {
  const state = { delayMs: 0 };
  const input = { ctx: { url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: false }, fen: start, now: 10, orientation: 'b' };
  const planned = planTick({ ...state }, input);
  const overridden = planCommentary({ ...state }, input);
  assert.equal(overridden.action, planned.action);
  assert.equal(overridden.release.compute, planned.release.compute);
  assert.equal(overridden.release.reason, planned.release.reason);
  assert.equal(overridden.orientation, 'b');
  assert.equal(overridden.overrideIgnored, null);
});

test('an unsure page can be forced on, and auto still stays off', () => {
  const ctx = { url: live, username: null, players: ['Magnus', 'Hikaru'], gameOver: false };
  const auto = planCommentary({ delayMs: 0 }, { ctx, fen: start, now: 4 });
  assert.equal(auto.release.compute, false);
  assert.equal(auto.release.reason, 'unsure-players');
  const forced = planCommentary({ delayMs: 0 }, { ctx, fen: start, now: 4, overrides: { page: 'spectating' } });
  assert.equal(forced.action, 'analyse');
  assert.equal(forced.release.compute, true);
  assert.equal(forced.release.release, true);
  assert.equal(forced.overrideIgnored, null);
});

test('pasted FEN, PGN, side to move, and freeze replace the page position', () => {
  const ctx = { url: 'https://www.chess.com/analysis', gameOver: false };
  const pasted = planCommentary({}, {
    ctx, fen: start, now: 1,
    overrides: { position: 'fen', fenText: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', turn: 'b' },
  });
  assert.equal(pasted.fen, '4k3/8/8/8/8/8/8/4K3 b - - 0 1');
  assert.equal(pasted.release.compute, true);
  const fromPgn = planCommentary({}, {
    ctx, fen: start, now: 1,
    overrides: { position: 'pgn', pgnText: '[Event "test"]\n\n1. e4 e5' },
  });
  assert.equal(fromPgn.fen, 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
  assert.equal(fromPgn.release.compute, true);
  const state = {};
  const first = planCommentary(state, { ctx, fen: start, now: 1, overrides: { position: 'freeze' } });
  const second = planCommentary(state, {
    ctx, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', now: 2, overrides: { position: 'freeze' },
  });
  assert.equal(first.fen, start);
  assert.equal(second.fen, start);
  const bad = planCommentary({}, { ctx, fen: start, now: 1, overrides: { position: 'fen', fenText: 'not a fen' } });
  assert.equal(bad.release.compute, false);
  assert.equal(bad.release.reason, 'bad-position');
  assertHidden(toPublicUpdate(bad.release, leaked));
});

test('pause, freeze, and analyse-on-demand change when Stockfish runs', () => {
  const ctx = { url: 'https://www.chess.com/analysis' };
  const paused = planCommentary({ fen: start }, { ctx, fen: start, now: 2, overrides: { analysis: 'pause' } });
  assert.equal(paused.action, 'stop');
  assert.equal(paused.release.compute, false);
  assert.equal(paused.release.reason, 'paused');
  const waiting = planCommentary({}, { ctx, fen: start, now: 2, overrides: { analysis: 'demand' } });
  assert.equal(waiting.action, 'wait');
  assert.equal(waiting.release.compute, true);
  assert.equal(waiting.release.release, false);
  const asked = planCommentary({}, { ctx, fen: start, now: 3, analyseNow: true, overrides: { analysis: 'demand' } });
  assert.equal(asked.action, 'analyse');
  const state = { fen: start, searchingFen: start };
  const held = planCommentary(state, { ctx, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', now: 4, overrides: { analysis: 'freeze', turn: 'b' } });
  assert.equal(held.fen, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1');
  assert.equal(held.action, 'analyse');
});

test('eval perspective and centipawns are display-only', () => {
  const model = {
    fen: start.replace(' w ', ' b '),
    evalText: '+1.3',
    whitePercent: 60,
    lines: [{ san: 'Nf6', score: { type: 'cp', value: 130 }, evalText: '+1.3', whitePercent: 60 }],
  };
  const shown = presentEval(model, { evalPerspective: 'stm', evalFormat: 'cp' }, model.fen);
  assert.equal(shown.lines[0].evalText, '-130');
  assert.ok(shown.whitePercent < 50);
  assert.equal(model.lines[0].evalText, '+1.3');
});

test('no override combination analyses your own ongoing live or daily game', () => {
  const pages = ['auto', 'spectating', 'broadcast', 'analysis', 'review', 'off'];
  const analyses = ['auto', 'pause', 'freeze', 'demand'];
  const positions = ['auto', 'fen', 'pgn', 'freeze'];
  const recaps = ['auto', 'on', 'off'];
  const contexts = [
    { url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false },
    { url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: null },
    { url: daily, username: 'Nora', players: ['Magnus', 'Nora'], gameOver: false },
    { url: 'https://www.chess.com/play/online', username: 'Nora', players: ['Nora', 'Hikaru'], gameOver: false },
  ];
  for (const ctx of contexts) {
    for (const page of pages) {
      for (const analysis of analyses) {
        for (const position of positions) {
          for (const recap of recaps) {
            const plan = planCommentary({ delayMs: 0, fen: start, gameEndedAt: 1 }, {
              ctx,
              fen: start,
              now: 9,
              analyseNow: true,
              orientation: 'b',
              overrides: {
                page, analysis, position, recap,
                turn: 'b', orientation: 'b', follow: 'window', relay: 'on', card: 'show',
                limit: 'movetime', limitValue: 200, multipv: 5, threads: 8, hash: 512,
                evalPerspective: 'stm', evalFormat: 'cp', delay: 'custom', delaySec: 0,
                fenText: start, pgnText: '1. e4 e5',
              },
            });
            assert.equal(plan.action, 'stop', `${ctx.url} ${page}/${analysis}/${position}/${recap}`);
            assert.equal(plan.release.compute, false);
            assert.equal(plan.release.release, false);
            assert.equal(plan.fen, null);
            assert.ok(plan.overrideIgnored === 'own-game-ongoing' || plan.overrideIgnored === 'own-game-unsure');
            assertHidden(toPublicUpdate(plan.release, leaked));
          }
        }
      }
    }
  }
});
