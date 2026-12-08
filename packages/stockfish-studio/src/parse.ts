import type { InfoLine } from './types.js';

export interface BestMoveLine {
  bestMove: string;
  ponder: string | null;
}

/**
 * Parse a UCI `info` line. Returns null when the line has no principal
 * variation, no score, or a lower/upper bound (those are not stable evals).
 */
export function parseInfo(line: string): InfoLine | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  const info: Partial<InfoLine> & { multipv: number; bound?: string } = { multipv: 1 };
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth': info.depth = Number(t[++i]); break;
      case 'seldepth': info.seldepth = Number(t[++i]); break;
      case 'multipv': info.multipv = Number(t[++i]); break;
      case 'nodes': info.nodes = Number(t[++i]); break;
      case 'nps': info.nps = Number(t[++i]); break;
      case 'score':
        info.scoreType = t[++i];
        info.score = Number(t[++i]);
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') info.bound = t[++i];
        break;
      case 'pv': info.pv = t.slice(i + 1); i = t.length; break;
      default: break;
    }
  }
  if (!info.pv || info.pv.length === 0 || info.scoreType === undefined || info.bound) return null;
  return {
    multipv: info.multipv,
    depth: info.depth,
    seldepth: info.seldepth,
    nodes: info.nodes,
    nps: info.nps,
    scoreType: info.scoreType,
    score: info.score ?? Number.NaN,
    pv: info.pv,
  };
}

/** Parse a UCI `bestmove` line, including an optional ponder move. */
export function parseBestMove(line: string): BestMoveLine | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'bestmove' || !t[1]) return null;
  const ponder = t[2] === 'ponder' && t[3] ? t[3] : null;
  return { bestMove: t[1], ponder };
}
