import { describe, expect, it } from 'vitest';
import {
  bestMoveSentence, buildLiveModel, buildRecapModel, demoLiveModel, fenForSnapshot, fenFromSanList,
  findKeyMistakes, formatCommentaryEval, plyLabel, positionsFromSans, sideToMoveFromClock,
} from '../src/commentary.js';
import { START_FEN, checkPosition, formatScore, pvToSan, whitePercent } from '../src/notation.js';

describe('commentary text', () => {
  it('reads an eval as pawns or mate in N', () => {
    expect(formatCommentaryEval({ type: 'cp', value: 130 })).toBe('+1.3');
    expect(formatCommentaryEval({ type: 'cp', value: -40 })).toBe('-0.4');
    expect(formatCommentaryEval({ type: 'cp', value: 0 })).toBe('0.0');
    expect(formatCommentaryEval({ type: 'mate', value: 3 })).toBe('mate in 3');
    expect(formatCommentaryEval({ type: 'mate', value: -2 })).toBe('mate in 2');
    expect(formatCommentaryEval(null)).toBe('');
    expect(bestMoveSentence('Nf3')).toBe('The best move is Nf3');
    expect(bestMoveSentence('O-O')).toBe('The best move is O-O');
    expect(bestMoveSentence('')).toBe('');
    expect(formatScore({ type: 'cp', value: 35 })).toBe('+0.35');
    expect(formatScore({ type: 'mate', value: -2 })).toBe('#-2');
    expect(whitePercent({ type: 'mate', value: 1 })).toBe(100);
  });

  it('builds the best-move card in SAN', () => {
    const model = demoLiveModel();
    expect(model.sentence).toBe('The best move is Nf3');
    expect(model.san).toBe('Nf3');
    expect(model.san).not.toBe('g1f3');
    expect(model.piece).toBe('wN');
    expect(model.pieceGlyph).toBe('♘');
    expect(model.evalText).toBe('+1.3');
    expect(model.arrow).toEqual({ from: 'g1', to: 'f3' });
    expect(model.pv).toBe('1. Nf3 d5 2. g3 c5');
    expect(model.lines[1]?.san).toBe('e4');
    expect(model.lines[1]?.evalText).toBe('+1.2');
    expect(model.lines[2]?.san).toBe('d4');
    expect(model.lines).toHaveLength(3);
    expect(pvToSan(START_FEN, ['g1f3', 'd7d5'], 2)).toBe('1. Nf3 d5');
  });

  it('names a promotion in SAN', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
    const model = buildLiveModel(fen, [{ multipv: 1, depth: 6, scoreType: 'mate', score: 1, pv: ['a7a8q'] }]);
    expect(model?.sentence).toBe('The best move is a8=Q');
    expect(model?.evalText).toBe('mate in 1');
    expect(model?.piece).toBe('wP');
    expect(model?.arrow.to).toBe('a8');
  });

  it('replays a move list and does not guess a broken one', () => {
    expect(fenFromSanList(['e4', 'e5', 'Nf3'])).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
    expect(fenFromSanList(['e4', 'e4'])).toBeNull();
    const fromMoves = fenForSnapshot({ placement: '8/8/8/8/8/8/8/8', moves: ['e4', 'e5', 'Nf3'], turn: 'w' });
    expect(fromMoves?.split(' ')[1]).toBe('b');
    expect(fromMoves).toMatch(/5N2/);
    expect(fenForSnapshot({ moves: ['e4', 'e4'], placement: '4k3/8/8/8/8/8/8/4K3', turn: 'w' }))
      .toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(fenForSnapshot({ placement: START_FEN.split(' ')[0] })).toBeNull();
    expect(checkPosition(START_FEN)).toBeNull();
  });

  it('reads the running clock from the side sitting on that edge', () => {
    expect(sideToMoveFromClock('w', 'bottom')).toBe('w');
    expect(sideToMoveFromClock('w', 'top')).toBe('b');
    expect(sideToMoveFromClock('b', 'bottom')).toBe('b');
    expect(sideToMoveFromClock('b', 'top')).toBe('w');
    expect(sideToMoveFromClock('w', null)).toBeNull();
  });

  it('lists the largest eval drops in SAN', () => {
    const found = findKeyMistakes([
      { ply: 5, san: 'Qh5', bestSan: 'Nf3', mover: 'w', label: '3. Qh5', evalBefore: { type: 'cp', value: 30 }, evalAfter: { type: 'cp', value: -180 } },
      { ply: 6, san: 'a6', bestSan: 'Nf6', mover: 'b', evalBefore: { type: 'cp', value: -180 }, evalAfter: { type: 'cp', value: -150 } },
      { ply: 7, san: 'a3', bestSan: 'd4', mover: 'w', evalBefore: { type: 'mate', value: 2 }, evalAfter: { type: 'cp', value: 40 } },
    ], { thresholdCp: 100, limit: 2 });
    expect(found).toHaveLength(2);
    expect(found[0]?.san).toBe('a3');
    expect(found[0]?.sentence).toBe('The best move was d4');
    expect(found[1]?.label).toBe('3. Qh5');
    expect(found[1]?.sentence).toBe('The best move was Nf3');
    expect(found[1]?.swingText).toBe('-2.1');
    expect(found.some((mistake) => mistake.san === 'a6')).toBe(false);

    const recap = buildRecapModel({ mistakes: found, finalModel: demoLiveModel() });
    expect(recap.mode).toBe('recap');
    expect(recap.mistakes).toHaveLength(2);
    expect(recap.sentence).toBe('The best move is Nf3');
  });

  it('keeps SAN labels and rejects an illegal game', () => {
    const positions = positionsFromSans(['e4', 'e5', 'Nf3']);
    expect(positions?.[0]?.label).toBe('1. e4');
    expect(plyLabel(2, 'e5')).toBe('1… e5');
    expect(positions?.[2]?.san).toBe('Nf3');
    expect(positions?.[2]?.mover).toBe('w');
    expect(positionsFromSans(['e4', 'e4'])).toBeNull();
    expect(buildLiveModel(START_FEN, [])).toBeNull();
  });
});
