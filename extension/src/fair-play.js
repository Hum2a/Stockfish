// Decides whether commentary may run. Chess.com forbids engine help in your
// own games, so anything uncertain stays off and never reaches the engine.

const BLOCKED_NAMES = /^(log in|sign up|guest|player|opponent|white|black)$/i;

export function normalizeName(name) {
  if (typeof name !== 'string') return null;
  let text = name.trim().replace(/^@/, '');
  try { text = decodeURIComponent(text); } catch { /* keep the raw text */ }
  text = text.trim().toLowerCase();
  if (!text || text.length > 40 || BLOCKED_NAMES.test(text)) return null;
  return text;
}

const LOCALE = /^(es|fr|de|pl|ru|sv|el|pt|it|zh|ja|ko|nl|hy|bg|hr|cs|da|fi|hu|lt|no|ro|sk|sl|tr|uk|id|hi|bn|ta|te|vi|th|ar|fa|he)$/;

export function classifyChessPage(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return 'unknown'; }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'chess.com' && !host.endsWith('.chess.com')) return 'external';
  const parts = parsed.pathname.toLowerCase().split('/').filter(Boolean);
  if (parts.length > 1 && LOCALE.test(parts[0])) parts.shift();
  const path = `/${parts.join('/')}`;
  if (path === '/analysis' || path.startsWith('/analysis/')) return 'analysis';
  if (path === '/tv' || path.startsWith('/tv/') || path.startsWith('/events') || path.includes('/play/tv')) return 'broadcast';
  if (path.startsWith('/puzzles') || path.startsWith('/puzzle')) return 'puzzle';
  if (path.includes('/daily')) return 'daily';
  if (path.includes('/computer')) return 'computer';
  if (
    path === '/games/view'
    || path.startsWith('/games/view/')
    || path.includes('/game/live')
    || path.startsWith('/play/online')
    || path.startsWith('/live')
    || path.startsWith('/game/')
    || path.startsWith('/play')
  ) return 'live';
  return 'other';
}

// true when the logged-in user is seated, false when they are not, null when
// either identity is missing. Null must not be treated as "not playing".
export function userIsPlayer(username, players) {
  const user = normalizeName(username);
  if (!user) return null;
  const names = (players || []).map(normalizeName).filter(Boolean);
  if (!names.length) return null;
  return names.includes(user);
}

export function decideFairPlay(ctx = {}) {
  const page = classifyChessPage(ctx.url || '');
  const playing = userIsPlayer(ctx.username, ctx.players);
  const gameOver = ctx.gameOver === true ? true : ctx.gameOver === false ? false : null;

  if (page === 'puzzle' || ctx.puzzleUi === true) return block('puzzle');
  if (page === 'external') return allow('external-board');
  if (page === 'analysis') return allow('analysis-board');
  if (page === 'other' || page === 'unknown') {
    return block(ctx.hasBoard === false ? 'non-game' : 'unsure-page');
  }
  if (playing === true) {
    return gameOver === true ? recap('own-game-finished') : block(gameOver === false ? 'own-game-ongoing' : 'own-game-unsure');
  }
  if (page === 'computer') return block('unsure-players');
  if (playing === false) {
    if (page === 'broadcast') return allow('broadcast');
    if (gameOver === true) return allow('finished-game');
    return allow(page === 'daily' ? 'spectating-daily' : 'spectating');
  }
  // No confirmed identity. A logged-out viewer is not a seated account, and a
  // visible "Spectating" label is positive evidence. Anything else stays off,
  // including a live game that might be a guest sitting at the board.
  const loggedOut = ctx.loggedOut === true;
  const spectating = ctx.spectating === true;
  if (loggedOut && gameOver === true && (page === 'live' || page === 'daily' || page === 'broadcast')) {
    return allow('finished-game');
  }
  if (page === 'broadcast' && (loggedOut || spectating)) return allow('broadcast');
  if (spectating && (page === 'live' || page === 'daily')) {
    return gameOver === true
      ? allow('finished-game')
      : allow(page === 'daily' ? 'spectating-daily' : 'spectating');
  }
  return block('unsure-players');
}

function allow(reason) {
  return { mode: 'allow', reason, compute: true };
}
function recap(reason) {
  return { mode: 'recap', reason, compute: true };
}
function block(reason) {
  return { mode: 'block', reason, compute: false };
}

// Stream delay may hold a spectator update, or hold a recap after your game
// ends. It must never release — or be used as a reason to compute — while
// you are still playing.
export function releaseForContext(ctx, timing = {}) {
  const decision = timing.decision || decideFairPlay(ctx);
  const now = Number(timing.now ?? 0);
  const delayMs = Math.max(0, Number(timing.delayMs) || 0);
  if (!decision.compute || decision.mode === 'block') {
    return { decision, compute: false, release: false, reason: decision.reason };
  }
  if (decision.mode === 'allow') {
    const observedAt = Number(timing.observedAt ?? now);
    const release = now >= observedAt + delayMs;
    return { decision, compute: true, release, reason: release ? decision.reason : 'stream-delay' };
  }
  if (ctx.gameOver !== true) {
    return { decision: block('own-game-ongoing'), compute: false, release: false, reason: 'own-game-ongoing' };
  }
  if (timing.gameEndedAt == null || Number.isNaN(Number(timing.gameEndedAt))) {
    return { decision, compute: true, release: false, reason: 'waiting-for-end-time' };
  }
  const release = now >= Number(timing.gameEndedAt) + delayMs;
  return { decision, compute: true, release, reason: release ? 'own-game-finished' : 'stream-delay-after-end' };
}

export function planTick(state, input) {
  const decision = decideFairPlay(input.ctx || {});
  const now = Number(input.now ?? 0);
  let gameEndedAt = null;
  if (decision.mode === 'recap' && input.ctx?.gameOver === true) {
    gameEndedAt = state.gameEndedAt ?? now;
  }
  const fen = input.fen || null;
  const fenChanged = fen !== (state.fen || null);
  const observedAt = fen && !fenChanged ? (state.observedAt ?? now) : now;
  const release = releaseForContext(input.ctx || {}, {
    now,
    delayMs: state.delayMs || 0,
    observedAt,
    gameEndedAt,
  });
  let action = 'stop';
  if (release.compute && decision.mode === 'recap') action = 'recap';
  else if (release.compute && decision.mode === 'allow' && fen) action = fenChanged ? 'analyse' : 'keep';
  else if (release.compute && decision.mode === 'allow') action = 'wait';
  return { decision, release, gameEndedAt, observedAt, fen, action };
}

export function statusText(reason) {
  switch (reason) {
    case 'own-game-ongoing':
    case 'own-game-unsure':
      return 'Engine output is off while you are playing.';
    case 'unsure-players':
    case 'unsure-page':
      return 'Engine output is off — not clearly a game you are only watching.';
    case 'puzzle':
      return 'Engine output is off on puzzles.';
    case 'non-game':
      return 'This tab is not a chess game.';
    case 'stream-delay':
      return 'Holding commentary for the stream delay.';
    case 'stream-delay-after-end':
    case 'waiting-for-end-time':
      return 'Game over. The recap waits until the stream delay has passed.';
    case 'thinking':
    case 'checking':
      return 'Looking at the position…';
    case 'analysis-board':
      return 'Analysis board';
    case 'broadcast':
      return 'Broadcast';
    case 'spectating':
    case 'spectating-daily':
      return 'Spectating';
    case 'finished-game':
      return 'Finished review';
    case 'read-error':
      return 'The tab could not be read. Leave it open, then start again.';
    case 'tab-closed':
      return 'The watched tab was closed.';
    case 'own-game-finished':
      return 'Post-game recap';
    case 'external-board':
      return 'Study board';
    case 'stopped':
      return 'Commentary is off.';
    case 'paused':
      return 'Analysis is paused.';
    case 'analyse-on-demand':
      return 'Press Analyse now to run Stockfish.';
    case 'bad-position':
      return 'The pasted position could not be read.';
    case 'override-off':
      return 'Commentary is off because the page override is set to off.';
    default:
      return 'Engine output is off.';
  }
}

const HIDDEN = {
  sentence: null,
  san: null,
  uci: null,
  piece: null,
  pieceGlyph: null,
  evalText: null,
  whitePercent: null,
  fen: null,
  orientation: null,
  arrow: null,
  lines: null,
  mistakes: null,
  depth: null,
  pv: null,
};

// The only object that may be shown or sent to the stream overlay.
// A blocked or delayed tick drops every engine field, even if a model was passed in.
export function toPublicUpdate(release, model) {
  const reason = release?.reason || 'withheld';
  if (!release?.compute || !release?.release) {
    return { v: 1, showEngine: false, mode: 'block', reason, status: statusText(reason), kind: null, ...HIDDEN };
  }
  if (!model) {
    return {
      v: 1,
      showEngine: false,
      mode: release.decision?.mode || 'block',
      reason: 'thinking',
      status: statusText('thinking'),
      kind: null,
      ...HIDDEN,
    };
  }
  return {
    v: 1,
    showEngine: true,
    mode: model.mode === 'recap' ? 'recap' : 'allow',
    reason,
    status: statusText(model.mode === 'recap' ? 'own-game-finished' : reason),
    kind: model.kind || (model.mode === 'recap' ? 'recap' : 'live'),
    sentence: model.sentence || null,
    san: model.san || null,
    uci: model.uci || null,
    piece: model.piece || null,
    pieceGlyph: model.pieceGlyph || null,
    evalText: model.evalText || null,
    whitePercent: model.whitePercent ?? null,
    fen: model.fen || null,
    orientation: model.orientation || 'w',
    arrow: model.arrow || null,
    lines: model.lines || null,
    mistakes: model.mistakes || null,
    depth: model.depth ?? null,
    pv: model.pv || null,
  };
}
