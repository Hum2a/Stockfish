import { collectPlayContext, readBoard } from './board-reader.js';
import { detectPageState } from './page-state.js';

const FIXTURES = new Set(['own-game-live', 'own-game-daily', 'guest-play', 'spectating-flipped', 'puzzle', 'non-game']);
const name = new URLSearchParams(location.search).get('fixture');
if (!FIXTURES.has(name)) throw new Error('Unknown fixture.');
const frame = document.getElementById('page');
const response = await fetch(chrome.runtime.getURL(`fixtures/${name}.html`));
if (!response.ok) throw new Error('Fixture did not load.');
const html = await response.text();
frame.srcdoc = html;
await new Promise((resolve, reject) => {
  frame.onload = () => resolve();
  frame.onerror = () => reject(new Error('Fixture did not load.'));
});
const doc = frame.contentDocument;
const play = collectPlayContext(doc);
const board = readBoard({ doc, boardIndex: 0 });
const state = detectPageState({
  url: play.href,
  username: play.username,
  players: play.players,
  gameOver: play.gameOver,
  loggedOut: play.loggedOut,
  spectating: play.spectating,
  puzzleUi: play.puzzleUi,
  hasBoard: play.hasBoard === true || Boolean(board.placement),
  loading: false,
});
const result = {
  fixture: name,
  source: 'fixture',
  play: {
    username: play.username,
    players: play.players,
    gameOver: play.gameOver,
    moves: play.moves,
    loggedOut: play.loggedOut,
    spectating: play.spectating,
    puzzleUi: play.puzzleUi,
    hasBoard: play.hasBoard,
    href: play.href,
  },
  board: {
    placement: board.placement || null,
    orientation: board.orientation || null,
    error: board.error || null,
  },
  state: { kind: state.kind, reason: state.decision.reason, compute: state.decision.compute, label: state.label },
};
document.getElementById('out').textContent = JSON.stringify(result);
document.documentElement.dataset.kind = state.kind;
document.documentElement.dataset.compute = String(state.decision.compute);
