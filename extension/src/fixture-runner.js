import { collectPlayContext, readBoard } from './board-reader.js';
import { detectPageState } from './page-state.js';

const name = new URLSearchParams(location.search).get('fixture');
const frame = document.getElementById('page');
const html = await (await fetch(chrome.runtime.getURL(`fixtures/${name}.html`))).text();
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
