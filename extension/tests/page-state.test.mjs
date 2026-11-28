import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyNavigation, detectPageState, pickTarget, sameWatchedPage, watchKey } from '../src/page-state.js';

const live = 'https://www.chess.com/game/live/555';

test('each page kind is named, and loading or an own ongoing game never computes', () => {
  const cases = [
    [{ url: 'https://www.chess.com/tv', loggedOut: true }, 'broadcast', true],
    [{ url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: false }, 'spectating', true],
    [{ url: 'https://www.chess.com/analysis' }, 'analysis', true],
    [{ url: live, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: true }, 'finished', true],
    [{ url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false }, 'own-ongoing', false],
    [{ url: live, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: true }, 'own-finished', true],
    [{ url: 'https://www.chess.com/puzzles/123' }, 'puzzle', false],
    [{ url: 'https://www.chess.com/news', hasBoard: false }, 'non-game', false],
    [{ url: live, username: null, players: [], gameOver: false }, 'unsure', false],
    [{ url: 'https://www.chess.com/analysis', loading: true }, 'unsure', false],
  ];
  for (const [ctx, kind, compute] of cases) {
    const state = detectPageState(ctx);
    assert.equal(state.kind, kind, JSON.stringify(ctx));
    assert.equal(state.decision.compute, compute, kind);
  }
});

test('a path change drops the position and a query change does not', () => {
  assert.equal(watchKey('https://www.chess.com/analysis?fen=abc#x'), watchKey('https://www.chess.com/analysis/'));
  assert.equal(sameWatchedPage('https://www.chess.com/game/live/1', 'https://www.chess.com/game/live/1?move=4'), true);
  const stayed = applyNavigation({ url: 'https://www.chess.com/analysis', fen: 'start' }, 'https://www.chess.com/analysis?color=black');
  assert.equal(stayed.reset, false);
  assert.equal(stayed.fen, 'start');
  const moved = applyNavigation({ url: 'https://www.chess.com/tv', fen: 'old', gameEndedAt: 5 }, 'https://www.chess.com/game/live/9');
  assert.equal(moved.reset, true);
  assert.equal(moved.fen, null);
  assert.equal(moved.gameEndedAt, null);
});

test('tab follow sticks to an id and window follow uses the focused tab', () => {
  const tabs = [
    { id: 1, windowId: 7, active: false, url: 'https://www.chess.com/tv' },
    { id: 2, windowId: 7, active: true, url: 'https://www.chess.com/analysis' },
    { id: 3, windowId: 8, active: true, url: 'https://www.chess.com/news' },
  ];
  assert.equal(pickTarget({ follow: 'tab', tabId: 1, windowId: 7, tabs }).id, 1);
  assert.equal(pickTarget({ follow: 'window', tabId: 1, windowId: 7, tabs }).id, 2);
  assert.equal(pickTarget({ follow: 'tab', tabId: 99, tabs }), null);
  assert.equal(pickTarget({ follow: 'window', windowId: 8, tabs }).url, 'https://www.chess.com/news');
});
