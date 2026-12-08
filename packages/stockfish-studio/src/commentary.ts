import { Chess } from 'chess.js';
import {
  START_FEN, checkPosition, fenToBoard, pvToSan, uciToSan, whitePercent, whiteScore,
} from './notation.js';
import type { InfoLine, LineView, Score } from './types.js';

const GLYPH: Record<string, string> = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

/** One-decimal eval, or "mate in N". Empty when the score is missing. */
export function formatCommentaryEval(score: Score | null | undefined): string {
  if (!score || (score.type !== 'cp' && score.type !== 'mate')) return '';
  if (score.type === 'mate') return `mate in ${Math.abs(score.value)}`;
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return (pawns > 0 ? '+' : '') + pawns.toFixed(1);
}

export function bestMoveSentence(san: string | null | undefined): string {
  return san ? `The best move is ${san}` : '';
}

export function pieceGlyph(code: string | null | undefined): string {
  return (code && GLYPH[code]) || '';
}

export function pieceCodeAt(fen: string, square: string): string | null {
  return fenToBoard(fen)[square] || null;
}

export function sideToMoveFromClock(orientation: string, runningClock: string | null | undefined): 'w' | 'b' | null {
  if ((orientation !== 'w' && orientation !== 'b') || (runningClock !== 'top' && runningClock !== 'bottom')) return null;
  if (runningClock === 'bottom') return orientation;
  return orientation === 'w' ? 'b' : 'w';
}

function playSans(chess: Chess, sans: string[]): boolean {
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

export function fenFromSanList(sans: string[], startFen = START_FEN): string | null {
  if (!Array.isArray(sans) || sans.length === 0) return null;
  let chess: Chess;
  try { chess = new Chess(startFen); } catch { return null; }
  if (!playSans(chess, sans)) return null;
  return chess.fen();
}

export function fenForSnapshot({ fen, placement, moves, turn }: {
  fen?: string;
  placement?: string;
  moves?: string[];
  turn?: string;
} = {}): string | null {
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

export function plyLabel(ply: number, san: string): string {
  const n = Math.ceil(ply / 2);
  return ply % 2 ? `${n}. ${san}` : `${n}… ${san}`;
}

export interface PlayedMove {
  san: string;
  uci: string;
  mover: 'w' | 'b';
  fenBefore: string;
  fenAfter: string;
  ply: number;
  label: string;
}

export function positionsFromSans(sans: string[], startFen = START_FEN): PlayedMove[] | null {
  if (!Array.isArray(sans) || sans.length === 0) return null;
  let chess: Chess;
  try { chess = new Chess(startFen); } catch { return null; }
  const out: PlayedMove[] = [];
  for (const san of sans) {
    const text = String(san || '').replace(/[?!]/g, '').trim();
    if (!text) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(text)) break;
    const fenBefore = chess.fen();
    const mover = chess.turn();
    let move;
    try { move = chess.move(text); } catch { return null; }
    if (!move) return null;
    const ply = out.length + 1;
    out.push({
      san: move.san,
      uci: move.from + move.to + (move.promotion || ''),
      mover,
      fenBefore,
      fenAfter: chess.fen(),
      ply,
      label: plyLabel(ply, move.san),
    });
  }
  return out.length ? out : null;
}

export function buildLineViews(fen: string, infos: InfoLine[] | null | undefined): LineView[] {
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
        san: uciToSan(fen, info.pv[0] ?? ''),
        uci: info.pv[0] ?? '',
        pv: pvToSan(fen, info.pv, 8),
        evalText: formatCommentaryEval(score),
        score,
        whitePercent: whitePercent(score),
        depth: info.depth,
      };
    });
}

export interface LiveModel {
  mode: 'allow';
  kind: 'live';
  sentence: string;
  san: string;
  uci: string;
  piece: string | null;
  pieceGlyph: string;
  evalText: string;
  whitePercent: number;
  fen: string;
  orientation: 'w' | 'b';
  arrow: { from: string; to: string };
  lines: LineView[];
  pv: string;
  depth?: number;
}

/**
 * Turn engine lines into the commentary card's text. This does not decide
 * whether commentary is allowed. The studio's fair-play plan does that
 * before the engine is started.
 */
export function buildLiveModel(fen: string, infos: InfoLine[] | null | undefined, orientation = 'w'): LiveModel | null {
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

export function whiteCentipawns(score: Score | null | undefined): number | null {
  if (!score) return null;
  if (score.type === 'mate') {
    if (!score.value) return 0;
    const mag = 100000 - Math.min(Math.abs(score.value), 999);
    return score.value > 0 ? mag : -mag;
  }
  if (score.type === 'cp') return score.value;
  return null;
}

export function formatSwing(cp: number): string {
  const pawns = Math.abs(cp) / 100;
  return `-${pawns.toFixed(1)}`;
}

export interface MistakeInput {
  ply: number;
  san: string;
  bestSan?: string | null;
  mover: string;
  label?: string;
  evalBefore?: Score | null;
  evalAfter?: Score | null;
}

export interface KeyMistake {
  ply: number;
  san: string;
  bestSan: string | null;
  mover: string;
  swingCp: number;
  swingText: string;
  label: string;
  sentence: string;
}

export function findKeyMistakes(moves: MistakeInput[] | null | undefined, { thresholdCp = 100, limit = 3 } = {}): KeyMistake[] {
  const found: KeyMistake[] = [];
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

export interface RecapModel {
  mode: 'recap';
  kind: 'recap';
  sentence: string;
  mistakes: Array<Pick<KeyMistake, 'label' | 'san' | 'bestSan' | 'swingText' | 'sentence'>>;
  san: string | null;
  uci: string | null;
  piece: string | null;
  pieceGlyph: string | null;
  evalText: string | null;
  whitePercent: number | null;
  fen: string | null;
  orientation: 'w' | 'b';
  arrow: { from: string; to: string } | null;
  lines: LineView[] | null;
  pv: string | null;
  depth: number | null;
}

export function buildRecapModel({ mistakes, finalModel }: {
  mistakes?: KeyMistake[] | null;
  finalModel?: Partial<LiveModel> | null;
} = {}): RecapModel {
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

export function demoLiveModel(): LiveModel {
  const model = buildLiveModel(START_FEN, [
    { multipv: 1, depth: 14, scoreType: 'cp', score: 130, pv: ['g1f3', 'd7d5', 'g2g3', 'c7c5'] },
    { multipv: 2, depth: 14, scoreType: 'cp', score: 120, pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] },
    { multipv: 3, depth: 14, scoreType: 'cp', score: 110, pv: ['d2d4', 'g8f6', 'c2c4', 'e7e6'] },
  ], 'w');
  if (!model) throw new Error('demo position produced no line');
  return model;
}
