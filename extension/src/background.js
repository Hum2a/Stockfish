import { looksLikeFen } from './chess-utils.js';
import { inspectBoard } from './inspect.js';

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

export async function handleCommentaryMessage(message, sender) {
  if (message.type === 'commentary-stop') {
    try { await chrome.runtime.sendMessage({ target: 'engine-host', type: 'commentary-stop' }); } catch { /* host already closed */ }
    return { ok: true };
  }
  if (message.type !== 'commentary-start') throw new Error('Unknown commentary request.');
  if (!popupSender(sender)) throw new Error('Start commentary from the extension toolbar button.');
  if (!Number.isInteger(message.tabId)) throw new Error('Open the chess tab, then start commentary.');
  await ensureEngineHost();
  await sendToEngine({
    type: 'commentary-start',
    tabId: message.tabId,
    boardIndex: message.boardIndex || 0,
    delayMs: message.delayMs || 0,
    port: message.port || 8080,
    inPage: message.inPage !== false,
    relay: message.relay !== false,
  });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || message.target === 'engine-host') return false;
  if (message.type === 'commentary-start' || message.type === 'commentary-stop') {
    handleCommentaryMessage(message, sender).then(respond, (err) => respond({ error: err.message || 'Commentary failed.' }));
    return true;
  }
  if (!['tracker-ping', 'tracker-inspect', 'tracker-start', 'tracker-read', 'tracker-stop'].includes(message.type)) return false;
  handleTrackerMessage(message, sender).then(respond, (err) => respond({ error: err.message || 'Could not read this board.' }));
  return true;
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const sessions = await chrome.storage.session.get(null);
  const keys = Object.entries(sessions).filter(([key, saved]) => key.startsWith('tracker:') && (saved.viewerTabId === tabId || saved.sourceTabId === tabId)).map(([key]) => key);
  if (keys.length) await chrome.storage.session.remove(keys);
});
