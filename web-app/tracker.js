import { TrackedGame } from './tracked-game.js';

const $ = (id) => document.getElementById(id);
const requests = new Map();
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== location.origin || event.data?.channel !== 'stockfish-tracker-response') return;
  const request = requests.get(event.data.id);
  if (request) { requests.delete(event.data.id); clearTimeout(request.timer); request.resolve(event.data.response); }
});

async function request(type, session, extra = {}) {
  const message = { type, session, tabId: extra.tabId, windowId: extra.windowId, follow: extra.follow };
  if (location.protocol === 'chrome-extension:' && globalThis.chrome?.runtime?.sendMessage) {
    return chrome.runtime.sendMessage(message);
  }
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { requests.delete(id); reject(new Error('Extension unavailable. Install or reload it, then reopen tracking from the source tab.')); }, 4000);
    requests.set(id, { resolve, timer });
    window.postMessage({ channel: 'stockfish-tracker-request', id, ...message }, location.origin);
  });
}

export function setupTracker({ apply, setFollowing, onDisconnected, onAnalysis, onBlocked }) {
  let session = new URLSearchParams(location.hash.slice(1)).get('follow');
  if (!/^[a-f0-9-]{36}$/.test(session || '')) session = null;
  let sourceGame;
  const storageKey = `stockfish-tracker:${session}`;
  try { sourceGame = new TrackedGame(JSON.parse(sessionStorage.getItem(storageKey))); }
  catch { sourceGame = new TrackedGame(); }
  let following = true;
  let lastStable = null;
  let candidate = null;
  let seen = '';
  let synced = false;
  let timer;
  let reset = false;
  const status = (message, kind = '') => { $('tracking-status').textContent = message; document.querySelector('.tracking-panel').dataset.state = kind; };
  const setFollow = (value) => {
    following = value;
    if (value && !synced) onDisconnected();
    else setFollowing(value);
    $('tracking-follow').textContent = value ? 'Following' : 'Return to source';
    $('tracking-follow').setAttribute('aria-pressed', String(value));
  };
  const applySource = () => {
    if (!sourceGame.startFen || !lastStable) return;
    apply({ ...sourceGame.result(true), orientation: $('tracking-mirror').checked ? lastStable.orientation : null });
  };
  $('tracking-help').onclick = () => { $('tracking-guide').hidden = !$('tracking-guide').hidden; $('tracking-help').setAttribute('aria-expanded', String(!$('tracking-guide').hidden)); };
  $('tracking-follow').onclick = () => { setFollow(!following); if (following && synced) applySource(); };
  $('tracking-mirror').onchange = () => { if (following && synced) applySource(); };
  $('tracking-resync').onclick = () => { reset = true; seen = ''; };
  $('tracking-stop').onclick = async () => {
    const current = session;
    if (!current) return;
    // Keep Stop retryable if the extension could not confirm revocation.
    try {
      const result = await request('tracker-stop', current);
      if (result.error) throw new Error(result.error);
      session = null; clearTimeout(timer); setFollow(false);
      try { sessionStorage.removeItem(storageKey); } catch { /* Session storage can be disabled. */ }
      $('tracking-stop').hidden = $('tracking-follow').hidden = $('tracking-setup').hidden = true;
      $('tracking-help').hidden = false;
      history.replaceState(null, '', location.pathname + location.search);
      status('Tracking stopped. Your captured game is ready to explore.');
    } catch (err) { status(err.message, 'error'); }
  };
  async function poll() {
    const current = session;
    if (!current) return;
    try {
      const snapshot = await request('tracker-read', current);
      if (session !== current) return;
      if (!snapshot) throw new Error('Extension did not respond. Reload it and start tracking again.');
      if (snapshot.error) throw new Error(snapshot.error);
      if (snapshot.transient) { candidate = null; synced = false; if (following) onDisconnected(); status('Waiting for the source board to settle…', 'waiting'); return; }
      const fingerprint = JSON.stringify([snapshot.placement, snapshot.fen, snapshot.orientation]);
      // Require two consecutive snapshots to avoid captures/animations halfway
      // through a move. Never continuously install observers into source pages.
      if (fingerprint !== candidate) { candidate = fingerprint; synced = false; if (following) onDisconnected(); status('Reading source board…', 'waiting'); return; }
      lastStable = snapshot;
      if (fingerprint !== seen || reset || !synced) {
        sourceGame.update(snapshot, { turn: $('tracking-turn').value, castling: $('tracking-castling').value, reset });
        try { sessionStorage.setItem(storageKey, JSON.stringify(sourceGame.serialize())); } catch { /* Continue without persistence. */ }
        reset = false; seen = fingerprint; synced = true; setFollowing(following);
        if (following) applySource();
      }
      status(`${following ? 'Following' : 'Exploring locally · source still tracked'} ${snapshot.host} · ${snapshot.adapter}`, following ? 'live' : 'paused');
    } catch (err) {
      if (session !== current) return;
      synced = false; if (following) onDisconnected();
      status(err.message, 'error');
      $('tracking-setup').open = true;
    } finally {
      if (session === current) timer = setTimeout(poll, 800);
    }
  }
  let bridgeWatching = false;
  const showPicker = (visible) => {
    $('bridge-window-label').hidden = !visible;
    $('bridge-tab-label').hidden = !visible;
    $('bridge-follow-label').hidden = !visible;
    $('bridge-watch').hidden = !visible;
  };
  const fillSelect = (select, options, label) => {
    select.replaceChildren(...options.map((option) => {
      const el = document.createElement('option');
      el.value = String(option.value);
      el.textContent = label(option);
      return el;
    }));
  };
  let catalog = { windows: [], tabs: [] };
  const renderCatalog = () => {
    const windows = catalog.windows.length ? catalog.windows : [...new Map(catalog.tabs.map((tab) => [tab.windowId, { id: tab.windowId }])).values()];
    fillSelect($('bridge-window'), windows, (win) => `Window ${win.id}${win.focused ? ' · focused' : ''}`);
    const windowId = Number($('bridge-window').value);
    const tabs = catalog.tabs.filter((tab) => !windowId || tab.windowId === windowId);
    fillSelect($('bridge-tab'), tabs, (tab) => `${tab.title || 'Chess.com'} · ${tab.path || ''}`);
    showPicker(tabs.length > 0);
  };
  const pullTabs = async () => {
    const listed = await request('bridge-tabs');
    if (listed?.needsConsent) {
      $('bridge-note').textContent = `Allow ${listed.origin || 'this site'} in the Stockfish extension popup, then click Connect again.`;
      showPicker(false);
      return;
    }
    if (listed?.error) throw new Error(listed.error);
    catalog = { windows: listed.windows || [], tabs: listed.tabs || [] };
    if (!catalog.tabs.length) {
      $('bridge-note').textContent = 'No Chess.com tab is open.';
      showPicker(false);
      return;
    }
    $('bridge-note').textContent = 'Pick a Chess.com tab. Games you are playing are not sent.';
    renderCatalog();
  };
  $('bridge-connect').onclick = async () => {
    try {
      const consent = await request('bridge-request-consent');
      if (consent?.error) throw new Error(consent.error);
      if (consent?.needsConsent) {
        $('bridge-note').textContent = `Open the Stockfish extension and choose Allow for ${consent.origin || 'this site'}.`;
        showPicker(false);
        return;
      }
      await pullTabs();
    } catch (err) { $('bridge-note').textContent = err.message; }
  };
  $('bridge-window').onchange = renderCatalog;
  $('bridge-watch').onclick = async () => {
    const tabId = Number($('bridge-tab').value);
    const windowId = Number($('bridge-window').value);
    if (!tabId) return;
    try {
      const started = await request('bridge-watch', null, { tabId, windowId, follow: $('bridge-follow').value });
      if (started?.error) throw new Error(started.error);
      if (started?.needsConsent) {
        $('bridge-note').textContent = 'Allow this site in the extension popup before watching.';
        return;
      }
      bridgeWatching = true;
      session = null;
      $('tracking-stop').hidden = false;
      status('Watching the Chess.com tab…', 'waiting');
      pollBridge();
    } catch (err) { $('bridge-note').textContent = err.message; }
  };
  async function pollBridge() {
    if (!bridgeWatching) return;
    try {
      const snapshot = await request('bridge-read');
      if (!bridgeWatching) return;
      if (!snapshot || snapshot.error) throw new Error(snapshot?.error || 'Extension did not respond.');
      if (snapshot.needsConsent || snapshot.blocked || snapshot.watching === false) {
        if (following) onDisconnected();
        onBlocked?.(snapshot);
        status(snapshot.status || snapshot.error || 'Engine output is off.', 'error');
        return;
      }
      const stable = {
        placement: snapshot.placement,
        fen: snapshot.fen,
        orientation: snapshot.orientation || 'w',
        host: snapshot.host || 'www.chess.com',
        adapter: snapshot.adapter || 'Chess.com',
        moves: snapshot.moves || [],
      };
      if (!stable.placement && !stable.fen) {
        status(snapshot.status || 'Waiting for a position…', 'waiting');
        return;
      }
      lastStable = stable;
      sourceGame.update(stable, { turn: $('tracking-turn').value, castling: $('tracking-castling').value, reset: false });
      if (following) applySource();
      onAnalysis?.(snapshot.analysis);
      status(`${snapshot.status || 'Watching'} · ${stable.host}`, 'live');
    } catch (err) {
      if (!bridgeWatching) return;
      if (following) onDisconnected();
      status(err.message, 'error');
    } finally {
      if (bridgeWatching) timer = setTimeout(pollBridge, 800);
    }
  }
  const stopBridge = async () => {
    if (!bridgeWatching) return false;
    const result = await request('bridge-stop');
    if (result?.error) throw new Error(result.error);
    bridgeWatching = false;
    clearTimeout(timer);
    return true;
  };
  const originalStop = $('tracking-stop').onclick;
  $('tracking-stop').onclick = async () => {
    if (bridgeWatching) {
      try {
        await stopBridge();
        $('tracking-stop').hidden = true;
        status('Watching stopped.');
      } catch (err) { status(err.message, 'error'); }
      return;
    }
    return originalStop?.();
  };

  if (session) {
    $('tracking-stop').hidden = $('tracking-follow').hidden = $('tracking-setup').hidden = false;
    $('tracking-help').hidden = true;
    status('Connecting to your selected tab…', 'waiting');
    poll();
  }
  return {
    explore() { if (session && following) { setFollow(false); status('Exploring locally. Click Return to source to resume following.', 'paused'); } },
  };
}
