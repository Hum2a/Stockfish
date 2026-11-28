// Offscreen document. Stockfish stays here so a service-worker restart does not
// kill a search. The fair-play plan is applied before any search is started,
// and again before a result is shown or sent to the stream relay.
import { Engine } from './engine.js';
import { uciToSan, whiteScore } from './chess-utils.js';
import { collectPlayContext, readBoard } from './board-reader.js';
import { toPublicUpdate, statusText } from './fair-play.js';
import { detectPageState, sameWatchedPage } from './page-state.js';
import { normalizeOverrides, planCommentary, presentEval, runtimeFrom } from './overrides.js';
import { bridgeSnapshot } from './bridge.js';
import {
  buildLiveModel, buildRecapModel, fenForSnapshot, findKeyMistakes,
  positionsFromSans, sideToMoveFromClock,
} from './commentary-format.js';

const RECAP_DEPTH = 8;
const POLL_MS = 800;

const SETTLE_MS = 1200;

const session = {
  running: false,
  tabId: null,
  windowId: null,
  follow: 'tab',
  boardIndex: 0,
  delayMs: 0,
  port: 8080,
  inPage: true,
  relay: true,
  overrides: null,
  animate: true,
  analyseNow: false,
  lastUrl: '',
  loading: false,
  settlingUntil: 0,
  detection: null,
  gameEndedAt: null,
  observedAt: null,
  fen: null,
  orientation: 'w',
  gen: 0,
  lines: new Map(),
  searchingFen: null,
  release: null,
  recapKey: '',
  recapModel: null,
  socket: null,
  queued: null,
};

let engine;
let timer;
let ticking = false;
let pendingOnce = null;

function ensureEngine() {
  if (engine) return;
  engine = new Engine({
    onInfo(job, info) {
      if (!session.running || job.gen !== session.gen) return;
      if (job.once) {
        job.best = info;
        return;
      }
      if (!session.release?.compute) return;
      session.lines.set(info.multipv || 1, info);
      if (session.release.release) publishLive();
    },
    onBestMove(job) {
      if (!job.once || !pendingOnce) return;
      const done = pendingOnce;
      pendingOnce = null;
      done(job.best || null);
    },
  });
}

function halt() {
  session.gen += 1;
  session.lines = new Map();
  session.searchingFen = null;
  if (pendingOnce) {
    const done = pendingOnce;
    pendingOnce = null;
    done(null);
  }
  engine?.stop();
}

function engineOptions(multipv) {
  const engine = runtimeFrom(session.overrides).engine;
  return {
    depth: engine.depth,
    movetime: engine.movetime,
    multipv: multipv || engine.multipv,
    threads: engine.threads,
    hash: engine.hash,
  };
}

function analyseLive(fen) {
  if (!session.forceSearch && session.searchingFen === fen && session.lines.size) return;
  session.forceSearch = false;
  ensureEngine();
  halt();
  const gen = session.gen + 1;
  session.gen = gen;
  session.searchingFen = fen;
  engine.analyse({ fen, ...engineOptions(), gen, once: false });
}

function searchOnce(fen) {
  ensureEngine();
  halt();
  const gen = session.gen + 1;
  session.gen = gen;
  const options = engineOptions(1);
  const limit = runtimeFrom(session.overrides).settings.limit;
  const job = {
    fen,
    depth: limit === 'depth' ? options.depth : RECAP_DEPTH,
    movetime: options.movetime,
    multipv: 1,
    threads: options.threads,
    hash: options.hash,
    gen,
    once: true,
    best: null,
  };
  return new Promise((resolve) => {
    const waitMs = job.movetime ? Math.min(130000, Math.max(Number(job.movetime) + 1500, 1000)) : 20000;
    const timerId = setTimeout(() => {
      if (pendingOnce) {
        pendingOnce = null;
        engine?.stop();
        resolve(job.best || null);
      }
    }, waitMs);
    pendingOnce = (info) => {
      clearTimeout(timerId);
      resolve(info);
    };
    engine.analyse(job);
  });
}

let port;
let askSeq = 0;

function enginePort() {
  if (port) return port;
  port = chrome.runtime.connect({ name: 'engine-host' });
  port.onDisconnect.addListener(() => { port = null; });
  return port;
}

function ask(type, extra) {
  const id = ++askSeq;
  return new Promise((resolve, reject) => {
    const current = enginePort();
    const timer = setTimeout(() => {
      current.onMessage.removeListener(onMessage);
      reject(new Error('The extension worker did not answer.'));
    }, 8000);
    function onMessage(msg) {
      if (msg?.id !== id) return;
      clearTimeout(timer);
      current.onMessage.removeListener(onMessage);
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg);
    }
    current.onMessage.addListener(onMessage);
    current.postMessage({ id, type, ...extra });
  });
}

function persist(state) {
  try { enginePort().postMessage({ type: 'state', state }); } catch { /* worker restart opens a new port on the next tick */ }
}

function currentBridge(model) {
  if (!session.lastCtx) {
    return {
      blocked: true,
      reason: 'checking',
      status: statusText('checking'),
      fen: null,
      placement: null,
      moves: null,
      players: null,
      analysis: null,
      showEngine: false,
    };
  }
  return bridgeSnapshot({
    ctx: session.lastCtx,
    board: session.lastBoard,
    analysis: model,
    overrides: session.overrides,
  });
}

function emit(release, model) {
  const bridge = currentBridge(release?.release ? model : null);
  session.bridge = bridge;
  const payload = toPublicUpdate(release, presentEval(model, session.overrides, session.fen));
  if (session.detection?.kind) payload.kind = session.detection.kind;
  payload.animate = session.animate !== false;
  if (session.overrideIgnored) {
    payload.overrideIgnored = session.overrideIgnored;
    payload.status = `${statusText(session.overrideIgnored)} The page override is ignored.`;
  }
  persist({
    commentaryState: {
      running: session.running,
      payload,
      updatedAt: Date.now(),
      tabId: session.tabId,
      windowId: session.windowId,
      follow: session.follow,
      url: session.lastUrl,
      detection: session.detection,
      inPage: session.inPage,
      overrideIgnored: session.overrideIgnored || null,
      bridge,
    },
  });
  if (session.inPage && session.tabId && chrome.tabs?.sendMessage) {
    chrome.tabs.sendMessage(session.tabId, { type: 'commentary-render', payload }).catch(() => {});
  }
  if (session.relay) relay(payload);
}

function publishLive() {
  if (!session.release?.compute || !session.fen) {
    emit(session.release || { compute: false, release: false, reason: 'withheld' }, null);
    return;
  }
  const model = buildLiveModel(session.fen, [...session.lines.values()], session.orientation || 'w');
  emit(session.release, model);
}

function applyRuntime(raw) {
  const runtime = runtimeFrom(raw);
  const wasInPage = session.inPage;
  if (session.port !== runtime.port) {
    try { session.socket?.close(); } catch { /* already closed */ }
    session.socket = null;
    session.queued = null;
  }
  session.overrides = runtime.settings;
  session.follow = runtime.follow;
  session.delayMs = runtime.delayMs;
  session.port = runtime.port;
  session.relay = runtime.relay;
  session.animate = runtime.animate;
  if (wasInPage && !runtime.inPage) clearTabCard(session.tabId);
  session.inPage = runtime.inPage;
  remember();
}

function relay(payload) {
  const packet = JSON.stringify({ type: 'publish', payload });
  const send = () => {
    if (session.socket?.readyState === WebSocket.OPEN) session.socket.send(packet);
    else session.queued = packet;
  };
  if (!session.socket || session.socket.readyState === WebSocket.CLOSING || session.socket.readyState === WebSocket.CLOSED) {
    try { session.socket = new WebSocket(`ws://127.0.0.1:${session.port}/commentary`); }
    catch { return; }
    session.socket.onopen = () => {
      if (session.queued && session.socket?.readyState === WebSocket.OPEN) session.socket.send(session.queued);
      session.queued = null;
    };
    session.socket.onerror = () => {};
  }
  send();
}

function merge(boardResults, playResults) {
  const entries = [];
  const count = Math.max(boardResults?.length || 0, playResults?.length || 0);
  for (let i = 0; i < count; i++) entries.push({ board: boardResults?.[i]?.result, play: playResults?.[i]?.result });
  const boardEntry = entries.find((e) => e.board && (e.board.placement || e.board.fen) && !e.board.transient)
    || entries.find((e) => e.board?.transient)
    || entries.find((e) => e.board?.boardCount);
  const top = entries.find((e) => e.play?.top) || entries[0] || {};
  const play = boardEntry?.play || {};
  const topPlay = top.play || {};
  return {
    board: boardEntry?.board || null,
    play: {
      username: play.username || topPlay.username || null,
      players: play.players?.length ? play.players : (topPlay.players || []),
      gameOver: play.gameOver != null ? play.gameOver : (topPlay.gameOver ?? null),
      moves: play.moves?.length ? play.moves : (topPlay.moves || []),
      result: play.result || topPlay.result || null,
      runningClock: play.runningClock || topPlay.runningClock || null,
      href: play.href || topPlay.href || '',
      loggedOut: play.loggedOut === true || topPlay.loggedOut === true,
      spectating: play.spectating === true || topPlay.spectating === true,
      puzzleUi: play.puzzleUi === true || topPlay.puzzleUi === true,
      hasBoard: play.hasBoard === true || topPlay.hasBoard === true,
    },
    hasBoard: Boolean(
      (boardEntry?.board && (boardEntry.board.placement || boardEntry.board.fen || boardEntry.board.boardCount || boardEntry.board.transient))
      || play.hasBoard
      || topPlay.hasBoard,
    ),
  };
}

function remember() {
  if (!session.running) return;
  persist({
    commentaryTarget: {
      running: true,
      tabId: session.tabId,
      windowId: session.windowId,
      follow: session.follow,
      boardIndex: session.boardIndex,
      delayMs: session.delayMs,
      port: session.port,
      inPage: session.inPage,
      relay: session.relay,
      overrides: session.overrides,
    },
  });
}

function hold(reason = 'checking') {
  session.lastCtx = null;
  session.lastBoard = null;
  session.detection = { kind: 'unsure', label: 'Looking at the position…', reason, page: 'unknown' };
  halt();
  emit({ compute: false, release: false, reason }, null);
}

function clearTabCard(tabId) {
  if (!session.inPage || !tabId) return;
  persist({ clearTabId: tabId });
  if (chrome.tabs?.sendMessage) chrome.tabs.sendMessage(tabId, { type: 'commentary-render', payload: null }).catch(() => {});
}

function retarget(tabId, href, markLoading) {
  const previousTabId = session.tabId;
  session.navs = (session.navs || 0) + 1;
  if (previousTabId && previousTabId !== tabId) clearTabCard(previousTabId);
  session.tabId = tabId;
  session.lastUrl = href || '';
  if (markLoading) session.loading = true;
  session.loadEpisode = Date.now();
  session.settlingUntil = Date.now() + SETTLE_MS;
  session.fen = null;
  session.gameEndedAt = null;
  session.observedAt = null;
  session.recapKey = '';
  session.recapModel = null;
  session.release = null;
  hold('checking');
  remember();
}

function noteLocation(tabId, href) {
  if (!session.running || tabId !== session.tabId || !href) return;
  if (!session.lastUrl || sameWatchedPage(session.lastUrl, href)) {
    session.lastUrl = href;
    return;
  }
  retarget(tabId, href, false);
}

async function syncLoading() {
  if (session.loading && Date.now() - (session.loadEpisode || 0) > 1200) session.loading = false;
}

async function syncFollow() {
  if (!session.running || session.follow !== 'window' || !Number.isInteger(session.windowId)) return;
  let tabs = [];
  try { tabs = await chrome.tabs.query({ windowId: session.windowId, active: true }); } catch { return; }
  const active = tabs[0];
  if (!active?.id || active.id === session.tabId) return;
  retarget(active.id, active.url || '', active.status === 'loading');
}

function staleRead() {
  const err = new Error('Target changed while reading.');
  err.stale = true;
  return err;
}

async function readPage() {
  const targetTabId = session.tabId;
  const targetNav = session.navs || 0;
  const response = await ask('read', { tabId: targetTabId, boardIndex: session.boardIndex });
  if (!session.running || targetTabId !== session.tabId || targetNav !== (session.navs || 0)) throw staleRead();
  return merge(response.boards, response.plays);
}

function planFrom(merged) {
  if (merged.board?.transient) return null;
  const orientation = merged.board?.orientation === 'b' ? 'b' : 'w';
  const turn = sideToMoveFromClock(orientation, merged.play.runningClock);
  const fen = fenForSnapshot({
    fen: merged.board?.fen,
    placement: merged.board?.placement,
    moves: merged.play.moves,
    turn,
  });
  const plan = planCommentary(session, {
    now: Date.now(),
    fen,
    orientation,
    analyseNow: session.analyseNow,
    overrides: session.overrides,
    ctx: {
      url: merged.play.href || session.lastUrl,
      username: merged.play.username,
      players: merged.play.players,
      gameOver: merged.play.gameOver,
      result: merged.play.result,
      moves: merged.play.moves,
      loggedOut: merged.play.loggedOut,
      spectating: merged.play.spectating,
      puzzleUi: merged.play.puzzleUi,
      hasBoard: merged.hasBoard,
    },
  });
  session.lastCtx = {
    url: merged.play.href || session.lastUrl,
    username: merged.play.username,
    players: merged.play.players,
    gameOver: merged.play.gameOver,
    result: merged.play.result,
    moves: merged.play.moves,
    loggedOut: merged.play.loggedOut,
    spectating: merged.play.spectating,
    puzzleUi: merged.play.puzzleUi,
    hasBoard: merged.hasBoard,
  };
  session.lastBoard = merged.board;
  session.analyseNow = false;
  session.gameEndedAt = plan.gameEndedAt;
  session.observedAt = plan.observedAt;
  session.fen = plan.fen;
  session.orientation = plan.orientation || orientation;
  session.animate = plan.animate !== false;
  session.overrideIgnored = plan.overrideIgnored || null;
  session.release = plan.release;
  if (merged.play.href) session.lastUrl = merged.play.href;
  const detected = detectPageState({
    url: merged.play.href || session.lastUrl,
    username: merged.play.username,
    players: merged.play.players,
    gameOver: merged.play.gameOver,
    loggedOut: merged.play.loggedOut,
    spectating: merged.play.spectating,
    puzzleUi: merged.play.puzzleUi,
    hasBoard: merged.hasBoard,
  });
  session.detection = {
    ...detected,
    reason: plan.release?.reason || detected.reason,
    label: plan.overrideIgnored
      ? `${statusText(plan.overrideIgnored)} The page override is ignored.`
      : statusText(plan.release?.reason || detected.decision?.reason),
    decision: plan.decision || detected.decision,
    overrideIgnored: plan.overrideIgnored || null,
    detectedKind: detected.kind,
    players: merged.play.players || [],
    moveCount: (merged.play.moves || []).length,
    result: merged.play.result || null,
    gameOver: merged.play.gameOver,
  };
  return { plan, moves: merged.play.moves || [], detected: session.detection };
}

async function stillRecap() {
  try {
    const merged = await readPage();
    // A piece sliding between squares is not a new game. Keep the recap.
    if (merged.board?.transient) return session.running;
    const fresh = planFrom(merged);
    return fresh?.plan.action === 'recap';
  } catch {
    return false;
  }
}

async function buildRecap(moves, finalFen) {
  const key = `${(moves || []).join(' ')}|${finalFen || ''}`;
  if (session.recapKey === key && session.recapModel) return session.recapModel;
  session.recapKey = key;
  session.recapModel = null;
  const positions = positionsFromSans(moves || []);
  if (!positions) {
    if (!finalFen) return null;
    const info = await searchOnce(finalFen);
    if (session.recapKey !== key || !info?.pv?.length) return null;
    session.recapModel = buildRecapModel({ mistakes: [], finalModel: buildLiveModel(finalFen, [info], session.orientation) });
    return session.recapModel;
  }
  const searched = [];
  const list = positions.slice(0, 160);
  for (const pos of list) {
    if (!session.running || session.recapKey !== key) return null;
    searched.push(await searchOnce(pos.fenBefore));
    const still = await stillRecap();
    if (!still) {
      session.recapKey = '';
      return null;
    }
  }
  if (!session.running || session.recapKey !== key) return null;
  const last = await searchOnce(positions.at(-1).fenAfter);
  if (!session.running || session.recapKey !== key) return null;
  const rows = positions.slice(0, 160).map((pos, i) => {
    const before = searched[i];
    const after = searched[i + 1] || last;
    return {
      ply: pos.ply,
      san: pos.san,
      label: pos.label,
      mover: pos.mover,
      bestSan: before?.pv?.[0] ? uciToSan(pos.fenBefore, before.pv[0]) : null,
      evalBefore: before ? whiteScore(before, pos.fenBefore.split(' ')[1]) : null,
      evalAfter: after ? whiteScore(after, pos.fenAfter.split(' ')[1]) : null,
    };
  });
  const finalInfo = last?.pv?.length ? last : null;
  session.recapModel = buildRecapModel({
    mistakes: findKeyMistakes(rows),
    finalModel: finalInfo ? buildLiveModel(positions.at(-1).fenAfter, [finalInfo], session.orientation) : null,
  });
  return session.recapModel;
}

async function tick() {
  if (!session.running || ticking) return;
  ticking = true;
  try {
    await syncFollow();
    await syncLoading();
    if (!session.running) return;
    if (session.loading || Date.now() < (session.settlingUntil || 0)) {
      hold('checking');
      return;
    }
    let read;
    try { read = planFrom(await readPage()); }
    catch (err) {
      if (err?.stale) return;
      const closed = /no tab|closed|invalid tab|frame/i.test(String(err?.message || ''));
      const reason = closed ? 'tab-closed' : 'read-error';
      session.lastCtx = null;
      session.lastBoard = null;
      session.detection = { kind: 'unsure', label: statusText(reason), reason };
      halt();
      emit({ compute: false, release: false, reason }, null);
      return;
    }
    if (!read) return;
    const { plan, moves } = read;
    if (plan.action === 'stop' || plan.action === 'wait') {
      halt();
      session.recapKey = '';
      session.recapModel = null;
      emit(plan.release, null);
      return;
    }
    if (plan.action === 'recap') {
      if (!plan.release.release) emit(plan.release, null);
      const model = await buildRecap(moves, plan.fen);
      let fresh;
      try { fresh = planFrom(await readPage()); }
      catch (err) {
        if (err?.stale) return;
        fresh = null;
      }
      if (!fresh || fresh.plan.action !== 'recap' || !fresh.plan.release.compute) {
        halt();
        session.recapModel = null;
        emit(fresh?.plan.release || { compute: false, release: false, reason: 'own-game-ongoing' }, null);
        return;
      }
      if (fresh.plan.release.release && model && session.recapKey) emit(fresh.plan.release, model);
      else emit(fresh.plan.release, null);
      return;
    }
    session.recapKey = '';
    session.recapModel = null;
    if (plan.action === 'analyse' || (session.forceSearch && plan.action === 'keep' && plan.fen)) analyseLive(plan.fen);
    if (plan.release.release) publishLive();
    else emit(plan.release, null);
  } finally {
    ticking = false;
  }
}

function begin(message) {
  session.running = true;
  session.tabId = message.tabId;
  session.windowId = Number.isInteger(message.windowId) ? message.windowId : null;
  session.boardIndex = Number.isInteger(message.boardIndex) ? message.boardIndex : 0;
  session.inPage = true;
  applyRuntime(message.overrides);
  if (message.overrides == null && (message.follow === 'window' || message.follow === 'tab')) session.follow = message.follow;
  if (Number.isFinite(Number(message.delayMs)) && message.overrides == null) session.delayMs = Math.max(0, Number(message.delayMs) || 0);
  if (message.port && message.overrides == null) session.port = Number(message.port) || 8080;
  if (message.inPage === false && message.overrides == null) session.inPage = false;
  if (message.relay === false && message.overrides == null) session.relay = false;
  session.lastUrl = '';
  session.navs = 0;
  session.loading = false;
  session.loadEpisode = 0;
  session.startedAt = Date.now();
  session.settlingUntil = 0;
  session.gameEndedAt = null;
  session.observedAt = null;
  session.fen = null;
  session.frozenFen = null;
  session.analyseNow = false;
  session.overrideIgnored = null;
  session.release = null;
  session.recapKey = '';
  session.recapModel = null;
  hold('checking');
  remember();
  if (timer) clearInterval(timer);
  timer = setInterval(() => { tick(); }, POLL_MS);
  tick();
}

function shutdown() {
  session.running = false;
  if (timer) clearInterval(timer);
  timer = null;
  halt();
  const payload = toPublicUpdate({ compute: false, release: false, reason: 'stopped' }, null);
  if (session.tabId && chrome.tabs?.sendMessage) chrome.tabs.sendMessage(session.tabId, { type: 'commentary-render', payload: null }).catch(() => {});
  if (session.relay) relay(payload);
  session.detection = { kind: 'unsure', label: 'Commentary is off.', reason: 'stopped' };
  persist({
    commentaryState: { running: false, payload, updatedAt: Date.now(), tabId: session.tabId, detection: session.detection },
    commentaryTarget: null,
  });
  try { session.socket?.close(); } catch { /* already closed */ }
  session.socket = null;
  chrome.offscreen.closeDocument().catch(() => {});
}

function onTabUpdated(tabId, info, tab) {
  if (!session.running || !tab) return;
  if (session.follow === 'window' && tab.windowId === session.windowId && tab.active && tabId !== session.tabId) {
    retarget(tabId, info.url || tab.url || '', info.status === 'loading');
    return;
  }
  if (tabId !== session.tabId) return;
  if (info.url) noteLocation(session.tabId, info.url);
  if (info.status === 'loading') {
    session.loading = true;
    session.loadEpisode = Date.now();
    session.fen = null;
    session.gameEndedAt = null;
    session.observedAt = null;
    session.recapKey = '';
    session.recapModel = null;
    hold('checking');
  }
  if (info.status === 'complete') session.loading = false;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'commentary-location') {
    noteLocation(sender.tab?.id, message.href);
    return;
  }
  if (message?.type === 'commentary-tab-updated') {
    onTabUpdated(message.tabId, message.info || {}, message.tabInfo || {});
    return;
  }
  if (message?.type === 'commentary-tab-activated') {
    if (session.running && session.follow === 'window' && message.windowId === session.windowId && message.tabId !== session.tabId) {
      retarget(message.tabId, '', true);
    }
    return;
  }
  if (message?.type === 'commentary-tab-removed') {
    if (!session.running || message.tabId !== session.tabId) return;
    const next = message.replacement;
    if (session.follow === 'window' && Number.isInteger(next?.id) && next.id !== message.tabId) {
      retarget(next.id, next.url || '', next.status === 'loading');
      return;
    }
    shutdown();
    return;
  }
  if (message?.target !== 'engine-host') return;
  if (message.type === 'commentary-ping') respond({ ok: true });
  else if (message.type === 'commentary-start') { begin(message); respond({ ok: true }); }
  else if (message.type === 'commentary-settings') {
    const before = JSON.stringify(engineOptions());
    applyRuntime(message.overrides);
    if (JSON.stringify(engineOptions()) !== before) {
      session.forceSearch = true;
      session.searchingFen = null;
      session.lines = new Map();
      halt();
    }
    respond({ ok: true });
    tick();
  }
  else if (message.type === 'commentary-analyse-now') {
    session.analyseNow = true;
    respond({ ok: true });
    tick();
  }
  else if (message.type === 'commentary-stop') { shutdown(); respond({ ok: true }); }
  else respond({ error: 'Unknown commentary request.' });
  return true;
});

