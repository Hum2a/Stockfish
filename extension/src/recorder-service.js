// Runtime for automatic game recording. Storage is offline-first: every move
// is written to chrome.storage.local, then uploaded to the configured recorder
// API when one is set. Uploads are idempotent and retried from the archive.
import { BUILTIN_SITES, normalizeSite, normalizeSites, publicSite, siteForUrl, siteMatches } from './sites.js';
import { readTabSnapshot } from './page-read.js';
import { classifyChessPage } from './fair-play.js';
import { sideToMoveFromClock } from './commentary-format.js';
import {
  applySnapshot, finalizeRecord, gameKeyFor, newRecord, pgnFromRecord,
  publicMoves, publicRecord, summaryRecord, trimArchive,
} from './recorder.js';

const KEYS = {
  archive: 'gameArchive',
  settings: 'recorderSettings',
  sites: 'registeredSites',
  live: 'recorderLive',
  suppressed: 'recorderSuppressed',
  state: 'recorderState',
};

const EXTRA_SCRIPT = 'site-watch-';
const SYNC_ALARM = 'recorder-sync';
const SYNC_INTERVAL_MS = 4000;
const SUPPRESS_MS = 2 * 60 * 60 * 1000;

export const RECORDER_DEFAULTS = Object.freeze({
  enabled: true,
  endpoint: '',
  token: '',
  showBadge: true,
});

const sessionArea = () => chrome.storage.session || chrome.storage.local;

async function getLocal(key, fallback) {
  try {
    const stored = await chrome.storage.local.get(key);
    return stored?.[key] === undefined ? fallback : stored[key];
  } catch {
    return fallback;
  }
}

async function setLocal(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
    return true;
  } catch {
    return false;
  }
}

async function getSession(key, fallback) {
  try {
    const stored = await sessionArea().get(key);
    return stored?.[key] === undefined ? fallback : stored[key];
  } catch {
    return fallback;
  }
}

async function setSession(key, value) {
  try {
    await sessionArea().set({ [key]: value });
    return true;
  } catch {
    return false;
  }
}

function endpointAllowed(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export function normalizeRecorderSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  let endpoint = String(source.endpoint || '').trim().replace(/\/+$/, '');
  if (endpoint && !endpointAllowed(endpoint)) endpoint = '';
  return {
    enabled: source.enabled !== false,
    endpoint,
    token: String(source.token || '').trim().slice(0, 200),
    showBadge: source.showBadge !== false,
  };
}

export async function loadRecorderSettings() {
  return normalizeRecorderSettings(await getLocal(KEYS.settings, null));
}

export async function saveRecorderSettings(raw) {
  const settings = normalizeRecorderSettings(raw);
  await setLocal(KEYS.settings, settings);
  if (settings.endpoint && settings.token) flushRecorderSync({ force: true }).catch(() => {});
  return settings;
}

async function loadArchive() {
  const raw = await getLocal(KEYS.archive, null);
  if (raw && typeof raw === 'object' && raw.games && typeof raw.games === 'object') return raw;
  return { version: 1, games: {} };
}

async function loadCustomSites() {
  return normalizeSites(await getLocal(KEYS.sites, []));
}

export async function recorderSites() {
  const custom = await loadCustomSites();
  return {
    builtin: BUILTIN_SITES.map(publicSite),
    custom: custom.map(publicSite),
  };
}

export async function recorderMatches() {
  return siteMatches(await loadCustomSites());
}

export async function syncRecorderScripts() {
  if (!chrome.scripting?.registerContentScripts) return { ok: true, registered: 0 };
  const custom = await loadCustomSites();
  let ids = ['site-watch-extra', ...custom.map((site) => `${EXTRA_SCRIPT}${site.id}`)];
  try {
    const registered = await chrome.scripting.getRegisteredContentScripts?.();
    if (Array.isArray(registered)) {
      ids = [...new Set([
        ...ids,
        ...registered
          .map((script) => script.id)
          .filter((id) => id === 'site-watch-extra' || id.startsWith(EXTRA_SCRIPT)),
      ])];
    }
  } catch { /* older Chrome cannot list them; the known ids are enough */ }
  try { await chrome.scripting.unregisterContentScripts({ ids }); } catch { /* nothing registered */ }
  let registered = 0;
  for (const site of custom) {
    try {
      await chrome.scripting.registerContentScripts([{
        id: `${EXTRA_SCRIPT}${site.id}`,
        matches: site.matches,
        js: ['site-watch.js'],
        runAt: 'document_idle',
      }]);
      registered++;
    } catch { /* the origin permission is missing; the popup still lists the site */ }
  }
  return { ok: true, registered };
}

export async function addRecorderSite(raw) {
  const site = normalizeSite(raw);
  if (!site) throw new Error('Enter an https chess site, or localhost.');
  if (chrome.permissions?.contains) {
    const granted = await chrome.permissions.contains({ origins: site.matches });
    if (granted === false) throw new Error('Chrome needs access to this app. Add it again and choose Allow.');
  }
  const custom = normalizeSites([...(await loadCustomSites()), site]);
  await setLocal(KEYS.sites, custom);
  await syncRecorderScripts();
  scanRecorderTabs().catch(() => {});
  return { site: publicSite(site), sites: await recorderSites() };
}

export async function removeRecorderSite(id) {
  const custom = (await loadCustomSites()).filter((site) => site.id !== id);
  await setLocal(KEYS.sites, custom);
  await syncRecorderScripts();
  return { sites: await recorderSites() };
}

function setBadge(tabId, text, color, show = true) {
  try {
    if (!chrome.action?.setBadgeText) return;
    chrome.action.setBadgeText({ tabId, text: show ? text : '' });
    if (show && text) chrome.action.setBadgeBackgroundColor({ tabId, color });
  } catch { /* the tab may be gone */ }
}

function clearBadge(tabId) {
  try { chrome.action?.setBadgeText?.({ tabId, text: '' }); } catch { /* the tab may be gone */ }
}

let lastStateSig = '';

async function writeState(state) {
  const record = state.record || null;
  const payload = {
    tabId: Number.isInteger(state.tabId) ? state.tabId : null,
    site: state.site ? { id: state.site.id, name: state.site.name } : null,
    gameId: record?.id || null,
    status: record?.status || (state.kind === 'no-board' || state.kind === 'awake' || state.kind === 'idle' ? 'idle' : null),
    kind: state.kind || null,
    moveCount: record?.moves?.length || 0,
    lastMove: record?.moves?.at(-1)?.san || null,
    players: record?.players || [],
    white: record?.white || null,
    black: record?.black || null,
    myColor: record?.myColor || null,
    role: record?.role || 'unknown',
    result: record?.result || null,
    url: record?.url || '',
    error: state.error || null,
    updatedAt: Date.now(),
  };
  const sig = JSON.stringify([payload.tabId, payload.site?.id, payload.gameId, payload.status, payload.kind, payload.moveCount, payload.lastMove, payload.error]);
  if (sig === lastStateSig) return;
  lastStateSig = sig;
  await setSession(KEYS.state, payload);
}

function recordingKind({ merged, site, url }) {
  const play = merged.play || {};
  if (play.puzzleUi === true) return 'skip';
  if (site.id === 'chess-com') {
    const page = classifyChessPage(url || play.href || '');
    if (page === 'analysis' || page === 'puzzle') return 'skip';
    if ((page === 'other' || page === 'unknown') && !(play.moves?.length || play.gameOver === true)) return 'skip';
  }
  return 'record';
}

function snapshotFor({ merged, site, url }) {
  const board = merged.board || {};
  const play = merged.play || {};
  const orientation = board.orientation === 'b' ? 'b' : 'w';
  return {
    url: url || play.href || '',
    site: { id: site.id, name: site.name },
    username: play.username,
    players: play.players,
    gameOver: play.gameOver,
    result: play.result,
    moves: play.moves,
    runningClock: play.runningClock,
    turn: sideToMoveFromClock(orientation, play.runningClock),
    board: {
      placement: board.placement,
      fen: board.fen,
      orientation,
      adapter: board.adapter,
      host: board.host,
    },
  };
}

function findReusable(archive, key) {
  const now = Date.now();
  const candidates = Object.values(archive.games || {}).filter((record) => record.key === key);
  const live = candidates
    .filter((record) => record.status === 'live' && now - (record.updatedAt || 0) < 6 * 60 * 60 * 1000)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if (live) return live;
  return candidates
    .filter((record) => record.status === 'finished' && now - (record.endedAt || 0) < 10 * 60 * 1000)
    .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))[0] || null;
}

async function isSuppressed(key) {
  if (!key) return false;
  const map = await getSession(KEYS.suppressed, {});
  const until = Number(map[key]) || 0;
  if (!until) return false;
  if (until > Date.now()) return true;
  delete map[key];
  await setSession(KEYS.suppressed, map);
  return false;
}

const readLocks = new Map();

// Read every open tab that belongs to a registered app. This runs after a
// site is added and when the browser starts, so recording does not depend on
// the content script being injected into a tab that was already open.
export async function scanRecorderTabs() {
  let matches = [];
  try { matches = await recorderMatches(); } catch { return { ok: false, tabs: 0 }; }
  if (!matches.length) return { ok: true, tabs: 0 };
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: matches }); } catch { return { ok: false, tabs: 0 }; }
  for (const tab of tabs) {
    if (!tab?.id) continue;
    // Tabs that were already open do not get a new content script on their
    // own. Injecting is safe: the watcher ignores a second copy of itself.
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['site-watch.js'] });
    } catch { /* the page refused injection; the read below still runs once */ }
    recordActivity(tab, tab.url || '').catch(() => {});
  }
  return { ok: true, tabs: tabs.length };
}

async function markAwake(tab, site, settings) {
  const live = await getSession(KEYS.live, {});
  if (live[tab.id]) return { ok: true, recording: true, reason: 'board-hidden' };
  const kind = settings.enabled ? 'awake' : 'disabled';
  setBadge(tab.id, 'ON', '#315c45', settings.showBadge);
  await writeState({ tabId: tab.id, site, kind });
  return { ok: true, recording: false, reason: kind };
}

export async function recordActivity(tab, href, options = {}) {
  if (!tab?.id) return { ok: false, error: 'No tab.' };
  const settings = await loadRecorderSettings();
  const custom = await loadCustomSites();
  const url = href || tab.url || '';
  const site = siteForUrl(url, custom);
  if (!site) {
    clearBadge(tab.id);
    return { ok: false, reason: 'unregistered' };
  }
  // Opening the app is enough to wake the extension. The board is read only
  // once a board element is actually on the page.
  if (options.hasBoard === false) return markAwake(tab, site, settings);
  if (readLocks.has(tab.id)) return { ok: true, busy: true };
  const run = (async () => {
    let merged;
    try {
      merged = await readTabSnapshot(tab.id, 0);
    } catch (err) {
      clearBadge(tab.id);
      await writeState({ tabId: tab.id, site, kind: 'read-error', error: String(err?.message || err).slice(0, 160) });
      return { ok: false, error: 'The tab could not be read.' };
    }
    const board = merged.board || {};
    const play = merged.play || {};
    const pageUrl = url || play.href || '';
    if (!merged.hasBoard || (!board.placement && !board.fen)) {
      return markAwake(tab, site, settings);
    }
    if (board.transient) return { ok: true, recording: false, reason: 'transient' };
    const kind = recordingKind({ merged, site, url: pageUrl });
    if (kind === 'skip') {
      setBadge(tab.id, 'ON', '#315c45', settings.showBadge);
      await writeState({ tabId: tab.id, site, kind: 'not-a-game' });
      return { ok: true, recording: false, reason: 'not-a-game' };
    }
    if (!settings.enabled) {
      setBadge(tab.id, 'ON', '#315c45', settings.showBadge);
      await writeState({ tabId: tab.id, site, kind: 'disabled' });
      return { ok: true, recording: false, reason: 'disabled' };
    }
    const key = gameKeyFor(pageUrl);
    if (await isSuppressed(key)) {
      setBadge(tab.id, 'OFF', '#6e796c', settings.showBadge);
      await writeState({ tabId: tab.id, site, kind: 'stopped' });
      return { ok: true, recording: false, reason: 'stopped' };
    }
    const snapshot = snapshotFor({ merged, site, url: pageUrl });
    const live = await getSession(KEYS.live, {});
    // Read the archive after the session map and keep the mutation synchronous
    // from here to the write, so a move is not lost to an overlapping sync.
    const archive = await loadArchive();
    const mapped = live[tab.id];
    let record = mapped && archive.games[mapped.id] ? archive.games[mapped.id] : null;
    let created = false;
    if (record && gameKeyFor(record.url) !== key) {
      const finished = finalizeRecord(record, { now: Date.now(), reason: 'navigation' });
      archive.games[finished.id] = finished;
      delete live[tab.id];
      record = null;
    }
    if (!record) record = findReusable(archive, key);
    if (!record) {
      record = newRecord(snapshot, { site });
      created = true;
    }
    const applied = applySnapshot(record, snapshot, { site });
    if (applied.previous) {
      const finished = finalizeRecord(applied.previous, { now: Date.now(), reason: 'game-changed' });
      archive.games[finished.id] = finished;
      created = true;
    }
    const current = applied.record;
    archive.games[current.id] = current;
    const mappingChanged = !mapped || mapped.id !== current.id;
    live[tab.id] = { id: current.id, key: current.key };
    if (applied.changed || created || applied.previous || mappingChanged) {
      await setLocal(KEYS.archive, trimArchive(archive));
      await setSession(KEYS.live, live);
      await writeState({ tabId: tab.id, site, record: current, kind: 'recording' });
      setBadge(tab.id, current.status === 'finished' ? '✓' : 'REC', current.status === 'finished' ? '#315c45' : '#b23b3b', settings.showBadge);
      flushRecorderSync().catch(() => {});
    }
    return { ok: true, recording: current.status !== 'finished', gameId: current.id, moveCount: current.moves.length };
  })().finally(() => { readLocks.delete(tab.id); });
  readLocks.set(tab.id, run);
  return run;
}

export async function startRecording(tabId) {
  if (!Number.isInteger(tabId) || !chrome.tabs?.get) throw new Error('Open the chess tab, then try again.');
  const tab = await chrome.tabs.get(tabId);
  if (!tab?.id) throw new Error('The tab is no longer open.');
  const custom = await loadCustomSites();
  if (!siteForUrl(tab.url || '', custom)) throw new Error('This tab is not a registered chess app.');
  const key = gameKeyFor(tab.url || '');
  const map = await getSession(KEYS.suppressed, {});
  if (key && map[key]) {
    delete map[key];
    await setSession(KEYS.suppressed, map);
  }
  return recordActivity(tab, tab.url || '');
}

export async function stopRecording(tabId) {
  if (!Number.isInteger(tabId)) throw new Error('No tab to stop.');
  const live = await getSession(KEYS.live, {});
  const mapped = live[tabId];
  if (!mapped) return { ok: true };
  const archive = await loadArchive();
  const record = archive.games[mapped.id];
  if (record) {
    const finished = finalizeRecord(record, { now: Date.now(), reason: 'stopped' });
    archive.games[finished.id] = finished;
    await setLocal(KEYS.archive, trimArchive(archive));
    const map = await getSession(KEYS.suppressed, {});
    if (finished.key) map[finished.key] = Date.now() + SUPPRESS_MS;
    await setSession(KEYS.suppressed, map);
    const site = siteForUrl(finished.url || '', await loadCustomSites());
    await writeState({ tabId, site, record: finished, kind: 'stopped' });
    setBadge(tabId, 'OFF', '#6e796c');
    flushRecorderSync().catch(() => {});
  }
  delete live[tabId];
  await setSession(KEYS.live, live);
  return { ok: true, gameId: record?.id || null };
}

export async function finalizeTab(tabId, reason = 'tab-closed') {
  const live = await getSession(KEYS.live, {});
  const mapped = live[tabId];
  if (!mapped) return { ok: true };
  const archive = await loadArchive();
  const record = archive.games[mapped.id];
  delete live[tabId];
  await setSession(KEYS.live, live);
  if (!record || record.status !== 'live') return { ok: true, gameId: record?.id || null };
  const finished = finalizeRecord(record, { now: Date.now(), reason });
  archive.games[finished.id] = finished;
  await setLocal(KEYS.archive, trimArchive(archive));
  const settings = await loadRecorderSettings();
  if (reason === 'tab-closed') clearBadge(tabId);
  else setBadge(tabId, '✓', '#315c45', settings.showBadge);
  flushRecorderSync().catch(() => {});
  return { ok: true, gameId: finished.id };
}

export async function noteTabUrl(tabId, url) {
  const custom = await loadCustomSites();
  const onSite = Boolean(siteForUrl(url || '', custom));
  const live = await getSession(KEYS.live, {});
  const mapped = live[tabId];
  let result = { ok: true };
  if (mapped) {
    const archive = await loadArchive();
    const record = archive.games[mapped.id];
    if (!record) {
      delete live[tabId];
      await setSession(KEYS.live, live);
    } else if (gameKeyFor(record.url) !== gameKeyFor(url)) {
      result = await finalizeTab(tabId, 'navigation');
    }
  }
  if (!onSite) {
    clearBadge(tabId);
    const state = await getSession(KEYS.state, null);
    if (state?.tabId === tabId) await writeState({ tabId, site: null, kind: 'idle' });
  }
  return result;
}

export async function recorderStatus() {
  const [settings, sites, archive, state] = await Promise.all([
    loadRecorderSettings(), recorderSites(), loadArchive(), getSession(KEYS.state, null),
  ]);
  const games = Object.values(archive.games || {});
  const recent = games
    .filter((record) => record.status === 'finished')
    .sort((a, b) => (b.endedAt || b.updatedAt || 0) - (a.endedAt || a.updatedAt || 0))
    .slice(0, 8)
    .map(summaryRecord);
  const live = games
    .filter((record) => record.status === 'live')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 3)
    .map(summaryRecord);
  return {
    settings,
    sites,
    state,
    recent,
    live,
    pending: games.filter((record) => record.sync?.pending).length,
    synced: games.filter((record) => record.sync?.status === 'synced').length,
    archiveCount: games.length,
    cloud: Boolean(settings.endpoint && settings.token),
  };
}

export async function recorderPgn(id) {
  const archive = await loadArchive();
  const record = archive.games[id];
  if (!record) throw new Error('That game is not in the archive.');
  return pgnFromRecord(record);
}

export async function recorderExport() {
  const archive = await loadArchive();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    games: Object.values(archive.games || {})
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
      .map((record) => ({ ...publicRecord(record), moves: publicMoves(record.moves) })),
  };
}

async function endpointPermitted(endpoint) {
  try {
    const url = new URL(endpoint);
    if (!chrome.permissions?.contains) return true;
    return await chrome.permissions.contains({ origins: [`${url.origin}/*`] });
  } catch {
    return false;
  }
}

async function postJson(url, token, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
    return data || { ok: true };
  } finally {
    clearTimeout(timer);
  }
}

function keepSyncAlarm() {
  try { chrome.alarms?.create?.(SYNC_ALARM, { periodInMinutes: 1 }); } catch { /* no alarms in this context */ }
}

function clearSyncAlarm() {
  try { chrome.alarms?.clear?.(SYNC_ALARM); } catch { /* no alarms in this context */ }
}

let flushing = null;
let lastFlushAt = 0;

export function flushRecorderSync({ force = false } = {}) {
  if (flushing) return flushing;
  const now = Date.now();
  if (!force && now - lastFlushAt < SYNC_INTERVAL_MS) return Promise.resolve({ ok: true, skipped: true });
  lastFlushAt = now;
  flushing = runFlush().finally(() => { flushing = null; });
  return flushing;
}

async function runFlush() {
  const settings = await loadRecorderSettings();
  if (!settings.endpoint || !settings.token) return { ok: true, local: true };
  const archive = await loadArchive();
  const pending = Object.values(archive.games || {}).filter((record) => record.sync?.pending);
  if (!pending.length) {
    clearSyncAlarm();
    return { ok: true, synced: 0 };
  }
  keepSyncAlarm();
  if (!(await endpointPermitted(settings.endpoint))) {
    const latest = await loadArchive();
    for (const record of pending) {
      const current = latest.games[record.id];
      if (!current) continue;
      current.sync = {
        ...(current.sync || {}),
        pending: true,
        status: 'needs-permission',
        error: 'Allow this endpoint in the extension popup.',
        at: Date.now(),
      };
    }
    await setLocal(KEYS.archive, latest);
    return { ok: false, needsPermission: true };
  }
  const updates = new Map();
  for (const record of pending) {
    const from = Math.max(0, Number(record.sync?.uploadedPly) || 0);
    const moves = record.moves.slice(from);
    try {
      await postJson(`${settings.endpoint}/api/games`, settings.token, {
        game: publicRecord(record),
        moves: publicMoves(moves),
      });
      updates.set(record.id, {
        pending: false,
        uploadedPly: record.moves.length,
        status: 'synced',
        at: Date.now(),
        error: null,
      });
    } catch (err) {
      updates.set(record.id, {
        ...(record.sync || {}),
        pending: true,
        status: 'error',
        error: String(err?.message || err).slice(0, 200),
        at: Date.now(),
      });
    }
  }
  // Re-read before writing so a move recorded during the upload is not lost.
  const latest = await loadArchive();
  for (const [id, sync] of updates) {
    const current = latest.games[id];
    if (!current) continue;
    const uploadedPly = Number(sync.uploadedPly) || 0;
    const lateMoves = sync.status === 'synced' && current.moves.length > uploadedPly;
    current.sync = lateMoves
      ? { ...(current.sync || {}), ...sync, pending: true, status: 'pending' }
      : { ...(current.sync || {}), ...sync };
  }
  await setLocal(KEYS.archive, latest);
  if (Object.values(latest.games || {}).some((record) => record.sync?.pending)) keepSyncAlarm();
  else clearSyncAlarm();
  const values = [...updates.values()];
  return {
    ok: true,
    synced: values.filter((sync) => sync.status === 'synced').length,
    failed: values.filter((sync) => sync.status === 'error').length,
  };
}

export async function pruneRecorder({ now = Date.now() } = {}) {
  const archive = await loadArchive();
  let changed = false;
  for (const record of Object.values(archive.games || {})) {
    if (record.status === 'live' && now - (record.updatedAt || 0) > 12 * 60 * 60 * 1000) {
      archive.games[record.id] = finalizeRecord(record, { now, reason: 'stale' });
      changed = true;
    }
  }
  if (changed) await setLocal(KEYS.archive, trimArchive(archive));
  return { ok: true, changed };
}
