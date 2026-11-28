import { inspectBoard, activeChessTab, requestTabAccess } from './inspect.js';
import { demoLiveModel } from './commentary-format.js';

const { renderCard } = globalThis.StockfishCard;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

if (params.get('demo')) {
  $('source').textContent = 'chess.com · spectating';
  $('fair').textContent = 'Spectating';
  $('arm').disabled = false;
  renderCard($('card'), demoLiveModel());
} else {
  boot();
}

async function boot() {
  let tab;
  try {
    tab = await activeChessTab();
    const result = await inspectBoard(tab.id);
    if (result.error && !result.boardCount) throw new Error(result.error);
    $('source').textContent = `${result.host || 'Selected tab'} · ${result.boardCount} board${result.boardCount === 1 ? '' : 's'} detected`;
    $('board').replaceChildren(...Array.from({ length: result.boardCount }, (_, i) => new Option(`Board ${i + 1}`, String(i))));
    $('start').disabled = false;
    $('arm').disabled = false;
  } catch (err) {
    $('source').textContent = err.message || 'Open a Chess.com analysis, game, or replay tab, then click the extension again.';
    if (tab) $('arm').disabled = false;
  }

  $('open').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('analysis.html') }); window.close(); };
  $('start').onclick = async () => {
    $('start').disabled = true;
    try {
      await requestTabAccess(tab);
      const response = await chrome.runtime.sendMessage({ type: 'tracker-start', tabId: tab.id, boardIndex: Number($('board').value), destination: $('destination').value });
      if (response.error) throw new Error(response.error);
      window.close();
    } catch (err) { $('source').textContent = err.message; $('start').disabled = false; }
  };

  const settings = await chrome.storage.local.get(['commentaryDelay', 'commentaryPort']);
  if (settings.commentaryDelay != null) $('delay').value = settings.commentaryDelay;
  if (settings.commentaryPort) $('port').value = settings.commentaryPort;

  async function refresh() {
    const stored = await chrome.storage.session.get('commentaryState');
    const state = stored.commentaryState;
    if (!state) return;
    $('fair').textContent = state.payload?.status || (state.running ? 'Commentary on' : 'Commentary is off.');
    $('disarm').disabled = !state.running;
    if (state.payload) renderCard($('card'), state.payload);
  }
  await refresh();
  setInterval(refresh, 500);

  $('arm').onclick = async () => {
    if (!tab) return;
    $('arm').disabled = true;
    try {
      await requestTabAccess(tab);
      try { await chrome.permissions.request({ origins: ['http://127.0.0.1/*', 'http://localhost/*'] }); } catch { /* the on-page card still works without the relay */ }
      const delaySec = Math.max(0, Math.min(600, Number($('delay').value) || 0));
      const port = Number($('port').value) || 8080;
      await chrome.storage.local.set({ commentaryDelay: delaySec, commentaryPort: port });
      const response = await chrome.runtime.sendMessage({
        type: 'commentary-start',
        tabId: tab.id,
        boardIndex: Number($('board').value),
        delayMs: delaySec * 1000,
        port,
        inPage: $('inpage').checked,
        relay: $('relay').checked,
      });
      if (response?.error) throw new Error(response.error);
      $('disarm').disabled = false;
      $('fair').textContent = 'Looking at the position…';
    } catch (err) {
      $('fair').textContent = err.message || 'Could not start commentary.';
    } finally {
      $('arm').disabled = false;
    }
  };

  $('disarm').onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'commentary-stop' });
    $('disarm').disabled = true;
    $('fair').textContent = 'Commentary is off.';
    renderCard($('card'), { showEngine: false, reason: 'stopped', status: 'Commentary is off.' });
  };
}
