// Commentary strings and the small bit of chess needed to turn engine output
// into SAN, an eval label, and a post-game mistake list.
import { Chess } from './vendor/chess.js';
import {
  START_FEN, checkPosition, pvToSan, uciToSan, whiteScore, whitePercent, fenToBoard,
} from './chess-utils.js';

const GLYPH = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

export function formatCommentaryEval(score) {
  if (!score || (score.type !== 'cp' && score.type !== 'mate')) return '';
  if (score.type === 'mate') return `mate in ${Math.abs(score.value)}`;
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return (pawns > 0 ? '+' : '') + pawns.toFixed(1);
}

export function bestMoveSentence(san) {
  return san ? `The best move is ${san}` : '';
}

export function pieceGlyph(code) {
  return GLYPH[code] || '';
}

export function pieceCodeAt(fen, square) {
  return fenToBoard(fen)[square] || null;
}

export function sideToMoveFromClock(orientation, runningClock) {
  if ((orientation !== 'w' && orientation !== 'b') || (runningClock !== 'top' && runningClock !== 'bottom')) return null;
  if (runningClock === 'bottom') return orientation;
  return orientation === 'w' ? 'b' : 'w';
}

function playSans(chess, sans) {
  for (const san of sans) {
    const text = String(san || '').replace(/[?!]/g, '').trim();
    if (!text) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(text)) break;
    let move;
    try { move = chess.move(text); } catch { return false; }
    if (!move) return false;
  }
  return true;
}

export function fenFromSanList(sans, startFen = START_FEN) {
  if (!Array.isArray(sans) || sans.length === 0) return null;
  let chess;
  try { chess = new Chess(startFen); } catch { return null; }
  if (!playSans(chess, sans)) return null;
  return chess.fen();
}

export function fenForSnapshot({ fen, placement, moves, turn } = {}) {
  if (typeof fen === 'string') {
    const parts = fen.trim().split(/\s+/);
    if (parts.length === 6 && !checkPosition(fen.trim())) return fen.trim();
  }
  if (Array.isArray(moves) && moves.length) {
    const replayed = fenFromSanList(moves);
    if (replayed && !checkPosition(replayed)) return replayed;
  }
  if (typeof placement === 'string' && (turn === 'w' || turn === 'b')) {
    const built = `${placement} ${turn} - - 0 1`;
    if (!checkPosition(built)) return built;
  }
  return null;
}

export function plyLabel(ply, san) {
  const n = Math.ceil(ply / 2);
  return ply % 2 ? `${n}. ${san}` : `${n}… ${san}`;
}

export function positionsFromSans(sans, startFen = START_FEN) {
  if (!Array.isArray(sans) || sans.length === 0) return null;
  let chess;
  try { chess = new Chess(startFen); } catch { return null; }
  const out = [];
  for (const san of sans) {
    const text = String(san || '').replace(/[?!]/g, '').trim();
    if (!text) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(text)) break;
    const fenBefore = chess.fen();
    const mover = chess.turn();
    let move;
    try { move = chess.move(text); } catch { return null; }
    if (!move) return null;
    out.push({
      san: move.san,
      uci: move.from + move.to + (move.promotion || ''),
      mover,
      fenBefore,
      fenAfter: chess.fen(),
      ply: out.length + 1,
      label: plyLabel(out.length + 1, move.san),
    });
  }
  return out.length ? out : null;
}

export function buildLineViews(fen, infos) {
  const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  return (infos || [])
    .filter((info) => info?.pv?.length && info.scoreType)
    .slice()
    .sort((a, b) => (a.multipv || 1) - (b.multipv || 1))
    .slice(0, 3)
    .map((info) => {
      const score = whiteScore(info, turn);
      return {
        multipv: info.multipv || 1,
        san: uciToSan(fen, info.pv[0]),
        uci: info.pv[0],
        pv: pvToSan(fen, info.pv, 8),
        evalText: formatCommentaryEval(score),
        score,
        whitePercent: whitePercent(score),
        depth: info.depth,
      };
    });
}

export function buildLiveModel(fen, infos, orientation = 'w') {
  const lines = buildLineViews(fen, infos);
  const best = lines[0];
  if (!best) return null;
  const from = best.uci.slice(0, 2);
  const to = best.uci.slice(2, 4);
  const piece = pieceCodeAt(fen, from);
  return {
    mode: 'allow',
    kind: 'live',
    sentence: bestMoveSentence(best.san),
    san: best.san,
    uci: best.uci,
    piece,
    pieceGlyph: pieceGlyph(piece),
    evalText: best.evalText,
    whitePercent: best.whitePercent,
    fen,
    orientation: orientation === 'b' ? 'b' : 'w',
    arrow: { from, to },
    lines,
    pv: best.pv,
    depth: best.depth,
  };
}

export function whiteCentipawns(score) {
  if (!score) return null;
  if (score.type === 'mate') {
    if (!score.value) return 0;
    const mag = 100000 - Math.min(Math.abs(score.value), 999);
    return score.value > 0 ? mag : -mag;
  }
  if (score.type === 'cp') return score.value;
  return null;
}

export function formatSwing(cp) {
  const pawns = Math.abs(cp) / 100;
  return `-${pawns.toFixed(1)}`;
}

export function findKeyMistakes(moves, { thresholdCp = 100, limit = 3 } = {}) {
  const found = [];
  for (const move of moves || []) {
    const before = whiteCentipawns(move.evalBefore);
    const after = whiteCentipawns(move.evalAfter);
    if (before == null || after == null) continue;
    const swing = move.mover === 'b' ? after - before : before - after;
    if (swing < thresholdCp) continue;
    found.push({
      ply: move.ply,
      san: move.san,
      bestSan: move.bestSan || null,
      mover: move.mover,
      swingCp: swing,
      swingText: formatSwing(swing),
      label: move.label || plyLabel(move.ply, move.san),
      sentence: move.bestSan ? `The best move was ${move.bestSan}` : '',
    });
  }
  found.sort((a, b) => b.swingCp - a.swingCp);
  return found.slice(0, limit);
}

export function buildRecapModel({ mistakes, finalModel } = {}) {
  const list = (mistakes || []).map((m) => ({
    label: m.label,
    san: m.san,
    bestSan: m.bestSan,
    swingText: m.swingText,
    sentence: m.bestSan ? `The best move was ${m.bestSan}` : '',
  }));
  return {
    mode: 'recap',
    kind: 'recap',
    sentence: finalModel?.sentence || (list.length ? 'Key moments from the finished game' : 'Game over'),
    mistakes: list,
    san: finalModel?.san || null,
    uci: finalModel?.uci || null,
    piece: finalModel?.piece || null,
    pieceGlyph: finalModel?.pieceGlyph || null,
    evalText: finalModel?.evalText || null,
    whitePercent: finalModel?.whitePercent ?? null,
    fen: finalModel?.fen || null,
    orientation: finalModel?.orientation || 'w',
    arrow: finalModel?.arrow || null,
    lines: finalModel?.lines || null,
    pv: finalModel?.pv || null,
    depth: finalModel?.depth ?? null,
  };
}

export function demoLiveModel() {
  return buildLiveModel(START_FEN, [
    { multipv: 1, depth: 14, scoreType: 'cp', score: 130, pv: ['g1f3', 'd7d5', 'g2g3', 'c7c5'] },
    { multipv: 2, depth: 14, scoreType: 'cp', score: 120, pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] },
    { multipv: 3, depth: 14, scoreType: 'cp', score: 110, pv: ['d2d4', 'g8f6', 'c2c4', 'e7e6'] },
  ], 'w');
}
