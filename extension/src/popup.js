import { inspectBoard, activeChessTab, requestTabAccess } from './inspect.js';
import { demoLiveModel } from './commentary-format.js';
import { OVERRIDE_DEFAULTS, normalizeOverrides, runtimeFrom } from './overrides.js';

const { renderCard } = globalThis.StockfishCard;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

if (params.get('demo')) {
  $('recording').hidden = true;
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
  setupRecording();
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

let recorder = null;
let recordingBusy = false;

function withProtocol(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  return `https://${text}`;
}

function hostOf(url) {
  try { return new URL(String(url || '')).hostname.toLowerCase(); } catch { return ''; }
}

function siteOrigins(parsed) {
  const bare = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const port = parsed.port ? `:${parsed.port}` : '';
  if (bare === 'localhost' || bare === '127.0.0.1') return [`${parsed.protocol}//${bare}${port}/*`];
  return [...new Set([
    `${parsed.protocol}//${bare}${port}/*`,
    `${parsed.protocol}//www.${bare}${port}/*`,
  ])];
}

function registeredSite(url) {
  const host = hostOf(url);
  if (!host || !recorder?.sites) return null;
  return [...(recorder.sites.builtin || []), ...(recorder.sites.custom || [])]
    .find((site) => (site.hosts || []).includes(host)) || null;
}

function recordTarget() {
  const chosen = chosenTab();
  if (chosen && registeredSite(chosen.url)) return chosen;
  const active = catalog.tabs.find((tab) => tab.active && registeredSite(tab.url));
  if (active) return active;
  return chosen || catalog.tabs.find((tab) => tab.active) || null;
}

function formatWhen(ms) {
  if (!ms) return 'just now';
  try { return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return 'recently'; }
}

function gameTitle(game) {
  if (game.white && game.black) return `${game.white} – ${game.black}`;
  if (game.players?.length === 2) return `${game.players[0]} – ${game.players[1]}`;
  return game.siteName || 'Recorded game';
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

function setupRecording() {
  const status = $('rec-status');
  const enabled = $('rec-enabled');
  const start = $('rec-start');
  const stop = $('rec-stop');
  const sites = $('rec-sites');
  const games = $('rec-games');
  const cloud = $('rec-cloud');
  const endpoint = $('rec-endpoint');
  const token = $('rec-token');

  const send = async (message) => {
    const response = await chrome.runtime.sendMessage(message);
    if (response?.error) throw new Error(response.error);
    return response;
  };

  const note = (element, text, kind = '') => {
    element.textContent = text;
    if (element === status) element.className = kind;
    else if (element === cloud) element.className = `hint${kind ? ` ${kind}` : ''}`;
  };

  let siteSignature = '';
  let gameSignature = '';

  const renderSites = (list) => {
    const signature = JSON.stringify((list.custom || []).map((site) => [site.id, site.name, site.origin]));
    if (signature === siteSignature) return;
    siteSignature = signature;
    sites.replaceChildren();
    for (const site of list.builtin || []) {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = `${site.name} · built in`;
      item.append(name);
      sites.append(item);
    }
    for (const site of list.custom || []) {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = site.name === site.origin ? site.origin : `${site.name} · ${site.origin}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.onclick = async () => {
        try {
          const response = await send({ type: 'recorder-remove-site', id: site.id });
          recorder = { ...recorder, sites: response.sites };
          renderSites(response.sites);
          await refresh();
        } catch (err) { note(status, err.message, 'error'); }
      };
      item.append(name, remove);
      sites.append(item);
    }
  };

  const renderGames = (recent) => {
    const signature = JSON.stringify((recent || []).map((game) => [
      game.id, game.moveCount, game.status, game.result,
      game.sync?.status, game.sync?.pending, game.endedAt, game.updatedAt,
    ]));
    if (signature === gameSignature) return;
    gameSignature = signature;
    games.replaceChildren();
    if (!recent?.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'No games recorded yet.';
      games.append(empty);
      return;
    }
    for (const game of recent) {
      const card = document.createElement('div');
      card.className = 'game';
      const head = document.createElement('div');
      head.className = 'game-head';
      head.textContent = gameTitle(game);
      const meta = document.createElement('div');
      meta.className = 'game-meta';
      const sync = game.sync?.status === 'synced' ? 'synced'
        : game.sync?.status === 'error' ? 'sync failed'
        : game.sync?.status === 'needs-permission' ? 'needs permission'
        : game.sync?.pending ? 'waiting to sync' : 'local only';
      const stateLabel = game.status === 'live' ? 'recording' : (game.result || game.status);
      meta.textContent = `${game.siteName || 'Chess'} · ${game.moveCount} move${game.moveCount === 1 ? '' : 's'} · ${stateLabel} · ${formatWhen(game.endedAt || game.updatedAt)}`;
      const chip = document.createElement('span');
      chip.className = `chip ${game.sync?.status === 'synced' ? 'synced' : game.sync?.status === 'error' ? 'error' : game.sync?.pending ? 'pending' : ''}`;
      chip.textContent = sync;
      meta.append(' · ', chip);
      const actions = document.createElement('div');
      actions.className = 'game-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy PGN';
      copy.onclick = async () => {
        try {
          const response = await send({ type: 'recorder-pgn', id: game.id });
          if (!response.pgn) throw new Error('That game has no readable PGN.');
          copy.textContent = await copyText(response.pgn) ? 'Copied' : 'Copy failed';
          setTimeout(() => { copy.textContent = 'Copy PGN'; }, 1500);
        } catch (err) { copy.textContent = err.message.slice(0, 24); }
      };
      actions.append(copy);
      if (game.url) {
        const open = document.createElement('button');
        open.type = 'button';
        open.textContent = 'Open game';
        open.onclick = () => { chrome.tabs.create({ url: game.url }); };
        actions.append(open);
      }
      card.append(head, meta, actions);
      games.append(card);
    }
  };

  const describe = (data) => {
    const state = data.state;
    if (state?.kind === 'recording' && state.status === 'live') {
      const names = [state.white, state.black].filter(Boolean);
      const who = names.length === 2 ? names.join(' vs ') : (state.players || []).join(' vs ') || 'game';
      const last = state.lastMove ? ` · last ${state.lastMove}` : '';
      return { text: `Recording ${who} · ${state.moveCount} move${state.moveCount === 1 ? '' : 's'}${last}`, kind: 'live' };
    }
    if (state?.kind === 'recording' && state.status === 'finished') {
      const names = [state.white, state.black].filter(Boolean);
      const who = names.length === 2 ? names.join(' vs ') : 'game';
      return { text: `Saved ${who} · ${state.moveCount} move${state.moveCount === 1 ? '' : 's'} · ${state.result || 'finished'}`, kind: 'done' };
    }
    if (state?.kind === 'awake') {
      const name = state.site?.name || 'This chess app';
      return { text: `${name} is open. Recording starts when a game begins.`, kind: 'awake' };
    }
    if (state?.kind === 'no-board') return { text: 'No chessboard on this tab. Open a game to start recording.', kind: '' };
    if (state?.kind === 'not-a-game') return { text: 'This page is not a game. Recording starts when a game begins.', kind: '' };
    if (state?.kind === 'disabled') return { text: 'Automatic recording is off. Turn it on below, or start this tab by hand.', kind: '' };
    if (state?.kind === 'stopped') return { text: 'Recording is stopped for this game. Start again when you want it.', kind: '' };
    if (state?.kind === 'read-error') return { text: state.error || 'This tab could not be read.', kind: 'error' };
    const live = data.live?.[0];
    if (live) return { text: `${gameTitle(live)} is recording · ${live.moveCount} moves`, kind: 'live' };
    return { text: 'Open a registered chess app to begin. Every move will be saved as you play.', kind: '' };
  };

  async function refresh() {
    if (recordingBusy) return;
    try {
      const data = await send({ type: 'recorder-status' });
      recorder = data;
      const settings = data.settings || {};
      if (document.activeElement !== enabled) enabled.checked = settings.enabled !== false;
      if (document.activeElement !== endpoint) endpoint.value = settings.endpoint || '';
      if (document.activeElement !== token) token.value = settings.token || '';
      renderSites(data.sites || { builtin: [], custom: [] });
      const seen = new Set();
      const games = [];
      for (const game of [...(data.live || []), ...(data.recent || [])]) {
        if (!game?.id || seen.has(game.id)) continue;
        seen.add(game.id);
        games.push(game);
      }
      renderGames(games);
      const described = describe(data);
      note(status, described.text, described.kind);
      stop.disabled = !(data.state?.kind === 'recording' && data.state.status === 'live');
      start.disabled = !recordTarget();
      if (!settings.endpoint || !settings.token) {
        note(cloud, `Local only · ${data.archiveCount || 0} game${data.archiveCount === 1 ? '' : 's'} in this browser. Add an endpoint and token to copy new games to Neon.`);
      } else if (data.pending) {
        note(cloud, `${data.pending} game${data.pending === 1 ? '' : 's'} waiting to sync · ${data.synced || 0} synced.`);
      } else {
        note(cloud, `Cloud sync is on · ${data.synced || 0} game${data.synced === 1 ? '' : 's'} synced.`);
      }
    } catch (err) {
      note(status, err.message || 'Recording status is unavailable.', 'error');
    }
  }

  const save = async (patch = {}) => {
    const settings = {
      enabled: enabled.checked,
      endpoint: endpoint.value.trim(),
      token: token.value.trim(),
      showBadge: true,
      ...patch,
    };
    const response = await send({ type: 'recorder-settings', settings });
    recorder = { ...(recorder || {}), settings: response.settings };
    return response.settings;
  };

  enabled.onchange = async () => {
    recordingBusy = true;
    try {
      await save();
      note(status, enabled.checked ? 'Automatic recording is on.' : 'Automatic recording is off.', enabled.checked ? 'done' : '');
    } catch (err) { note(status, err.message, 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  $('rec-site-add').onclick = async () => {
    const origin = withProtocol($('rec-site').value);
    const name = $('rec-site-name').value.trim();
    if (!origin) { note(status, 'Enter the address of a chess app first.', 'error'); return; }
    recordingBusy = true;
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host !== 'chess.com' && !host.endsWith('.chess.com')) {
        const granted = await chrome.permissions.request({ origins: siteOrigins(parsed) });
        if (!granted) throw new Error('Chrome needs access to this app. Add it again and choose Allow.');
      }
      const response = await send({ type: 'recorder-add-site', site: { origin: parsed.origin, name } });
      recorder = { ...(recorder || {}), sites: response.sites };
      renderSites(response.sites);
      $('rec-site').value = '';
      $('rec-site-name').value = '';
      note(status, `${response.site?.name || host} is registered. Open it and play; recording starts on its own.`, 'done');
    } catch (err) { note(status, err.message || 'That app could not be registered.', 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  $('rec-save').onclick = async () => {
    const raw = endpoint.value.trim();
    recordingBusy = true;
    try {
      if (raw) {
        const parsed = new URL(withProtocol(raw));
        if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
          throw new Error('Use an https endpoint, or localhost.');
        }
        const granted = await chrome.permissions.request({ origins: [`${parsed.origin}/*`] });
        if (!granted) throw new Error('Chrome needs access to this endpoint. Save again and choose Allow.');
        endpoint.value = parsed.origin;
      }
      const saved = await save();
      note(cloud, saved.endpoint && saved.token
        ? 'Saved. New games will sync to your recorder API.'
        : 'Saved. Games stay in this browser until you add an endpoint and token.', 'done');
      await send({ type: 'recorder-sync' }).catch(() => {});
    } catch (err) { note(cloud, err.message || 'The cloud settings could not be saved.', 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  $('rec-sync').onclick = async () => {
    recordingBusy = true;
    try {
      const result = await send({ type: 'recorder-sync' });
      if (result.needsPermission) throw new Error('Allow the endpoint in this popup, then sync again.');
      if (result.failed) throw new Error(`${result.failed} game${result.failed === 1 ? '' : 's'} could not upload. Check the endpoint and token.`);
      note(cloud, result.local ? 'No endpoint is set, so there is nothing to upload.' : `Sync finished · ${result.synced || 0} uploaded.`, 'done');
    } catch (err) { note(cloud, err.message || 'Sync failed.', 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  start.onclick = async () => {
    const target = recordTarget();
    if (!target) { note(status, 'Open a registered chess app, then try again.', 'error'); return; }
    recordingBusy = true;
    start.disabled = true;
    try {
      if (!registeredSite(target.url)) throw new Error('This tab is not a registered chess app.');
      await requestTabAccess(target);
      const result = await send({ type: 'recorder-start', tabId: target.id });
      if (result.reason === 'no-board') note(status, 'No chessboard on this tab. Open a game to start recording.', '');
    } catch (err) { note(status, err.message || 'Recording could not start.', 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  stop.onclick = async () => {
    const tabId = recorder?.state?.tabId ?? recordTarget()?.id;
    if (!Number.isInteger(tabId)) { note(status, 'No tab to stop.', 'error'); return; }
    recordingBusy = true;
    stop.disabled = true;
    try {
      await send({ type: 'recorder-stop', tabId });
      note(status, 'Recording stopped for this game.', '');
    } catch (err) { note(status, err.message || 'Recording could not stop.', 'error'); }
    finally { recordingBusy = false; await refresh(); }
  };

  $('rec-export').onclick = async () => {
    try {
      const data = await send({ type: 'recorder-export' });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      link.download = `stockfish-games-${stamp}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    } catch (err) { note(status, err.message || 'The export could not be created.', 'error'); }
  };

  refresh();
  setInterval(refresh, 1000);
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
