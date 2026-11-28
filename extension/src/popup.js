import { inspectBoard, activeChessTab, requestTabAccess } from './inspect.js';
import { demoLiveModel } from './commentary-format.js';
import { OVERRIDE_DEFAULTS, normalizeOverrides, runtimeFrom } from './overrides.js';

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
  if ($('ov-follow')?.value === 'window') return tabs.find((tab) => tab.active) || tabs[0] || null;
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
  $('target').disabled = $('ov-follow')?.value === 'window';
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
  bindOverrides();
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

  const saved = await chrome.storage.local.get(['commentaryOverrides', 'commentaryDelay', 'commentaryPort']);
  const initial = normalizeOverrides(saved.commentaryOverrides || {
    ...OVERRIDE_DEFAULTS,
    delay: saved.commentaryDelay ? 'custom' : 'auto',
    delaySec: saved.commentaryDelay || 0,
    port: saved.commentaryPort || 8080,
  });
  writeOverrides(initial);
  syncOverrideFields();

  async function refresh() {
    const stored = await chrome.storage.session.get('commentaryState');
    const state = stored.commentaryState;
    if (!state) return;
    const detected = state.detection?.label;
    const status = state.payload?.status;
    $('fair').textContent = detected && status && detected !== status ? `${detected} — ${status}` : (detected || status || (state.running ? 'Commentary on' : 'Commentary is off.'));
    const ignored = state.overrideIgnored || state.payload?.overrideIgnored;
    $('override-note').hidden = !ignored;
    $('override-note').textContent = ignored ? 'Engine output is off while you are playing. The page override is ignored.' : '';
    $('disarm').disabled = !state.running;
    if (state.payload) renderCard($('card'), state.payload);
  }
  await refresh();
  setInterval(refresh, 500);
  const refreshBridge = async () => {
    const access = (await chrome.storage.local.get('bridgeAccess')).bridgeAccess || {};
    const pending = access.pending;
    $('bridge-pending').textContent = pending
      ? `${pending} wants to list your Chess.com tabs and receive positions from games you are not playing.`
      : 'No analysis board is waiting. Open the board and click Connect Chess.com tabs.';
    $('bridge-allow').hidden = !pending;
    $('bridge-deny').hidden = !pending;
  };
  $('bridge-allow').onclick = async () => {
    const response = await chrome.runtime.sendMessage({ type: 'bridge-allow' });
    if (response?.error) $('bridge-pending').textContent = response.error;
    else await refreshBridge();
  };
  $('bridge-deny').onclick = async () => {
    await chrome.runtime.sendMessage({ type: 'bridge-deny' });
    await refreshBridge();
  };
  $('bridge-add').onclick = async () => {
    const origin = $('bridge-origin').value.trim();
    if (!origin) return;
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        await chrome.permissions.request({ origins: [`${parsed.origin}/*`] });
      }
    } catch { /* a built-in origin needs no extra permission */ }
    const response = await chrome.runtime.sendMessage({ type: 'bridge-add-origin', origin });
    $('bridge-pending').textContent = response?.error || `Allowed ${response?.origins?.at?.(-1) || origin}.`;
    $('bridge-origin').value = '';
  };
  await refreshBridge();

  $('arm').onclick = async () => {
    const chosen = chosenTab();
    if (!chosen) return;
    $('arm').disabled = true;
    try {
      if (!chosen.chess) await requestTabAccess(chosen);
      const overrides = await persistOverrides();
      const runtime = runtimeFrom(overrides);
      if (runtime.relay) {
        try { await chrome.permissions.request({ origins: ['http://127.0.0.1/*', 'http://localhost/*'] }); } catch { /* the on-page card still works without the relay */ }
      }
      const response = await chrome.runtime.sendMessage({
        type: 'commentary-start',
        tabId: chosen.id,
        windowId: chosen.windowId,
        boardIndex: Number($('board').value),
        overrides,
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

const OVERRIDE_FIELDS = [
  ['follow', 'ov-follow'],
  ['page', 'ov-page'],
  ['orientation', 'ov-orientation'],
  ['turn', 'ov-turn'],
  ['position', 'ov-position'],
  ['analysis', 'ov-analysis'],
  ['limit', 'ov-limit'],
  ['multipv', 'ov-multipv'],
  ['threads', 'ov-threads'],
  ['hash', 'ov-hash'],
  ['evalPerspective', 'ov-perspective'],
  ['evalFormat', 'ov-format'],
  ['card', 'ov-card'],
  ['animate', 'ov-animate'],
  ['delay', 'ov-delay'],
  ['recap', 'ov-recap'],
  ['relay', 'ov-relay'],
];

function readOverrides() {
  const raw = {};
  for (const [key, id] of OVERRIDE_FIELDS) raw[key] = $(id).value;
  raw.fenText = $('ov-fen').value;
  raw.pgnText = $('ov-pgn').value;
  raw.limitValue = $('ov-limit-value').value;
  raw.delaySec = $('ov-delay-sec').value;
  raw.port = $('ov-port').value;
  return normalizeOverrides(raw);
}

function writeOverrides(settings) {
  const values = normalizeOverrides(settings);
  for (const [key, id] of OVERRIDE_FIELDS) $(id).value = String(values[key]);
  $('ov-fen').value = values.fenText;
  $('ov-pgn').value = values.pgnText;
  $('ov-limit-value').value = String(values.limitValue);
  $('ov-delay-sec').value = String(values.delaySec);
  $('ov-port').value = String(values.port);
}

function syncOverrideFields() {
  const position = $('ov-position').value;
  $('fen-label').hidden = position !== 'fen';
  $('pgn-label').hidden = position !== 'pgn';
  $('analyse-now').hidden = $('ov-analysis').value !== 'demand';
  $('limit-label').hidden = $('ov-limit').value === 'auto';
  const limitInput = $('ov-limit-value');
  if ($('ov-limit').value === 'depth') {
    $('limit-label').firstChild.textContent = 'Depth (1–40)';
    limitInput.min = '1';
    limitInput.max = '40';
    if (Number(limitInput.value) > 40) limitInput.value = '40';
  } else if ($('ov-limit').value === 'movetime') {
    $('limit-label').firstChild.textContent = 'Movetime (50–120000 ms)';
    limitInput.min = '50';
    limitInput.max = '120000';
    if (Number(limitInput.value) < 50) limitInput.value = '1000';
  }
  $('delay-label').hidden = $('ov-delay').value !== 'custom';
  if (typeof renderTargets === 'function') renderTargets();
}

async function persistOverrides() {
  const overrides = readOverrides();
  await chrome.runtime.sendMessage({ type: 'commentary-settings', overrides });
  return overrides;
}

function bindOverrides() {
  const onChange = () => {
    syncOverrideFields();
    persistOverrides().catch(() => {});
  };
  for (const [, id] of OVERRIDE_FIELDS) $(id).addEventListener('change', onChange);
  $('ov-fen').addEventListener('change', onChange);
  $('ov-pgn').addEventListener('change', onChange);
  $('ov-limit-value').addEventListener('change', onChange);
  $('ov-delay-sec').addEventListener('change', onChange);
  $('ov-port').addEventListener('change', onChange);
  $('reset-overrides').onclick = () => {
    writeOverrides(OVERRIDE_DEFAULTS);
    syncOverrideFields();
    persistOverrides().catch(() => {});
  };
  $('analyse-now').onclick = () => {
    chrome.runtime.sendMessage({ type: 'commentary-analyse-now' }).catch(() => {});
  };
  syncOverrideFields();
}
