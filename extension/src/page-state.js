// What the chosen tab is showing. The fair-play gate still decides whether
// Stockfish may run; this only names the situation for the popup and tests.
import { classifyChessPage, decideFairPlay, statusText } from './fair-play.js';

const KINDS = {
  'analysis-board': 'analysis',
  'external-board': 'analysis',
  broadcast: 'broadcast',
  spectating: 'spectating',
  'spectating-daily': 'spectating',
  'finished-game': 'finished',
  'own-game-finished': 'own-finished',
  'own-game-ongoing': 'own-ongoing',
  'own-game-unsure': 'own-ongoing',
  puzzle: 'puzzle',
  'non-game': 'non-game',
};

export function detectPageState(ctx = {}) {
  const page = classifyChessPage(ctx.url || '');
  if (ctx.loading) {
    return {
      kind: 'unsure',
      page,
      decision: { mode: 'block', reason: 'checking', compute: false },
      label: statusText('checking'),
    };
  }
  const decision = decideFairPlay(ctx);
  const kind = KINDS[decision.reason] || (decision.compute ? 'spectating' : 'unsure');
  return { kind, page, decision, label: statusText(decision.reason) };
}

// Pathname identifies the game. Query and hash changes (analysis settings)
// stay on the same watch. A new path is a new page and must drop the old move.
export function watchKey(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin}${path}`;
  } catch {
    return '';
  }
}

export function sameWatchedPage(previous, next) {
  if (!previous || !next) return false;
  return watchKey(previous) === watchKey(next);
}

export function applyNavigation(state, nextUrl) {
  const previous = state?.url || '';
  const next = nextUrl || '';
  if (!next || sameWatchedPage(previous, next)) {
    return { url: next || previous, fen: state?.fen ?? null, gameEndedAt: state?.gameEndedAt ?? null, reset: false };
  }
  return { url: next, fen: null, gameEndedAt: null, observedAt: null, recapKey: '', reset: true };
}

// follow "tab" sticks to one tab id. follow "window" uses whichever tab is
// focused in that window, including after the user switches tabs.
export function pickTarget({ follow, tabId, windowId, tabs }) {
  const list = tabs || [];
  if (follow === 'window') return list.find((tab) => tab.windowId === windowId && tab.active) || null;
  return list.find((tab) => tab.id === tabId) || null;
}
