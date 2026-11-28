// Manual overrides for commentary. Auto keeps the detected behaviour.
// Nothing here can turn the engine on during the logged-in user's own
// ongoing game: planCommentary drops every override in that case.
import { checkPosition, fenWithTurn, whitePercent } from './chess-utils.js';
import { fenFromSanList, formatCommentaryEval } from './commentary-format.js';
import { decideFairPlay, planTick, releaseForContext, userIsPlayer } from './fair-play.js';

export const OVERRIDE_DEFAULTS = {
  follow: 'auto',
  page: 'auto',
  orientation: 'auto',
  turn: 'auto',
  position: 'auto',
  fenText: '',
  pgnText: '',
  analysis: 'auto',
  limit: 'auto',
  limitValue: 12,
  multipv: 'auto',
  threads: 'auto',
  hash: 'auto',
  evalPerspective: 'auto',
  evalFormat: 'auto',
  card: 'auto',
  animate: 'auto',
  delay: 'auto',
  delaySec: 0,
  recap: 'auto',
  relay: 'auto',
  port: 8080,
};

const ENUMS = {
  follow: ['auto', 'tab', 'window'],
  page: ['auto', 'spectating', 'broadcast', 'analysis', 'review', 'off'],
  orientation: ['auto', 'w', 'b'],
  turn: ['auto', 'w', 'b'],
  position: ['auto', 'fen', 'pgn', 'freeze'],
  analysis: ['auto', 'pause', 'freeze', 'demand'],
  limit: ['auto', 'depth', 'movetime'],
  multipv: ['auto', 1, 2, 3, 4, 5],
  threads: ['auto', 1, 2, 4, 8],
  hash: ['auto', 16, 32, 64, 128, 256, 512],
  evalPerspective: ['auto', 'white', 'stm'],
  evalFormat: ['auto', 'pawns', 'cp'],
  card: ['auto', 'show', 'hide'],
  animate: ['auto', 'on', 'off'],
  delay: ['auto', 'custom'],
  recap: ['auto', 'on', 'off'],
  relay: ['auto', 'on', 'off'],
};

function pick(value, allowed, fallback) {
  if (allowed.includes(value)) return value;
  const asNumber = Number(value);
  return allowed.includes(asNumber) ? asNumber : fallback;
}

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function normalizeOverrides(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const settings = { ...OVERRIDE_DEFAULTS };
  for (const [key, allowed] of Object.entries(ENUMS)) settings[key] = pick(source[key], allowed, OVERRIDE_DEFAULTS[key]);
  settings.fenText = String(source.fenText || '').slice(0, 400);
  settings.pgnText = String(source.pgnText || '').slice(0, 8000);
  settings.limitValue = clampInt(source.limitValue, 1, 120000, OVERRIDE_DEFAULTS.limitValue);
  settings.delaySec = clampInt(source.delaySec, 0, 600, 0);
  settings.port = clampInt(source.port, 1, 65535, 8080);
  return settings;
}

export function overridesAreAuto(raw) {
  const settings = normalizeOverrides(raw);
  return Object.entries(OVERRIDE_DEFAULTS).every((entry) => {
    const key = entry[0];
    if (key === 'fenText' || key === 'pgnText' || key === 'limitValue' || key === 'delaySec' || key === 'port') return true;
    return settings[key] === OVERRIDE_DEFAULTS[key];
  });
}

export function runtimeFrom(raw) {
  const settings = normalizeOverrides(raw);
  const delayMs = settings.delay === 'custom' ? settings.delaySec * 1000 : 0;
  let depth = 12;
  let movetime = null;
  if (settings.limit === 'depth') depth = clampInt(settings.limitValue, 1, 40, 12);
  if (settings.limit === 'movetime') movetime = clampInt(settings.limitValue, 50, 120000, 1000);
  return {
    settings,
    follow: settings.follow === 'window' ? 'window' : 'tab',
    delayMs,
    port: settings.port,
    inPage: settings.card !== 'hide',
    relay: settings.relay !== 'off',
    animate: settings.animate !== 'off',
    engine: {
      depth,
      movetime,
      multipv: settings.multipv === 'auto' ? 3 : settings.multipv,
      threads: settings.threads === 'auto' ? null : settings.threads,
      hash: settings.hash === 'auto' ? null : settings.hash,
    },
  };
}

// The fair-play gate's own ongoing game. Page, position, and engine overrides
// are ignored while this is set.
export function ownOngoingLock(ctx = {}) {
  const decision = decideFairPlay(ctx);
  if (decision.reason === 'own-game-ongoing' || decision.reason === 'own-game-unsure') {
    return { locked: true, reason: decision.reason };
  }
  return { locked: false, reason: null };
}

function applyPageOverride(base, page, ctx) {
  if (page === 'auto') return base;
  if (page === 'off') return { mode: 'block', reason: 'override-off', compute: false };
  if (page === 'spectating') return { mode: 'allow', reason: 'spectating', compute: true };
  if (page === 'broadcast') return { mode: 'allow', reason: 'broadcast', compute: true };
  if (page === 'analysis') return { mode: 'allow', reason: 'analysis-board', compute: true };
  if (page === 'review') {
    if (userIsPlayer(ctx.username, ctx.players) === true && ctx.gameOver === true) {
      return { mode: 'recap', reason: 'own-game-finished', compute: true };
    }
    return { mode: 'allow', reason: 'finished-game', compute: true };
  }
  return base;
}

function applyRecapOverride(decision, recap, ctx) {
  if (!decision.compute || decision.mode === 'block' || recap === 'auto') return decision;
  if (recap === 'off' && decision.mode === 'recap') return { mode: 'allow', reason: 'finished-game', compute: true };
  if (recap === 'on' && ctx.gameOver === true) {
    return { mode: 'recap', reason: decision.reason === 'own-game-finished' ? 'own-game-finished' : 'finished-game', compute: true };
  }
  return decision;
}

export function fenFromPgn(text) {
  const body = String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\b(?:1-0|0-1|1\/2-1\/2|\*)\b/g, ' ');
  const sans = body.split(/\s+/).filter((token) => token && !/^[?!]+$/.test(token));
  return fenFromSanList(sans);
}

function withTurn(fen, turn) {
  if (!fen || (turn !== 'w' && turn !== 'b')) return fen;
  if (fen.split(' ')[1] === turn) return fen;
  return fenWithTurn(fen, turn);
}

function resolveFen(state, input, settings) {
  const pageFen = input.fen || null;
  let fen = pageFen;
  let bad = false;
  if (settings.position === 'fen') {
    const text = settings.fenText.trim();
    fen = text && !checkPosition(text) ? text : null;
    bad = !fen;
    state.frozenFen = null;
  } else if (settings.position === 'pgn') {
    fen = fenFromPgn(settings.pgnText);
    bad = !fen;
    state.frozenFen = null;
  } else if (settings.position === 'freeze') {
    if (!state.frozenFen && pageFen) state.frozenFen = pageFen;
    fen = state.frozenFen || null;
    bad = false;
  } else {
    state.frozenFen = null;
  }
  if (fen && (settings.turn === 'w' || settings.turn === 'b')) fen = withTurn(fen, settings.turn);
  if (settings.analysis === 'freeze' && state.fen) fen = withTurn(state.fen, settings.turn);
  return { fen, bad };
}

export function planCommentary(state, input = {}) {
  const settings = normalizeOverrides(input.overrides);
  const ctx = input.ctx || {};
  const orientation = settings.orientation === 'w' || settings.orientation === 'b'
    ? settings.orientation
    : (input.orientation === 'b' ? 'b' : 'w');
  const animate = settings.animate !== 'off';
  const lock = ownOngoingLock(ctx);
  if (lock.locked) {
    const decision = { mode: 'block', reason: lock.reason, compute: false };
    return {
      decision,
      release: { decision, compute: false, release: false, reason: lock.reason, overrideIgnored: true },
      gameEndedAt: null,
      observedAt: Number(input.now ?? 0),
      fen: null,
      action: 'stop',
      overrideIgnored: lock.reason,
      orientation,
      animate,
    };
  }
  if (overridesAreAuto(settings) && !input.analyseNow) {
    const plan = planTick(state, { ...input, ctx });
    return { ...plan, overrideIgnored: null, orientation, animate };
  }
  const resolved = resolveFen(state, input, settings);
  const now = Number(input.now ?? 0);
  let decision = applyRecapOverride(applyPageOverride(decideFairPlay(ctx), settings.page, ctx), settings.recap, ctx);
  if (resolved.bad) decision = { mode: 'block', reason: 'bad-position', compute: false };
  const fen = resolved.fen || null;
  const fenChanged = fen !== (state.fen || null);
  let gameEndedAt = null;
  if (decision.mode === 'recap' && ctx.gameOver === true) gameEndedAt = state.gameEndedAt ?? now;
  const observedAt = fen && !fenChanged ? (state.observedAt ?? now) : now;
  const delayMs = settings.delay === 'custom' ? settings.delaySec * 1000 : Math.max(0, Number(state.delayMs) || 0);
  const release = { ...releaseForContext(ctx, { now, delayMs, observedAt, gameEndedAt, decision }) };
  let action = 'stop';
  if (release.compute && decision.mode === 'recap') action = 'recap';
  else if (release.compute && decision.mode === 'allow' && fen) action = fenChanged ? 'analyse' : 'keep';
  else if (release.compute && decision.mode === 'allow') action = 'wait';
  if (release.compute && settings.analysis === 'pause') {
    action = 'stop';
    release.compute = false;
    release.release = false;
    release.reason = 'paused';
  } else if (release.compute && settings.analysis === 'demand') {
    if (input.analyseNow && fen) action = 'analyse';
    else if (!fenChanged && state.searchingFen && state.searchingFen === fen) action = 'keep';
    else {
      action = 'wait';
      release.release = false;
      release.reason = 'analyse-on-demand';
    }
  }
  return { decision, release, gameEndedAt, observedAt, fen, action, overrideIgnored: null, orientation, animate };
}

function scoreText(score, asCp) {
  if (!score || (score.type !== 'cp' && score.type !== 'mate')) return '';
  if (score.type === 'mate') return `mate in ${Math.abs(score.value)}`;
  if (asCp) {
    const value = Math.round(score.value);
    return (value > 0 ? '+' : '') + String(value);
  }
  return formatCommentaryEval(score);
}

export function presentEval(model, raw, fen) {
  if (!model) return model;
  const settings = normalizeOverrides(raw);
  const turn = String(fen || model.fen || '').split(' ')[1] === 'b' ? 'b' : 'w';
  const flip = settings.evalPerspective === 'stm' && turn === 'b';
  const asCp = settings.evalFormat === 'cp';
  const asPawns = settings.evalFormat === 'pawns';
  if (!flip && !asCp && !asPawns) return model;
  const paint = (score) => {
    const shown = flip && score ? { type: score.type, value: -score.value } : score;
    return {
      score: shown,
      evalText: scoreText(shown, asCp),
      whitePercent: shown ? whitePercent(shown) : null,
    };
  };
  const lines = (model.lines || []).map((line) => ({ ...line, ...paint(line.score) }));
  const next = { ...model, lines };
  if (lines[0]) {
    next.evalText = lines[0].evalText;
    next.whitePercent = lines[0].whitePercent;
  }
  return next;
}
