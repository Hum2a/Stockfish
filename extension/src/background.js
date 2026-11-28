import { looksLikeFen } from './chess-utils.js';
import { collectPlayContext, readBoard } from './board-reader.js';
import { inspectBoard } from './inspect.js';
import { normalizeOverrides, runtimeFrom } from './overrides.js';

export { inspectBoard };

const boardUrl = (query = '') => chrome.runtime.getURL(`analysis.html${query}`);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'analyse-selection',
    title: 'Analyse with Stockfish',
    contexts: ['selection'],
  });
});


chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== 'analyse-selection') return;
  const text = (info.selectionText || '').trim();
  const param = looksLikeFen(text) ? 'fen' : 'pgn';
  chrome.tabs.create({ url: boardUrl(`?${param}=${encodeURIComponent(text)}`) });
});

const sessionKey = (session) => `tracker:${session}`;
const validSession = (session) => typeof session === 'string' && /^[a-f0-9-]{36}$/.test(session);
const popupSender = (sender) => sender.id === chrome.runtime.id && (sender.url || '').split(/[?#]/)[0] === chrome.runtime.getURL('popup.html');

export async function handleTrackerMessage(message, sender) {
  if (message.type === 'tracker-ping') return { available: true, version: chrome.runtime.getManifest().version };
  if (['tracker-inspect', 'tracker-start'].includes(message.type)) {
    if (!popupSender(sender)) throw new Error('Choose the source tab using the extension toolbar button.');
    if (message.type === 'tracker-inspect') return inspectBoard(message.tabId);
    const snapshot = await inspectBoard(message.tabId, message.boardIndex);
    if (!snapshot.boardCount) throw new Error(snapshot.error || 'No chessboard found.');
    const session = crypto.randomUUID();
    const key = sessionKey(session);
    const saved = { sourceTabId: message.tabId, boardIndex: message.boardIndex, viewerTabId: null };
    await chrome.storage.session.set({ [key]: saved });
    try {
      const target = message.destination === 'website' ? 'https://stockfish.humza.website/' : boardUrl();
      const viewer = await chrome.tabs.create({ url: `${target}#follow=${session}` });
      await chrome.storage.session.set({ [key]: { ...saved, viewerTabId: viewer.id } });
    } catch (err) { await chrome.storage.session.remove(key); throw err; }
    return { ok: true };
  }
  if (!validSession(message.session)) throw new Error('Tracking session not found. Start again from the source tab.');
  const key = sessionKey(message.session);
  const saved = (await chrome.storage.session.get(key))[key];
  if (!saved && message.type === 'tracker-stop') return { ok: true };
  const extensionViewer = sender.id === chrome.runtime.id && sender.url?.split(/[?#]/)[0] === boardUrl();
  if (!saved || (!extensionViewer && sender.tab?.id !== saved.viewerTabId)) throw new Error('Tracking ended. Start again from the source tab.');
  if (message.type === 'tracker-stop') {
    await chrome.storage.session.remove(key);
    return { ok: true };
  }
  if (message.type !== 'tracker-read') throw new Error('Unknown tracking request.');
  try { return await inspectBoard(saved.sourceTabId, saved.boardIndex); }
  catch { throw new Error('Source tab closed or access expired. Click the extension on that tab to reconnect.'); }
}

async function ensureEngineHost() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  await chrome.offscreen.createDocument({
    url: 'engine-host.html',
    reasons: ['WORKERS'],
    justification: 'Run Stockfish for commentary while a spectated or finished game is open.',
  });
}

async function sendToEngine(message) {
  let lastError = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const response = await chrome.runtime.sendMessage({ target: 'engine-host', ...message });
      if (response?.ok) return response;
      lastError = new Error(response?.error || 'Commentary engine did not answer.');
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
  }
  throw lastError || new Error('Commentary engine did not start.');
}

export function tabIsGrantedChess(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && /^(?:www\.)?chess\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

export async function listCommentaryTargets() {
  const tabs = await chrome.tabs.query({});
  let windows = [];
  try {
    if (chrome.windows?.getAll) windows = await chrome.windows.getAll({ populate: false });
  } catch { windows = []; }
  const listed = [];
  for (const tab of tabs) {
    if (tab.id == null || !tab.url || /^(chrome|chrome-extension|edge|about|devtools|brave):/i.test(tab.url)) continue;
    const chess = tabIsGrantedChess(tab.url);
    listed.push({
      id: tab.id,
      windowId: tab.windowId,
      active: !!tab.active,
      title: tab.title || tab.url,
      url: tab.url,
      status: tab.status || 'complete',
      chess,
    });
  }
  const byId = new Map();
  for (const tab of listed) if (!byId.has(tab.windowId)) byId.set(tab.windowId, { id: tab.windowId, focused: false });
  for (const win of windows) {
    const row = byId.get(win.id) || { id: win.id, focused: false };
    row.focused = !!win.focused;
    if (listed.some((tab) => tab.windowId === win.id)) byId.set(win.id, row);
  }
  return { windows: [...byId.values()], tabs: listed };
}

export async function handleCommentaryMessage(message, sender) {
  if (message.type === 'commentary-tabs') {
    if (!popupSender(sender)) throw new Error('Open the extension popup to choose a tab.');
    return listCommentaryTargets();
  }
  if (message.type === 'commentary-stop') {
    try { await chrome.runtime.sendMessage({ target: 'engine-host', type: 'commentary-stop' }); } catch { /* host already closed */ }
    await chrome.storage.session.remove('commentaryTarget');
    return { ok: true };
  }
  if (message.type === 'commentary-settings' || message.type === 'commentary-analyse-now') {
    if (!popupSender(sender)) throw new Error('Change overrides from the extension popup.');
    if (message.type === 'commentary-settings') {
      const overrides = normalizeOverrides(message.overrides);
      if (chrome.storage.local?.set) await chrome.storage.local.set({ commentaryOverrides: overrides });
      try {
        if (typeof chrome.runtime.sendMessage === 'function') {
          await chrome.runtime.sendMessage({ target: 'engine-host', type: 'commentary-settings', overrides });
        }
      } catch { /* commentary is not running */ }
      return { ok: true, overrides };
    }
    try {
      if (typeof chrome.runtime.sendMessage === 'function') {
        await chrome.runtime.sendMessage({ target: 'engine-host', type: 'commentary-analyse-now' });
      }
    } catch { /* commentary is not running */ }
    return { ok: true };
  }
  if (message.type !== 'commentary-start') throw new Error('Unknown commentary request.');
  if (!popupSender(sender)) throw new Error('Start commentary from the extension toolbar button.');
  if (!Number.isInteger(message.tabId)) throw new Error('Choose a tab, then start commentary.');
  let storedOverrides = message.overrides;
  try {
    if (storedOverrides == null && chrome.storage.local?.get) {
      storedOverrides = (await chrome.storage.local.get('commentaryOverrides')).commentaryOverrides;
    }
  } catch { storedOverrides = message.overrides; }
  const runtime = runtimeFrom(storedOverrides);
  const target = {
    running: true,
    type: 'commentary-start',
    tabId: message.tabId,
    windowId: Number.isInteger(message.windowId) ? message.windowId : null,
    follow: runtime.follow,
    boardIndex: message.boardIndex || 0,
    delayMs: runtime.delayMs,
    port: runtime.port,
    inPage: runtime.inPage,
    relay: runtime.relay,
    overrides: runtime.settings,
  };
  await chrome.storage.session.set({ commentaryTarget: target });
  try {
    await ensureEngineHost();
    await sendToEngine(target);
  } catch (err) {
    await chrome.storage.session.remove('commentaryTarget');
    try {
      if (typeof chrome.runtime.sendMessage === 'function') {
        await chrome.runtime.sendMessage({ target: 'engine-host', type: 'commentary-stop' });
      }
    } catch { /* the host never started */ }
    throw err;
  }
  return { ok: true };
}

async function resumeCommentary() {
  try {
    const stored = await chrome.storage.session.get('commentaryTarget');
    const target = stored?.commentaryTarget;
    if (!target?.running || !Number.isInteger(target.tabId)) return;
    await ensureEngineHost();
    await sendToEngine({ ...target, type: 'commentary-start' });
  } catch { /* nothing to resume, or the offscreen document is not available yet */ }
}

async function readChosenTab(tabId, boardIndex) {
  const target = { tabId, allFrames: true };
  const [boards, plays] = await Promise.all([
    chrome.scripting.executeScript({ target, func: readBoard, args: [boardIndex || 0] }),
    chrome.scripting.executeScript({ target, func: collectPlayContext }),
  ]);
  return { boards, plays };
}

function storeCommentary(state) {
  if (Number.isInteger(state?.clearTabId)) {
    chrome.tabs.sendMessage(state.clearTabId, { type: 'commentary-render', payload: null }).catch(() => {});
  }
  const writes = {};
  if (state?.commentaryState) writes.commentaryState = state.commentaryState;
  if (state?.commentaryTarget) writes.commentaryTarget = state.commentaryTarget;
  const view = state?.commentaryState;
  if (view?.inPage && view.tabId) {
    chrome.tabs.sendMessage(view.tabId, { type: 'commentary-render', payload: view.running ? view.payload : null }).catch(() => {});
  }
  const clearing = state?.commentaryTarget === null ? chrome.storage.session.remove('commentaryTarget') : Promise.resolve();
  return clearing.then(() => (Object.keys(writes).length ? chrome.storage.session.set(writes) : null));
}

chrome.runtime.onConnect?.addListener((port) => {
  if (port.name !== 'engine-host') return;
  port.onMessage.addListener((message) => {
    if (message?.type === 'read' && Number.isInteger(message.tabId)) {
      readChosenTab(message.tabId, message.boardIndex).then(
        (read) => port.postMessage({ id: message.id, ok: true, ...read }),
        (err) => port.postMessage({ id: message.id, error: err.message || 'Could not read the tab.' }),
      );
      return;
    }
    if (message?.type === 'state') storeCommentary(message.state).catch(() => {});
  });
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'commentary-state' && message.state && sender.id === chrome.runtime.id) {
    const writes = {};
    if (message.state.commentaryState) writes.commentaryState = message.state.commentaryState;
    if (message.state.commentaryTarget) writes.commentaryTarget = message.state.commentaryTarget;
    const done = message.state.commentaryTarget === null
      ? chrome.storage.session.remove('commentaryTarget')
      : Promise.resolve();
    Promise.resolve(done).then(() => (Object.keys(writes).length ? chrome.storage.session.set(writes) : null)).then(() => respond({ ok: true }), (err) => respond({ error: err.message }));
    return true;
  }
  if (!message || message.target === 'engine-host') return false;
  if (message.type === 'commentary-start' || message.type === 'commentary-stop' || message.type === 'commentary-tabs' || message.type === 'commentary-settings' || message.type === 'commentary-analyse-now') {
    handleCommentaryMessage(message, sender).then(respond, (err) => respond({ error: err.message || 'Commentary failed.' }));
    return true;
  }
  if (!['tracker-ping', 'tracker-inspect', 'tracker-start', 'tracker-read', 'tracker-stop'].includes(message.type)) return false;
  handleTrackerMessage(message, sender).then(respond, (err) => respond({ error: err.message || 'Could not read this board.' }));
  return true;
});
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  const sessions = await chrome.storage.session.get(null);
  const keys = Object.entries(sessions).filter(([key, saved]) => key.startsWith('tracker:') && (saved.viewerTabId === tabId || saved.sourceTabId === tabId)).map(([key]) => key);
  if (keys.length) await chrome.storage.session.remove(keys);
  let replacement = null;
  if (removeInfo && Number.isInteger(removeInfo.windowId) && typeof chrome.tabs.query === 'function') {
    try {
      const tabs = await chrome.tabs.query({ windowId: removeInfo.windowId, active: true });
      const next = tabs.find((tab) => tab.id && tab.id !== tabId);
      if (next) replacement = { id: next.id, url: next.url || '', status: next.status || '' };
    } catch { /* the window closed with the tab */ }
  }
  forwardTab('commentary-tab-removed', { tabId, windowId: removeInfo?.windowId ?? null, replacement });
});

function forwardTab(type, detail) {
  if (typeof chrome.runtime.sendMessage !== 'function') return;
  chrome.runtime.sendMessage({ target: 'engine-host', type, ...detail }).catch(() => {});
}

chrome.tabs.onUpdated?.addListener((tabId, info, tab) => {
  forwardTab('commentary-tab-updated', {
    tabId,
    info,
    tabInfo: { windowId: tab.windowId, active: !!tab.active, url: tab.url || '', status: tab.status || '' },
  });
});

chrome.tabs.onActivated?.addListener((info) => {
  forwardTab('commentary-tab-activated', { tabId: info.tabId, windowId: info.windowId });
});

resumeCommentary();
