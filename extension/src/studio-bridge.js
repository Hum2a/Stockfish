// A narrowly scoped bridge only on our studio origins. Never accepts arbitrary
// script, URLs, or extension commands from the website. Tab ids are checked
// again in the service worker, and only after this origin has been allowed.
const TYPES = new Set([
  'tracker-read', 'tracker-stop', 'tracker-ping',
  'bridge-status', 'bridge-request-consent', 'bridge-tabs', 'bridge-watch', 'bridge-read', 'bridge-stop',
]);

window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const msg = event.data;
  if (msg?.channel !== 'stockfish-tracker-request' || typeof msg.id !== 'string' || msg.id.length > 80) return;
  if (!TYPES.has(msg.type)) return;
  if ((msg.type === 'tracker-read' || msg.type === 'tracker-stop') && (typeof msg.session !== 'string' || !/^[a-f0-9-]{36}$/.test(msg.session))) return;
  const tabId = Number.isInteger(msg.tabId) ? msg.tabId : null;
  const windowId = Number.isInteger(msg.windowId) ? msg.windowId : null;
  const follow = msg.follow === 'window' ? 'window' : 'tab';
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type: msg.type, session: msg.session, tabId, windowId, follow });
  } catch {
    response = { error: 'Extension disconnected. Reload the studio after reloading the extension.' };
  }
  window.postMessage({ channel: 'stockfish-tracker-response', id: msg.id, response }, location.origin);
});
