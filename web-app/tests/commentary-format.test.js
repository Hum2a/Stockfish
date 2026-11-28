import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START_FEN } from '../chess-utils.js';
import {
  bestMoveSentence, buildLiveModel, demoLiveModel, fenForSnapshot, fenFromSanList,
  findKeyMistakes, formatCommentaryEval, plyLabel, positionsFromSans, sideToMoveFromClock,
} from '../commentary-format.js';

test('commentary eval reads as pawns or mate in N', () => {
  assert.equal(formatCommentaryEval({ type: 'cp', value: 130 }), '+1.3');
  assert.equal(formatCommentaryEval({ type: 'cp', value: -40 }), '-0.4');
  assert.equal(formatCommentaryEval({ type: 'cp', value: 0 }), '0.0');
  assert.equal(formatCommentaryEval({ type: 'mate', value: 3 }), 'mate in 3');
  assert.equal(formatCommentaryEval({ type: 'mate', value: -2 }), 'mate in 2');
  assert.equal(bestMoveSentence('Nf3'), 'The best move is Nf3');
  assert.equal(bestMoveSentence('O-O'), 'The best move is O-O');
});

test('the best-move card uses SAN, the moving piece, and the top alternatives', () => {
  const model = demoLiveModel();
  assert.equal(model.sentence, 'The best move is Nf3');
  assert.equal(model.san, 'Nf3');
  assert.notEqual(model.san, 'g1f3');
  assert.equal(model.piece, 'wN');
  assert.equal(model.pieceGlyph, '♘');
  assert.equal(model.evalText, '+1.3');
  assert.deepEqual(model.arrow, { from: 'g1', to: 'f3' });
  assert.equal(model.pv, '1. Nf3 d5 2. g3 c5');
  assert.equal(model.lines[1].san, 'e4');
  assert.equal(model.lines[1].evalText, '+1.2');
  assert.equal(model.lines[2].san, 'd4');
  assert.equal(model.lines.length, 3);
});

test('promotions name the SAN move and the pawn that moved', () => {
  const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
  const model = buildLiveModel(fen, [{ multipv: 1, depth: 6, scoreType: 'mate', score: 1, pv: ['a7a8q'] }]);
  assert.equal(model.sentence, 'The best move is a8=Q');
  assert.equal(model.evalText, 'mate in 1');
  assert.equal(model.piece, 'wP');
  assert.equal(model.arrow.to, 'a8');
});

test('move lists replay to a FEN, and a broken list is not guessed', () => {
  assert.equal(fenFromSanList(['e4', 'e5', 'Nf3']), 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
  assert.equal(fenFromSanList(['e4', 'e4']), null);
  const fromMoves = fenForSnapshot({ placement: '8/8/8/8/8/8/8/8', moves: ['e4', 'e5', 'Nf3'], turn: 'w' });
  assert.equal(fromMoves.split(' ')[1], 'b');
  assert.match(fromMoves, /5N2/);
  assert.equal(fenForSnapshot({ moves: ['e4', 'e4'], placement: '4k3/8/8/8/8/8/8/4K3', turn: 'w' }), '4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(fenForSnapshot({ placement: START_FEN.split(' ')[0] }), null);
});

test('the running clock is the side sitting on that edge of the board', () => {
  assert.equal(sideToMoveFromClock('w', 'bottom'), 'w');
  assert.equal(sideToMoveFromClock('w', 'top'), 'b');
  assert.equal(sideToMoveFromClock('b', 'bottom'), 'b');
  assert.equal(sideToMoveFromClock('b', 'top'), 'w');
  assert.equal(sideToMoveFromClock('w', null), null);
});

test('key mistakes are the largest eval drops, described in SAN', () => {
  const found = findKeyMistakes([
    { ply: 5, san: 'Qh5', bestSan: 'Nf3', mover: 'w', label: '3. Qh5', evalBefore: { type: 'cp', value: 30 }, evalAfter: { type: 'cp', value: -180 } },
    { ply: 6, san: 'a6', bestSan: 'Nf6', mover: 'b', evalBefore: { type: 'cp', value: -180 }, evalAfter: { type: 'cp', value: -150 } },
    { ply: 7, san: 'a3', bestSan: 'd4', mover: 'w', evalBefore: { type: 'mate', value: 2 }, evalAfter: { type: 'cp', value: 40 } },
  ], { thresholdCp: 100, limit: 2 });
  assert.equal(found.length, 2);
  assert.equal(found[0].san, 'a3');
  assert.equal(found[0].sentence, 'The best move was d4');
  assert.equal(found[1].label, '3. Qh5');
  assert.equal(found[1].sentence, 'The best move was Nf3');
  assert.equal(found[1].swingText, '-2.1');
  assert.equal(found.some((m) => m.san === 'a6'), false);
});

test('played moves keep SAN labels and reject an illegal game', () => {
  const positions = positionsFromSans(['e4', 'e5', 'Nf3']);
  assert.equal(positions[0].label, '1. e4');
  assert.equal(plyLabel(2, 'e5'), '1… e5');
  assert.equal(positions[2].san, 'Nf3');
  assert.equal(positions[2].mover, 'w');
  assert.equal(positionsFromSans(['e4', 'e4']), null);
});
