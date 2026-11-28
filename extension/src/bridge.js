// What a consented analysis-board origin may receive. The own-game lock is
// applied before any position, move list, or engine line is copied out.
import { decideFairPlay, statusText } from './fair-play.js';
import { detectPageState } from './page-state.js';
import { ownOngoingLock, planCommentary } from './overrides.js';

export const BUILTIN_BRIDGE_ORIGINS = Object.freeze([
  'https://stockfish.humza.website',
]);

export function normalizeOrigin(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    if (!url.hostname || url.hostname.includes('*')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function extraOriginAllowed(origin) {
  const normalized = normalizeOrigin(origin);
  if (!normalized || originAllowed(normalized)) return originAllowed(normalized);
  const url = new URL(normalized);
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'chess.com' || host.endsWith('.chess.com')) return false;
  return true;
}

export function originAllowed(origin, extras = []) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const url = new URL(normalized);
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return true;
  if (BUILTIN_BRIDGE_ORIGINS.includes(normalized)) return true;
  return (extras || []).some((extra) => normalizeOrigin(extra) === normalized);
}

export function normalizeAccess(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const extras = [];
  for (const entry of Array.isArray(source.extras) ? source.extras : []) {
    const origin = normalizeOrigin(entry);
    if (origin && !extras.includes(origin) && extras.length < 8) extras.push(origin);
  }
  const origins = [];
  for (const entry of Array.isArray(source.origins) ? source.origins : []) {
    const origin = normalizeOrigin(entry);
    if (origin && originAllowed(origin, extras) && !origins.includes(origin)) origins.push(origin);
  }
  const pending = normalizeOrigin(source.pending);
  return {
    origins,
    extras,
    pending: pending && originAllowed(pending, extras) ? pending : null,
  };
}

const EMPTY = {
  blocked: true,
  fen: null,
  placement: null,
  moves: null,
  players: null,
  result: null,
  analysis: null,
  showEngine: false,
  orientation: null,
  kind: null,
};

// Own ongoing games never leave the tab. A forced page type, a pasted FEN,
// and a demand to analyse are all ignored here. Other blocked pages (puzzles,
// an unclear board) also withhold the position so the web app cannot analyse them.
export function bridgeSnapshot({ ctx, board, analysis, overrides } = {}) {
  const context = ctx || {};
  const lock = ownOngoingLock(context);
  if (lock.locked) {
    return {
      ...EMPTY,
      reason: lock.reason,
      status: `${statusText(lock.reason)} The page override is ignored.`,
      overrideIgnored: lock.reason,
    };
  }
  const decision = decideFairPlay(context);
  const detected = detectPageState(context);
  if (decision.reason === 'puzzle' || context.puzzleUi === true) {
    return {
      ...EMPTY,
      reason: 'puzzle',
      status: statusText('puzzle'),
      overrideIgnored: null,
      kind: 'puzzle',
    };
  }
  const plan = planCommentary({ fen: null, delayMs: 0, searchingFen: null }, {
    now: 0,
    fen: board?.fen || null,
    orientation: board?.orientation,
    overrides,
    ctx: context,
  });
  const unsure = decision.reason === 'unsure-players' || decision.reason === 'unsure-page';
  const forcedUnsure = Boolean(unsure && plan.release?.compute && !plan.overrideIgnored);
  if (!decision.compute && !forcedUnsure) {
    return {
      ...EMPTY,
      reason: decision.reason,
      status: statusText(decision.reason),
      overrideIgnored: null,
      kind: detected.kind,
    };
  }
  const pagePosition = !overrides || overrides.position == null || overrides.position === 'auto';
  const showAnalysis = Boolean(pagePosition && plan.release?.compute && plan.release?.release && analysis && !plan.overrideIgnored);
  return {
    blocked: false,
    reason: forcedUnsure ? plan.decision?.reason || decision.reason : decision.reason,
    status: forcedUnsure ? statusText(plan.release?.reason || plan.decision?.reason) : (detected.label || statusText(decision.reason)),
    overrideIgnored: null,
    fen: board?.fen || null,
    placement: board?.placement || null,
    orientation: board?.orientation === 'b' ? 'b' : 'w',
    moves: Array.isArray(context.moves) ? context.moves : [],
    players: Array.isArray(context.players) ? context.players : [],
    result: context.result || null,
    kind: detected.kind,
    host: board?.host || null,
    adapter: board?.adapter || null,
    showEngine: showAnalysis,
    analysis: showAnalysis ? {
      san: analysis.san || null,
      evalText: analysis.evalText || null,
      sentence: analysis.sentence || null,
      lines: analysis.lines || null,
    } : null,
  };
}
