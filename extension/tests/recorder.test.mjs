import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START_FEN } from '../dist/chess-utils.js';
import {
  applySnapshot, finalizeRecord, gameKeyFor, newRecord, pgnFromRecord,
  publicMoves, publicRecord, resultFromFen, summaryRecord, trimArchive,
} from '../dist/recorder.js';

const START = START_FEN.split(' ')[0];
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2';
const AFTER_NF3 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const FOOLS_MATE = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';

function snapshot(over = {}) {
  const board = {
    placement: START,
    fen: START_FEN,
    orientation: 'w',
    ...(over.board || {}),
  };
  return {
    url: 'https://www.chess.com/game/live/1',
    players: ['Magnus', 'Hikaru'],
    username: 'Hikaru',
    gameOver: false,
    moves: [],
    ...over,
    board,
  };
}

test('a game key ignores the query, hash, and trailing slash', () => {
  assert.equal(gameKeyFor('https://www.chess.com/game/live/1?x=1#m=2'), 'www.chess.com/game/live/1');
  assert.equal(gameKeyFor('https://www.chess.com/game/live/1/'), 'www.chess.com/game/live/1');
  assert.equal(gameKeyFor('https://www.chess.com'), 'www.chess.com/');
  assert.equal(gameKeyFor('chrome://extensions'), '');
  assert.equal(gameKeyFor('not a url'), '');
});

test('a new record names the player from the board orientation', () => {
  const record = newRecord(snapshot(), { now: 1000, site: { id: 'chess-com', name: 'Chess.com' } });
  assert.equal(record.white, 'Hikaru');
  assert.equal(record.black, 'Magnus');
  assert.equal(record.myColor, 'w');
  assert.equal(record.role, 'player');
  assert.equal(record.status, 'live');
  assert.equal(record.startFen, START_FEN);
  assert.equal(record.moveCount, 0);
  assert.equal(record.sync.pending, true);

  const spectating = newRecord(snapshot({ username: 'Nora' }), { now: 1000 });
  assert.equal(spectating.role, 'spectator');
  assert.equal(spectating.myColor, null);

  const flipped = newRecord(snapshot({ board: { orientation: 'b' } }), { now: 1000 });
  assert.equal(flipped.white, 'Magnus');
  assert.equal(flipped.black, 'Hikaru');
  assert.equal(flipped.myColor, 'b');
});

test('a move list becomes a durable move record without duplicates', () => {
  const first = applySnapshot(null, snapshot({ moves: ['e4', 'e5', 'Nf3'] }), { now: 2000 });
  assert.equal(first.events.started, true);
  assert.equal(first.changed, true);
  assert.equal(first.record.moves.length, 3);
  assert.deepEqual(first.record.moves.map((move) => move.san), ['e4', 'e5', 'Nf3']);
  assert.deepEqual(first.record.moves.map((move) => move.ply), [1, 2, 3]);
  assert.equal(first.record.moves[0].uci, 'e2e4');
  assert.equal(first.record.moveCount, 3);

  const same = applySnapshot(first.record, snapshot({ moves: ['e4', 'e5', 'Nf3'] }), { now: 3000 });
  assert.equal(same.changed, false);
  assert.equal(same.record.moves.length, 3);

  const extended = applySnapshot(first.record, snapshot({ moves: ['e4', 'e5', 'Nf3', 'Nc6'] }), { now: 4000 });
  assert.equal(extended.changed, true);
  assert.equal(extended.events.moves.length, 1);
  assert.equal(extended.record.moves.at(-1).san, 'Nc6');
  assert.equal(extended.record.moves.at(-1).ply, 4);

  const shorter = applySnapshot(extended.record, snapshot({ moves: ['e4', 'e5'] }), { now: 5000 });
  assert.equal(shorter.changed, false);
  assert.equal(shorter.record.moves.length, 4);
});

test('a different move list at the start begins a new game and finalizes the old one', () => {
  const first = applySnapshot(null, snapshot({ moves: ['e4', 'e5'] }), { now: 1000 }).record;
  const next = applySnapshot(first, snapshot({ moves: ['d4', 'd5'] }), { now: 2000 });
  assert.equal(next.events.newGame, true);
  assert.equal(next.previous.id, first.id);
  assert.deepEqual(next.record.moves.map((move) => move.san), ['d4', 'd5']);
  assert.notEqual(next.record.id, first.id);
});

test('a position-only page is followed forward by legal moves', () => {
  const partial = applySnapshot(null, snapshot({
    board: { placement: AFTER_E4.split(' ')[0], fen: AFTER_E4 },
  }), { now: 1000 });
  assert.equal(partial.record.partial, true);
  assert.equal(partial.record.startFen, AFTER_E4);
  assert.equal(partial.record.moves.length, 0);

  const advanced = applySnapshot(partial.record, snapshot({
    board: { placement: AFTER_E5.split(' ')[0], fen: AFTER_E5 },
  }), { now: 2000 });
  assert.equal(advanced.record.moves.length, 1);
  assert.equal(advanced.record.moves[0].san, 'e5');
  assert.equal(advanced.record.desync, false);
});

test('two missed half-moves are recovered from a board position', () => {
  const first = applySnapshot(null, snapshot({ moves: ['e4'] }), { now: 1000 }).record;
  const jumped = applySnapshot(first, snapshot({
    moves: [],
    board: { placement: AFTER_NF3.split(' ')[0], fen: AFTER_NF3 },
  }), { now: 2000 });
  assert.equal(jumped.record.moves.length, 3);
  assert.deepEqual(jumped.record.moves.map((move) => move.san), ['e4', 'e5', 'Nf3']);
  assert.equal(jumped.record.desync, false);
});

test('a larger unknown jump is marked desynced instead of invented', () => {
  const first = applySnapshot(null, snapshot({ moves: ['e4'] }), { now: 1000 }).record;
  const jumped = applySnapshot(first, snapshot({
    moves: [],
    board: {
      placement: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    },
  }), { now: 2000 });
  assert.equal(jumped.record.moves.length, 1);
  assert.equal(jumped.record.desync, true);
});

test('checkmate and game-over snapshots set the result', () => {
  assert.equal(resultFromFen(FOOLS_MATE), '0-1');
  assert.equal(resultFromFen(START_FEN), null);
  const record = applySnapshot(null, snapshot({
    moves: ['f3', 'e5', 'g4', 'Qh4#'],
    gameOver: true,
    board: { placement: FOOLS_MATE.split(' ')[0], fen: FOOLS_MATE },
  }), { now: 1000 }).record;
  assert.equal(record.status, 'finished');
  assert.equal(record.result, '0-1');
  assert.equal(record.endedAt, 1000);
});

test('PGN includes the headers and every recorded move', () => {
  const record = applySnapshot(null, snapshot({ moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] }), { now: 1000 }).record;
  const pgn = pgnFromRecord(record);
  assert.match(pgn, /\[White "Hikaru"\]/);
  assert.match(pgn, /\[Black "Magnus"\]/);
  assert.match(pgn, /\[Result "\*"\]/);
  assert.match(pgn, /1\. e4 e5/);
  assert.match(pgn, /2\. Nf3 Nc6/);
  assert.match(pgn, /3\. Bb5/);
});

test('finalizing keeps the moves and queues one more upload', () => {
  const record = applySnapshot(null, snapshot({ moves: ['e4', 'e5'] }), { now: 1000 }).record;
  const finished = finalizeRecord(record, { now: 5000, reason: 'tab-closed' });
  assert.equal(finished.status, 'finished');
  assert.equal(finished.endReason, 'tab-closed');
  assert.equal(finished.endedAt, 5000);
  assert.equal(finished.moves.length, 2);
  assert.equal(finished.sync.pending, true);
});

test('the archive keeps live games and the newest finished games', () => {
  const archive = {
    version: 1,
    games: {
      a: { id: 'a', status: 'finished', updatedAt: 100 },
      b: { id: 'b', status: 'live', updatedAt: 50 },
      c: { id: 'c', status: 'finished', updatedAt: 200 },
    },
  };
  const trimmed = trimArchive(archive, 2);
  assert.deepEqual(Object.keys(trimmed.games).sort(), ['b', 'c']);
  assert.equal(trimArchive(archive, 10).games.a.id, 'a');
});

test('public views leave the move list out of summaries', () => {
  const record = applySnapshot(null, snapshot({ moves: ['e4', 'e5'] }), { now: 1000 }).record;
  const published = publicRecord(record);
  assert.equal(published.moveCount, 2);
  assert.equal('moves' in published, false);
  const summary = summaryRecord(record);
  assert.equal(summary.moveCount, 2);
  assert.equal('moves' in summary, false);
  assert.equal(summary.sync.status, 'pending');
  assert.equal(publicMoves(record.moves)[1].san, 'e5');
});
