// Pure game-recording logic. A page snapshot becomes a durable move list.
// Recording is deliberately separate from commentary: it never feeds the
// engine, the analysis bridge, or the OBS relay, and it is allowed during your
// own game. Only moves and positions are stored; no evaluation is attached.
import { Chess } from './vendor/chess.js';
import { START_FEN, checkPosition } from './chess-utils.js';
import { positionsFromSans } from './commentary-format.js';

export const MAX_MOVES = 600;
export const ARCHIVE_LIMIT = 60;

const RESULT = /^(1-0|0-1|1\/2-1\/2)$/;
const START_PLACEMENT = START_FEN.split(' ')[0];

export function gameKeyFor(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.hostname.toLowerCase()}${path}`;
  } catch {
    return '';
  }
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function cleanSans(list) {
  return (Array.isArray(list) ? list : [])
    .map((san) => String(san || '').replace(/[?!]/g, '').trim())
    .filter((san) => san && !RESULT.test(san))
    .slice(0, MAX_MOVES);
}

function cleanPlayers(list) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const name = String(entry || '').replace(/^@/, '').trim().slice(0, 40);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out.slice(0, 2);
}

function normalized(name) {
  return String(name || '').replace(/^@/, '').trim().toLowerCase();
}

function isName(name, other) {
  return Boolean(name && other && normalized(name) === normalized(other));
}

function placementOf(fen) {
  return String(fen || '').split(' ')[0];
}

function fullFen(text) {
  if (typeof text !== 'string') return null;
  const fen = text.trim();
  if (fen.split(/\s+/).length !== 6) return null;
  return checkPosition(fen) ? null : fen;
}

export function resultFromFen(fen) {
  try {
    const chess = new Chess(fen, { skipValidation: true });
    if (chess.isCheckmate()) return chess.turn() === 'w' ? '0-1' : '1-0';
    if (chess.isDraw() || chess.isStalemate() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition()) return '1/2-1/2';
  } catch { /* an unreadable position has no result */ }
  return null;
}

function pairPlayers(players, orientation) {
  if (players.length !== 2) return { white: null, black: null };
  // Chess.com lists the top player first. The board orientation names the
  // colour at the bottom.
  const [top, bottom] = players;
  return orientation === 'w'
    ? { white: bottom, black: top }
    : { white: top, black: bottom };
}

function isPrefix(shorter, longer) {
  if (!Array.isArray(shorter) || !Array.isArray(longer) || shorter.length > longer.length) return false;
  return shorter.every((move, i) => move.san === longer[i].san && move.uci === longer[i].uci);
}

function isStart(snapshot) {
  const board = snapshot?.board || {};
  if (board.placement !== START_PLACEMENT) return false;
  if (board.fen) return String(board.fen).split(' ')[1] === 'w';
  return true;
}

function fenFromBoard(snapshot) {
  const board = snapshot?.board || {};
  const complete = fullFen(board.fen);
  if (complete) return complete;
  const placement = board.placement;
  if (typeof placement !== 'string' || !placement) return null;
  const turn = snapshot.turn === 'b' ? 'b' : snapshot.turn === 'w' ? 'w' : null;
  if (!turn) return null;
  const fen = `${placement} ${turn} - - 0 1`;
  return checkPosition(fen) ? null : fen;
}

function recordFromMove(move, ply, at) {
  return {
    ply,
    san: move.san,
    uci: move.from + move.to + (move.promotion || ''),
    fen: move.after,
    at,
  };
}

// Try to reach the board by playing one or two legal moves from the last
// recorded position. Two half-moves covers a missed poll during bullet.
function advanceFromBoard(record, fen, now) {
  const currentFen = record.moves.at(-1)?.fen || record.startFen;
  if (!currentFen) return { moves: [], newGame: false, desync: true };
  const target = placementOf(fen);
  if (placementOf(currentFen) === target) return { moves: [], newGame: false, desync: false };
  if (target === START_PLACEMENT && record.moves.length > 0) return { moves: [], newGame: true, desync: false };
  let game;
  try { game = new Chess(currentFen, { skipValidation: true }); } catch { return { moves: [], newGame: false, desync: true }; }
  const options = game.moves({ verbose: true });
  let path = null;
  for (const first of options) {
    if (placementOf(first.after) === target) { path = [first]; break; }
    let next;
    try { next = new Chess(first.after, { skipValidation: true }); } catch { continue; }
    const second = next.moves({ verbose: true }).find((move) => placementOf(move.after) === target);
    if (second) { path = [first, second]; break; }
  }
  if (!path) return { moves: [], newGame: false, desync: true };
  return {
    moves: path.map((move, i) => recordFromMove(move, record.moves.length + i + 1, now + i)),
    newGame: false,
    desync: false,
  };
}

export function newRecord(snapshot = {}, { now = Date.now(), site = null } = {}) {
  const url = String(snapshot.url || snapshot.href || '');
  const board = snapshot.board || {};
  const players = cleanPlayers(snapshot.players);
  const orientation = board.orientation === 'b' ? 'b' : 'w';
  const pair = pairPlayers(players, orientation);
  const username = String(snapshot.username || '').trim().slice(0, 40) || null;
  const role = username && players.length
    ? (players.some((name) => isName(username, name)) ? 'player' : 'spectator')
    : 'unknown';
  const myColor = role === 'player'
    ? (isName(username, pair.white) ? 'w' : isName(username, pair.black) ? 'b' : orientation)
    : null;
  const fen = fullFen(board.fen);
  const result = RESULT.test(String(snapshot.result || ''))
    ? String(snapshot.result)
    : (snapshot.gameOver === true && fen ? resultFromFen(fen) : null);
  const finished = snapshot.gameOver === true || Boolean(result);
  return {
    id: newId(),
    site: site?.id || snapshot.site?.id || 'chess',
    siteName: site?.name || snapshot.site?.name || 'Chess',
    url,
    key: gameKeyFor(url),
    username,
    players,
    white: pair.white,
    black: pair.black,
    myColor,
    role,
    result,
    status: finished ? 'finished' : 'live',
    startFen: START_FEN,
    finalFen: finished ? fen : null,
    partial: false,
    truncated: false,
    desync: false,
    moves: [],
    moveCount: 0,
    createdAt: now,
    startedAt: now,
    updatedAt: now,
    endedAt: finished ? now : null,
    endReason: finished ? 'game-over' : null,
    sync: { pending: true, uploadedPly: 0, status: 'local', at: now, error: null },
  };
}

export function applySnapshot(record, snapshot = {}, { now = Date.now(), site = null } = {}) {
  let current = record || newRecord(snapshot, { now, site });
  let previous = null;
  const events = { started: !record, newGame: false, moves: [], finished: false };
  const before = JSON.stringify([
    current.moves.length, current.status, current.result, current.players,
    current.white, current.black, current.url, current.startFen, current.partial,
  ]);

  const startNew = () => {
    previous = current;
    current = newRecord(snapshot, { now, site });
    events.newGame = true;
    events.started = true;
  };

  const sans = cleanSans(snapshot.moves);
  const positions = sans.length ? positionsFromSans(sans) : null;
  let usedMoveList = false;

  if (positions) {
    usedMoveList = true;
    const incoming = positions.map((pos, i) => ({
      ply: pos.ply,
      san: pos.san,
      uci: pos.uci,
      fen: pos.fenAfter,
      at: now + i,
    }));
    if (!current.moves.length) {
      // The move list always starts at the initial position, so a record that
      // joined mid-game can now be upgraded to a complete one.
      current.startFen = START_FEN;
      current.partial = false;
      current.moves = incoming;
      events.moves = [...incoming];
    } else if (isPrefix(current.moves, incoming)) {
      if (incoming.length > current.moves.length) {
        const added = incoming.slice(current.moves.length);
        current.moves = [...current.moves, ...added];
        events.moves = added;
      }
    } else if (isPrefix(incoming, current.moves)) {
      // The page is showing an earlier position while reviewing. Keep the
      // furthest move list; the game itself has not gone backwards.
    } else {
      // A different move list on the same URL. A short list, a board back at
      // the start, or a finished previous game means a new game has begun.
      if (current.status === 'finished' || incoming.length <= 1 || isStart(snapshot)) {
        startNew();
        current.moves = incoming;
        events.moves = [...incoming];
      } else {
        current.desync = true;
      }
    }
  }

  if (!usedMoveList) {
    const fen = fenFromBoard(snapshot);
    if (fen) {
      if (!current.moves.length && placementOf(fen) === START_PLACEMENT) {
        // The page is back at the initial position: a new game, or a partial
        // record that can now start from the real beginning.
        current.startFen = START_FEN;
        current.partial = false;
        current.desync = false;
        current.finalFen = fen;
      } else if (!current.moves.length && events.started) {
        // First sighting of a game that is already under way. Keep this
        // position as the starting point and follow legal moves from here.
        current.startFen = fen;
        current.partial = true;
        current.finalFen = fen;
      } else {
        const advanced = advanceFromBoard(current, fen, now);
        if (advanced.newGame) {
          startNew();
          current.startFen = START_FEN;
          current.partial = false;
          current.finalFen = START_FEN;
        } else if (advanced.moves.length) {
          current.moves = [...current.moves, ...advanced.moves];
          events.moves = advanced.moves;
          current.desync = false;
          current.finalFen = fen;
        } else if (advanced.desync) {
          current.desync = true;
          current.finalFen = fen;
        } else {
          current.finalFen = fen;
        }
      }
    }
  }

  const board = snapshot.board || {};
  const players = cleanPlayers(snapshot.players);
  if (players.length) current.players = players;
  const orientation = board.orientation === 'b' ? 'b' : 'w';
  if (current.players.length === 2) {
    const pair = pairPlayers(current.players, orientation);
    current.white = pair.white;
    current.black = pair.black;
  }
  if (snapshot.username) current.username = String(snapshot.username).trim().slice(0, 40) || current.username;
  if (current.username && current.players.length) {
    current.role = current.players.some((name) => isName(current.username, name)) ? 'player' : 'spectator';
    current.myColor = current.role === 'player'
      ? (isName(current.username, current.white) ? 'w' : isName(current.username, current.black) ? 'b' : orientation)
      : null;
  }
  if (snapshot.url) current.url = String(snapshot.url);
  if (snapshot.result && RESULT.test(String(snapshot.result))) current.result = String(snapshot.result);
  current.finalFen = current.moves.at(-1)?.fen || fullFen(board.fen) || current.finalFen || current.startFen || null;
  if (!current.result && snapshot.gameOver === true && current.finalFen) current.result = resultFromFen(current.finalFen);
  if (snapshot.gameOver === false && current.status === 'finished' && current.endReason === 'navigation') {
    // The tab came back to a game that is still running. Resume the record.
    current.status = 'live';
    current.endedAt = null;
    current.endReason = null;
  }
  if (snapshot.gameOver === true || (current.result && current.moves.length > 0)) {
    if (current.status !== 'finished') {
      current.status = 'finished';
      current.endedAt = now;
      current.endReason = current.endReason || 'game-over';
      events.finished = true;
    }
  }
  if (current.moves.length > MAX_MOVES) {
    current.moves = current.moves.slice(0, MAX_MOVES);
    current.truncated = true;
  }
  current.moveCount = current.moves.length;

  const after = JSON.stringify([
    current.moves.length, current.status, current.result, current.players,
    current.white, current.black, current.url, current.startFen, current.partial,
  ]);
  const changed = events.started || events.newGame || events.moves.length > 0 || events.finished || before !== after;
  if (changed) current.updatedAt = now;

  const uploaded = Number(current.sync?.uploadedPly) || 0;
  // A move can arrive while an upload is in flight. Compare the move count on
  // every pass, not only when this snapshot changed something, so those moves
  // are queued again instead of being left behind.
  const needsUpload = current.moves.length > uploaded
    || (changed && (current.status === 'finished' || current.sync?.status !== 'synced'));
  if (needsUpload) {
    current.sync = {
      ...(current.sync || {}),
      pending: true,
      status: current.sync?.status === 'error' ? 'error' : 'pending',
    };
  }

  return { record: current, previous, events, changed };
}

export function finalizeRecord(record, { now = Date.now(), result = null, reason = null } = {}) {
  if (!record) return record;
  const next = {
    ...record,
    status: 'finished',
    endedAt: record.endedAt || now,
    updatedAt: now,
    endReason: reason || record.endReason || 'finished',
  };
  if (result && RESULT.test(result)) next.result = result;
  if (!next.result && next.finalFen) next.result = resultFromFen(next.finalFen);
  next.sync = {
    ...(next.sync || {}),
    pending: true,
    status: next.sync?.status === 'error' ? 'error' : 'pending',
  };
  return next;
}

export function pgnFromRecord(record) {
  if (!record?.startFen) return '';
  let chess;
  try { chess = new Chess(record.startFen, { skipValidation: true }); } catch { return ''; }
  const date = record.startedAt ? new Date(record.startedAt) : new Date();
  const ymd = `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${String(date.getUTCDate()).padStart(2, '0')}`;
  chess.setHeader('Event', `${record.siteName || 'Chess'} game`);
  chess.setHeader('Site', record.url || '');
  chess.setHeader('Date', ymd);
  chess.setHeader('White', record.white || '?');
  chess.setHeader('Black', record.black || '?');
  chess.setHeader('Result', record.result || '*');
  if (record.startFen !== START_FEN) {
    chess.setHeader('SetUp', '1');
    chess.setHeader('FEN', record.startFen);
  }
  for (const move of record.moves || []) {
    try { chess.move(move.san); } catch { return ''; }
  }
  return chess.pgn();
}

export function trimArchive(archive, limit = ARCHIVE_LIMIT) {
  const games = archive?.games && typeof archive.games === 'object' ? archive.games : {};
  const entries = Object.values(games).filter(Boolean);
  if (entries.length <= limit) return { version: 1, games, updatedAt: Date.now() };
  entries.sort((a, b) => {
    const live = (record) => (record.status === 'live' ? 1 : 0);
    if (live(a) !== live(b)) return live(b) - live(a);
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
  return {
    version: 1,
    games: Object.fromEntries(entries.slice(0, limit).map((record) => [record.id, record])),
    updatedAt: Date.now(),
  };
}

export function publicRecord(record) {
  if (!record) return null;
  return {
    id: record.id,
    site: record.site,
    siteName: record.siteName,
    url: record.url,
    gameKey: record.key,
    username: record.username,
    players: record.players || [],
    white: record.white,
    black: record.black,
    myColor: record.myColor,
    role: record.role,
    result: record.result,
    status: record.status,
    startFen: record.startFen,
    finalFen: record.finalFen,
    partial: record.partial === true,
    truncated: record.truncated === true,
    moveCount: record.moves?.length || 0,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
  };
}

export function publicMoves(moves) {
  return (Array.isArray(moves) ? moves : []).map((move) => ({
    ply: move.ply,
    san: move.san,
    uci: move.uci,
    fen: move.fen,
    at: move.at,
  }));
}

export function summaryRecord(record) {
  return {
    id: record.id,
    site: record.site,
    siteName: record.siteName,
    url: record.url,
    white: record.white,
    black: record.black,
    players: record.players || [],
    role: record.role,
    result: record.result,
    status: record.status,
    moveCount: record.moves?.length || 0,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    updatedAt: record.updatedAt,
    partial: record.partial === true,
    truncated: record.truncated === true,
    sync: {
      pending: record.sync?.pending === true,
      status: record.sync?.status || 'local',
      uploadedPly: record.sync?.uploadedPly || 0,
      error: record.sync?.error || null,
    },
  };
}
