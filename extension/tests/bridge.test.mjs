import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bridgeSnapshot, normalizeAccess, normalizeOrigin, originAllowed } from '../dist/bridge.js';

const board = {
  placement: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
  fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
  orientation: 'w',
  host: 'www.chess.com',
  adapter: 'Chess.com',
};
const analysis = { san: 'c5', evalText: '+0.3', sentence: 'Black plays c5.', lines: [{ san: 'c5' }] };

test('only the analysis board origins are eligible, including a configured https origin', () => {
  assert.equal(originAllowed('http://localhost:8080'), true);
  assert.equal(originAllowed('http://127.0.0.1:8080'), true);
  assert.equal(originAllowed('https://stockfish.humza.website'), true);
  assert.equal(originAllowed('https://evil.example'), false);
  assert.equal(originAllowed('http://stockfish.humza.website'), false);
  assert.equal(originAllowed('https://chess.com'), false);
  assert.equal(normalizeOrigin('javascript:alert(1)'), null);
  assert.equal(originAllowed('https://study.example', ['https://study.example']), true);
  const access = normalizeAccess({
    origins: ['http://localhost:8080', 'https://evil.example', 'https://study.example'],
    extras: ['https://study.example', 'not a url'],
    pending: 'https://study.example/path',
  });
  assert.deepEqual(access.origins, ['http://localhost:8080', 'https://study.example']);
  assert.deepEqual(access.extras, ['https://study.example']);
  assert.equal(access.pending, 'https://study.example');
});

test('a finished review is shared, including when a page override is set', () => {
  const view = bridgeSnapshot({
    ctx: {
      url: 'https://www.chess.com/game/live/188204790114',
      username: null,
      players: ['Hikaru', 'Carnivoras'],
      gameOver: true,
      result: '1-0',
      loggedOut: true,
      hasBoard: true,
      moves: ['d4', 'd5'],
    },
    board,
    analysis,
    overrides: { page: 'review' },
  });
  assert.equal(view.blocked, false);
  assert.equal(view.kind, 'finished');
  assert.equal(view.status, 'Finished review');
  assert.equal(view.placement, board.placement);
  assert.deepEqual(view.players, ['Hikaru', 'Carnivoras']);
  assert.deepEqual(view.moves, ['d4', 'd5']);
  assert.equal(view.result, '1-0');
  assert.equal(view.showEngine, true);
  assert.equal(view.analysis.san, 'c5');
});

test('no override combination relays an own ongoing game across the bridge', () => {
  const pages = ['auto', 'spectating', 'broadcast', 'analysis', 'review', 'off'];
  const positions = ['auto', 'fen', 'pgn', 'freeze'];
  const analyses = ['auto', 'pause', 'freeze', 'demand'];
  const contexts = [
    {
      url: 'https://www.chess.com/play/online',
      username: 'Nora',
      players: ['Nora', 'Magnus'],
      gameOver: false,
      hasBoard: true,
      moves: ['e4', 'e5'],
    },
    {
      url: 'https://www.chess.com/game/daily/9',
      username: 'Nora',
      players: ['Magnus', 'Nora'],
      gameOver: null,
      hasBoard: true,
      moves: ['d4'],
    },
  ];
  for (const ctx of contexts) {
    for (const page of pages) {
      for (const position of positions) {
        for (const analysisMode of analyses) {
          const view = bridgeSnapshot({
            ctx,
            board,
            analysis,
            overrides: { page, position, analysis: analysisMode, fenText: board.fen, pgnText: '1. e4 e5' },
          });
          assert.equal(view.blocked, true, `${page}/${position}/${analysisMode}`);
          assert.equal(view.showEngine, false);
          assert.equal(view.fen, null);
          assert.equal(view.placement, null);
          assert.equal(view.moves, null);
          assert.equal(view.players, null);
          assert.equal(view.analysis, null);
          assert.equal(view.overrideIgnored, ctx.gameOver === false ? 'own-game-ongoing' : 'own-game-unsure');
        }
      }
    }
  }
});

test('a puzzle and an unclear page are not forwarded for the web app to analyse', () => {
  const puzzle = bridgeSnapshot({
    ctx: { url: 'https://www.chess.com/puzzles/1', puzzleUi: true, hasBoard: true, players: ['Nora', 'Magnus'], username: 'Nora' },
    board,
    analysis,
    overrides: { page: 'analysis' },
  });
  assert.equal(puzzle.blocked, true);
  assert.equal(puzzle.placement, null);
  const unsure = bridgeSnapshot({
    ctx: { url: 'https://www.chess.com/play/online', hasBoard: true, gameOver: false },
    board,
    analysis,
    overrides: { page: 'spectating' },
  });
  assert.equal(unsure.blocked, false, 'an unsure page can be forced on when it is not your game');
  assert.equal(unsure.placement, board.placement);
});
