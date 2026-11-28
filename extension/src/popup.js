import { inspectBoard, activeChessTab, requestTabAccess } from './inspect.js';
import { demoLiveModel } from './commentary-format.js';

const { renderCard } = globalThis.StockfishCard;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

if (params.get('demo')) {
  $('source').textContent = 'chess.com · spectating';
  $('window').append(new Option('Window 1 · focused', '1'));
  $('target').append(new Option('♟ Chess.com TV', '1'));
  $('fair').textContent = 'Spectating';
  $('arm').disabled = false;
  renderCard($('card'), demoLiveModel());
} else {
  boot();
}

let catalog = { windows: [], tabs: [] };

function tabsInWindow() {
  const windowId = Number($('window').value);
  return catalog.tabs.filter((tab) => tab.windowId === windowId);
}

function chosenTab() {
  const tabs = tabsInWindow();
  if ($('follow-window').checked) return tabs.find((tab) => tab.active) || tabs[0] || null;
  return catalog.tabs.find((tab) => tab.id === Number($('target').value)) || null;
}

function renderTargets() {
  const windows = catalog.windows.length
    ? catalog.windows
    : [...new Map(catalog.tabs.map((tab) => [tab.windowId, { id: tab.windowId, focused: false }])).values()];
  const currentWindow = Number($('window').value) || windows.find((win) => win.focused)?.id || windows[0]?.id;
  const windowIds = windows.map((win) => String(win.id));
  if ([...$('window').options].map((option) => option.value).join(',') !== windowIds.join(',')) {
    $('window').replaceChildren(...windows.map((win) => new Option(`Window ${win.id}${win.focused ? ' · focused' : ''}`, String(win.id))));
  }
  if ([...$('window').options].some((option) => option.value === String(currentWindow))) $('window').value = String(currentWindow);
  const tabs = tabsInWindow();
  const previous = Number($('target').value);
  const tabIds = tabs.map((tab) => String(tab.id));
  if ([...$('target').options].map((option) => option.value).join(',') !== tabIds.join(',')) {
    $('target').replaceChildren(...tabs.map((tab) => {
      let route = '';
      try { route = new URL(tab.url).pathname; } catch { route = ''; }
      return new Option(`${tab.chess ? '♟ ' : ''}${tab.title || tab.url} · ${route}`, String(tab.id));
    }));
  }
  const keep = tabs.find((tab) => tab.id === previous) || tabs.find((tab) => tab.active && tab.chess) || tabs.find((tab) => tab.chess) || tabs.find((tab) => tab.active) || tabs[0];
  if (keep) $('target').value = String(keep.id);
  $('target').disabled = $('follow-window').checked;
  const chosen = chosenTab();
  $('arm').disabled = !chosen;
  if (!chosen) {
    $('source').textContent = 'Open a Chess.com tab, then choose it here.';
    return;
  }
  $('source').textContent = `${chosen.chess ? 'Chess.com' : 'Selected tab'} · ${chosen.title || chosen.url}`;
}

async function boot() {
  let tab;
  try {
    tab = await activeChessTab();
    const result = await inspectBoard(tab.id);
    if (result.error && !result.boardCount) throw new Error(result.error);
    $('board').replaceChildren(...Array.from({ length: result.boardCount }, (_, i) => new Option(`Board ${i + 1}`, String(i))));
    $('start').disabled = false;
  } catch (err) {
    if (!catalog.tabs.length) $('source').textContent = err.message || 'Open a Chess.com analysis, game, or replay tab, then click the extension again.';
  }

  async function loadTargets() {
    const response = await chrome.runtime.sendMessage({ type: 'commentary-tabs' });
    if (response?.error) throw new Error(response.error);
    catalog = { windows: response.windows || [], tabs: response.tabs || [] };
    renderTargets();
    const chosen = chosenTab();
    if (chosen?.chess && !tab) tab = chosen;
  }
  try { await loadTargets(); } catch (err) { $('fair').textContent = err.message || 'Could not list tabs.'; }
  $('window').onchange = renderTargets;
  $('target').onchange = renderTargets;
  $('follow-window').onchange = renderTargets;
  setInterval(() => { loadTargets().catch(() => {}); }, 1000);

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
    const detected = state.detection?.label;
    const status = state.payload?.status;
    $('fair').textContent = detected && status && detected !== status ? `${detected} — ${status}` : (detected || status || (state.running ? 'Commentary on' : 'Commentary is off.'));
    $('disarm').disabled = !state.running;
    if (state.payload) renderCard($('card'), state.payload);
  }
  await refresh();
  setInterval(refresh, 500);

  $('arm').onclick = async () => {
    const chosen = chosenTab();
    if (!chosen) return;
    $('arm').disabled = true;
    try {
      if (!chosen.chess) await requestTabAccess(chosen);
      if ($('relay').checked) {
        try { await chrome.permissions.request({ origins: ['http://127.0.0.1/*', 'http://localhost/*'] }); } catch { /* the on-page card still works without the relay */ }
      }
      const delaySec = Math.max(0, Math.min(600, Number($('delay').value) || 0));
      const port = Number($('port').value) || 8080;
      await chrome.storage.local.set({ commentaryDelay: delaySec, commentaryPort: port });
      const response = await chrome.runtime.sendMessage({
        type: 'commentary-start',
        tabId: chosen.id,
        windowId: chosen.windowId,
        follow: $('follow-window').checked ? 'window' : 'tab',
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
