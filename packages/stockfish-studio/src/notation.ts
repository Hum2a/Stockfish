import { Chess, validateFen } from 'chess.js';
import type { InfoLine, Score } from './types.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';

export function fenWithTurn(fen: string, turn: string): string {
  const parts = fen.split(' ');
  parts[1] = turn;
  parts[3] = '-';
  return parts.join(' ');
}

/** Returns null when the position is legal enough to analyse, otherwise a reason. */
export function checkPosition(fen: string): string | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length !== 6) return 'A FEN needs 6 fields (placement, side, castling, en passant, halfmove, fullmove).';

  const placement = parts[0] ?? '';
  const count = (ch: string) => placement.split('').filter((c) => c === ch).length;
  if (count('K') !== 1) return 'White must have exactly one king.';
  if (count('k') !== 1) return 'Black must have exactly one king.';

  const ranks = placement.split('/');
  if (ranks.length === 8 && /[pP]/.test((ranks[0] ?? '') + (ranks[7] ?? ''))) {
    return 'Pawns cannot stand on the first or last rank.';
  }

  const { ok, error } = validateFen(fen);
  if (!ok) return error ?? 'Invalid FEN.';

  const other = parts[1] === 'w' ? 'b' : 'w';
  const flipped = new Chess(fenWithTurn(fen, other), { skipValidation: true });
  if (flipped.inCheck()) {
    return `${other === 'w' ? 'White' : 'Black'} is in check but it is not their move, so this position is impossible.`;
  }
  return null;
}

export function fenToBoard(fen: string): Record<string, string> {
  const board: Record<string, string> = {};
  const ranks = (fen.split(' ')[0] ?? '').split('/');
  ranks.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      const file = FILES[f];
      if (file) board[file + (8 - i)] = color + ch.toUpperCase();
      f++;
    }
  });
  return board;
}

type Promotion = 'q' | 'r' | 'b' | 'n';

function uciToMove(uci: string): { from: string; to: string; promotion?: Promotion } {
  const promotion = uci[4];
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    ...(promotion ? { promotion: promotion as Promotion } : {}),
  };
}

/** UCI principal variation as SAN with move numbers, for example "12. Nf3 Nc6 13. d4". */
export function pvToSan(fen: string, pv: string[], maxMoves = 12): string {
  const game = new Chess(fen, { skipValidation: true });
  const out: string[] = [];
  for (const uci of pv.slice(0, maxMoves)) {
    const moveNo = game.moveNumber();
    const white = game.turn() === 'w';
    let move;
    try {
      move = game.move(uciToMove(uci));
    } catch {
      break;
    }
    if (!move) break;
    if (white) out.push(`${moveNo}. ${move.san}`);
    else out.push(out.length === 0 ? `${moveNo}… ${move.san}` : move.san);
  }
  return out.join(' ');
}

export function uciToSan(fen: string, uci: string): string {
  try {
    const move = new Chess(fen, { skipValidation: true }).move(uciToMove(uci));
    return move?.san ?? uci;
  } catch {
    return uci;
  }
}

/** Engine scores are from the side to move. Commentary shows them from White's side. */
export function whiteScore(info: Pick<InfoLine, 'scoreType' | 'score'>, turn: string): Score {
  const sign = turn === 'w' ? 1 : -1;
  return { type: info.scoreType, value: info.score * sign };
}

/** Two-decimal eval label, such as "+0.35" or "#-2". */
export function formatScore({ type, value }: Score): string {
  if (type === 'mate') return value > 0 ? `#${value}` : `#-${Math.abs(value)}`;
  const pawns = value / 100;
  return (pawns > 0 ? '+' : '') + pawns.toFixed(2);
}

/** White's share of an eval bar, 0–100. Same curve Lichess uses. */
export function whitePercent({ type, value }: Score): number {
  if (type === 'mate') return value > 0 ? 100 : 0;
  const winChance = 2 / (1 + Math.exp(-0.00368208 * value)) - 1;
  return 50 + 50 * winChance;
}
