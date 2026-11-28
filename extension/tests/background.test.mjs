import { test } from 'node:test';
import assert from 'node:assert/strict';

const listeners = {};
const opened = [];
const stored = {};
const local = {};
let reads = 0;
globalThis.chrome = {
  runtime: {
    id: 'id', getManifest: () => ({ version: '1.1.0' }),
    onInstalled: { addListener: (f) => { listeners.installed = f; } },
    onMessage: { addListener: (f) => { listeners.message = f; } },
    getURL: (p) => `chrome-extension://id/${p}`,
  },
  contextMenus: { create: () => {}, onClicked: { addListener: (f) => { listeners.menu = f; } } },
  tabs: {
    create: async ({ url }) => { opened.push(url); return { id: 99 }; },
    onRemoved: { addListener: (f) => { listeners.removed = f; } },
    query: async () => [
      { id: 7, windowId: 1, active: true, title: 'Chess TV', url: 'https://www.chess.com/tv', status: 'complete' },
      { id: 8, windowId: 1, active: false, title: 'Mail', url: 'https://mail.example/inbox', status: 'complete' },
    ],
    get: async (id) => ({ id, windowId: 1, url: id === 8 ? 'https://mail.example/inbox' : 'https://www.chess.com/game/live/1' }),
  },
  windows: { getAll: async () => [{ id: 1, focused: true }] },
  alarms: { create() {}, clear() {}, onAlarm: { addListener() {} } },
  scripting: { executeScript: async ({ target, args, func }) => {
    reads++;
    if (func?.name === 'collectPlayContext') {
      if (target.tabId === 77) {
        return [{ result: { top: true, username: 'Nora', players: ['Nora', 'Magnus'], gameOver: false, href: 'https://www.chess.com/play/online', hasBoard: true, moves: ['e4', 'c5'], loggedOut: false } }];
      }
      return [{ result: { top: true, username: 'Nora', players: ['Magnus', 'Hikaru'], gameOver: true, result: '1-0', href: 'https://www.chess.com/game/live/1', hasBoard: true, moves: ['e4', 'e5'], loggedOut: false } }];
    }
    if (target.tabId === 42) {
      return [
        { result: { error: 'No supported board found.', boardCount: 0 } },
        { result: { boardCount: 1, host: 'www.chess.com', placement: '4k3/8/8/8/8/8/8/4K3', allFrames: target.allFrames, source: target.tabId, index: args[0] } },
      ];
    }
    if (target.tabId === 77) {
      return [{ result: { boardCount: 1, host: 'www.chess.com', placement: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', source: 77, index: args[0] } }];
    }
    return [{ result: { boardCount: 2, host: 'www.chess.com', source: target.tabId, index: args[0] } }];
  } },
  storage: {
    session: {
      get: async (key) => key === null ? { ...stored } : { [key]: stored[key] },
      set: async (values) => { Object.assign(stored, values); },
      remove: async (keys) => { for (const key of Array.isArray(keys) ? keys : [keys]) delete stored[key]; },
    },
    local: {
      get: async (key) => (typeof key === 'string' ? { [key]: local[key] } : { ...local }),
      set: async (values) => { Object.assign(local, values); },
    },
  },
};
const { handleTrackerMessage, handleCommentaryMessage, handleBridgeMessage, handleRecorderMessage, inspectBoard, tabIsGrantedChess } = await import('../dist/background.js');
const { noteTabUrl } = await import('../dist/recorder-service.js');
const { normalizeOverrides } = await import('../dist/overrides.js');
const popup = { id: 'id', url: 'chrome-extension://id/popup.html' };

test('selected FEN and PGN text open the board, including the requested chess sites', () => {
  opened.length = 0;
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  listeners.menu({ menuItemId: 'analyse-selection', pageUrl: 'https://www.chess.com/analysis', selectionText: fen });
  listeners.menu({ menuItemId: 'analyse-selection', pageUrl: 'https://example.org/article', selectionText: '1. e4 e5 2. Nf3' });
  assert.equal(opened[0], `chrome-extension://id/analysis.html?fen=${encodeURIComponent(fen)}`);
  assert.equal(opened[1], `chrome-extension://id/analysis.html?pgn=${encodeURIComponent('1. e4 e5 2. Nf3')}`);
});
test('only the popup can choose a source; invalid source IDs never execute scripts', async () => {
  const before = reads;
  await assert.rejects(handleTrackerMessage({ type: 'tracker-start', tabId: 7 }, { id: 'id', tab: { id: 20 }, url: 'https://stockfish.humza.website/' }), /toolbar/);
  await assert.rejects(inspectBoard('7'), /Invalid/);
  await assert.rejects(inspectBoard(7, -1), /Invalid/);
  assert.equal(reads, before);
});
test('website sessions bind to their viewer; Stop revokes access immediately', async () => {
  await handleTrackerMessage({ type: 'tracker-start', tabId: 7, boardIndex: 1, destination: 'website' }, popup);
  const url = new URL(opened.at(-1));
  assert.equal(url.origin, 'https://stockfish.humza.website');
  const session = new URLSearchParams(url.hash.slice(1)).get('follow');
  const message = { type: 'tracker-read', session };
  await assert.rejects(handleTrackerMessage(message, { tab: { id: 100 } }), /ended/);
  const result = await handleTrackerMessage(message, { tab: { id: 99 } });
  assert.equal(result.source, 7); assert.equal(result.index, 1);
  await handleTrackerMessage({ type: 'tracker-stop', session }, { tab: { id: 99 } });
  await assert.rejects(handleTrackerMessage(message, { tab: { id: 99 } }), /ended/);
});
test('board reads search nested frames, not only the top page', async () => {
  const result = await inspectBoard(42, 0);
  assert.equal(result.allFrames, true);
  assert.equal(result.placement, '4k3/8/8/8/8/8/8/4K3');
});
test('only the https hosts in the manifest skip the extra permission prompt', () => {
  assert.equal(tabIsGrantedChess('https://www.chess.com/tv'), true);
  assert.equal(tabIsGrantedChess('https://chess.com/analysis'), true);
  assert.equal(tabIsGrantedChess('https://live.chess.com/tv'), false);
  assert.equal(tabIsGrantedChess('http://www.chess.com/tv'), false);
  assert.equal(tabIsGrantedChess('https://www.chess.com.evil.test/tv'), false);
});
test('commentary overrides are stored and normalized', async () => {
  const saved = await handleCommentaryMessage({
    type: 'commentary-settings',
    overrides: { page: 'broadcast', relay: 'off', delay: 'custom', delaySec: 15, follow: 'window', limit: 'depth', limitValue: 18 },
  }, popup);
  assert.equal(saved.overrides.page, 'broadcast');
  assert.equal(saved.overrides.relay, 'off');
  assert.equal(saved.overrides.follow, 'window');
  assert.deepEqual(normalizeOverrides(local.commentaryOverrides), saved.overrides);
  assert.equal(saved.overrides.page, 'broadcast');
  const reset = await handleCommentaryMessage({ type: 'commentary-settings', overrides: {} }, popup);
  assert.equal(reset.overrides.page, 'auto');
  assert.equal(reset.overrides.relay, 'auto');
  assert.equal(local.commentaryOverrides.follow, 'auto');
});
test('a failed start does not leave commentary marked running', async () => {
  await assert.rejects(handleCommentaryMessage({ type: 'commentary-start', tabId: 4 }, popup));
  assert.equal(stored.commentaryTarget, undefined);
});
test('the analysis board needs an explicit allow, and an own ongoing game is not relayed', async () => {
  const site = { id: 'id', tab: { id: 5, url: 'http://localhost:8080/' } };
  const stranger = { id: 'id', tab: { id: 6, url: 'https://evil.example/' } };
  await assert.rejects(handleBridgeMessage({ type: 'bridge-tabs' }, stranger), /not allowed/);
  const pending = await handleBridgeMessage({ type: 'bridge-request-consent' }, site);
  assert.equal(pending.needsConsent, true);
  const before = await handleBridgeMessage({ type: 'bridge-tabs' }, site);
  assert.equal(before.needsConsent, true);
  await handleBridgeMessage({ type: 'bridge-allow' }, popup);
  const listed = await handleBridgeMessage({ type: 'bridge-tabs' }, site);
  assert.deepEqual(listed.tabs.map((tab) => tab.id), [7]);
  assert.equal(JSON.stringify(listed).includes('mail.example'), false);
  local.commentaryOverrides = { page: 'spectating', analysis: 'demand', position: 'fen', fenText: '8/8/8/8/8/8/k7/7K w - - 0 1' };
  await handleTrackerMessage({ type: 'tracker-start', tabId: 77, boardIndex: 0, destination: 'website' }, popup);
  const session = new URLSearchParams(new URL(opened.at(-1)).hash.slice(1)).get('follow');
  const leaked = await handleTrackerMessage({ type: 'tracker-read', session }, { tab: { id: 99 } });
  assert.equal(leaked.blocked, true);
  assert.equal(leaked.placement, null);
  assert.equal(leaked.fen, null);
  assert.equal(leaked.moves, null);
  assert.equal(leaked.overrideIgnored || leaked.reason, 'own-game-ongoing');
  delete local.commentaryOverrides;
});
test('extension pages can follow without sender.tab and sessions are stored outside worker memory', async () => {
  await handleTrackerMessage({ type: 'tracker-start', tabId: 8, boardIndex: 0 }, popup);
  const session = new URLSearchParams(new URL(opened.at(-1)).hash.slice(1)).get('follow');
  const result = await handleTrackerMessage({ type: 'tracker-read', session }, { id: 'id', url: opened.at(-1) });
  assert.equal(result.source, 8);
  assert.ok(stored[`tracker:${session}`]);
  await listeners.removed(8);
  assert.equal(stored[`tracker:${session}`], undefined);
});
test('recording controls are popup-only and settings are normalized', async () => {
  await assert.rejects(handleRecorderMessage({ type: 'recorder-status' }, { id: 'id', url: 'https://stockfish.humza.website/' }), /popup/);
  const saved = await handleRecorderMessage({
    type: 'recorder-settings',
    settings: { enabled: false, endpoint: 'http://evil.example', token: 'x'.repeat(300) },
  }, popup);
  assert.equal(saved.settings.enabled, false);
  assert.equal(saved.settings.endpoint, '');
  assert.equal(saved.settings.token.length, 200);
  const valid = await handleRecorderMessage({
    type: 'recorder-settings',
    settings: { enabled: true, endpoint: 'https://recorder.example/', token: ' secret ' },
  }, popup);
  assert.equal(valid.settings.endpoint, 'https://recorder.example');
  assert.equal(valid.settings.token, 'secret');
  await handleRecorderMessage({ type: 'recorder-settings', settings: { enabled: true, endpoint: '', token: '' } }, popup);
});
test('a chess app can be registered and removed from the popup', async () => {
  const added = await handleRecorderMessage({
    type: 'recorder-add-site',
    site: { origin: 'https://lichess.org', name: 'Lichess' },
  }, popup);
  assert.deepEqual(added.sites.custom.map((site) => site.id), ['site-lichess-org']);
  assert.ok(added.sites.builtin.some((site) => site.id === 'chess-com'));
  const removed = await handleRecorderMessage({ type: 'recorder-remove-site', id: 'site-lichess-org' }, popup);
  assert.equal(removed.sites.custom.length, 0);
});
test('a registered tab records its moves, stops, and can be exported', async () => {
  await assert.rejects(handleRecorderMessage({ type: 'recorder-start', tabId: 8 }, popup), /not a registered/);
  const started = await handleRecorderMessage({ type: 'recorder-start', tabId: 77 }, popup);
  assert.equal(started.recording, true);
  assert.equal(started.moveCount, 2);
  const live = await handleRecorderMessage({ type: 'recorder-status' }, popup);
  assert.equal(live.live.length, 1);
  assert.equal(live.live[0].moveCount, 2);
  const stopped = await handleRecorderMessage({ type: 'recorder-stop', tabId: 77 }, popup);
  assert.equal(stopped.ok, true);
  const after = await handleRecorderMessage({ type: 'recorder-status' }, popup);
  assert.equal(after.recent.length, 1);
  assert.equal(after.recent[0].moveCount, 2);
  const pgn = await handleRecorderMessage({ type: 'recorder-pgn', id: after.recent[0].id }, popup);
  assert.match(pgn.pgn, /1\. e4 c5/);
  const exported = await handleRecorderMessage({ type: 'recorder-export' }, popup);
  assert.equal(exported.games.length, 1);
  assert.equal(exported.games[0].moves.length, 2);
});
test('opening a registered chess app wakes the extension before a game starts', async () => {
  const before = reads;
  const response = await new Promise((resolve) => {
    const keep = listeners.message(
      { type: 'site-activity', href: 'https://www.chess.com/', hasBoard: false },
      { id: 'id', tab: { id: 7, url: 'https://www.chess.com/' } },
      resolve,
    );
    assert.equal(keep, true);
  });
  assert.equal(response.ok, true);
  assert.equal(response.reason, 'awake');
  assert.equal(response.recording, false);
  assert.equal(reads, before);
  assert.equal(stored.recorderState.kind, 'awake');
  assert.equal(stored.recorderState.site.id, 'chess-com');
  await noteTabUrl(7, 'https://mail.example/inbox');
  assert.equal(stored.recorderState.kind, 'idle');
  assert.equal(stored.recorderState.site, null);
  const quiet = await handleRecorderMessage({ type: 'recorder-start', tabId: 9 }, popup);
  assert.equal(quiet.recording, false);
  assert.equal(quiet.reason, 'awake');
  assert.equal(stored.recorderState.kind, 'awake');
});
