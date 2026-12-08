import { describe, expect, it } from 'vitest';
import { splitEngineOutput } from '../src/engine.js';
import { parseBestMove, parseInfo } from '../src/parse.js';

describe('parseInfo', () => {
  it('reads score, multipv and pv, and skips bound and pv-less lines', () => {
    const info = parseInfo('info depth 12 seldepth 18 multipv 2 score cp -35 nodes 1000 nps 5000 pv e7e5 g1f3');
    expect(info).toMatchObject({
      depth: 12,
      seldepth: 18,
      multipv: 2,
      scoreType: 'cp',
      score: -35,
      nodes: 1000,
      nps: 5000,
      pv: ['e7e5', 'g1f3'],
    });
    expect(parseInfo('info depth 5 score mate 3 pv d1h5')).toMatchObject({ scoreType: 'mate', score: 3, pv: ['d1h5'] });
    expect(parseInfo('info depth 5 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfo('info depth 9 score cp 20 lowerbound pv e2e4')).toBeNull();
    expect(parseInfo('info depth 9 score cp 20 upperbound pv e2e4')).toBeNull();
    expect(parseInfo('bestmove e2e4')).toBeNull();
  });
});

describe('splitEngineOutput', () => {
  it('separates commands that arrive without a newline', () => {
    expect(splitEngineOutput('uciokuciokreadyok')).toEqual(['uciok', 'uciok', 'readyok']);
    expect(splitEngineOutput('info depth 1 score cp 10 pv e2e4\nbestmove e2e4')).toEqual([
      'info depth 1 score cp 10 pv e2e4',
      'bestmove e2e4',
    ]);
  });
});

describe('parseBestMove', () => {
  it('reads the move and an optional ponder move', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toEqual({ bestMove: 'e2e4', ponder: 'e7e5' });
    expect(parseBestMove('bestmove (none)')).toEqual({ bestMove: '(none)', ponder: null });
    expect(parseBestMove('info depth 1')).toBeNull();
  });
});
