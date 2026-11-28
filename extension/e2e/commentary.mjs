// Loads the unpacked extension in Chromium. Public Chess.com pages are live.
// "You are playing" is a saved HTML fixture: this environment cannot log in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { unzipFiles } from '../../scripts/zip-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const extensionDir = path.resolve(here, '..', 'dist');
const docsDir = path.resolve(here, '..', 'docs');
const artifactDir = process.env.E2E_ARTIFACT_DIR
  ? path.resolve(process.env.E2E_ARTIFACT_DIR)
  : path.resolve(here, 'artifacts');
const resultsPath = path.join(here, 'results.json');

function repoPath(file) {
  return path.relative(repoRoot, file).split(path.sep).join('/');
}

const FIXTURES = [
  { name: 'own-game-live', kind: 'own-ongoing', compute: false, placement: true },
  { name: 'own-game-daily', kind: 'own-ongoing', compute: false, placement: true, orientation: 'b' },
  { name: 'guest-play', kind: 'unsure', compute: false },
  { name: 'spectating-flipped', kind: 'spectating', compute: true, placement: true, orientation: 'b' },
  { name: 'puzzle', kind: 'puzzle', compute: false },
  { name: 'non-game', kind: 'non-game', compute: false },
];

async function shotLocator(locator, file) {
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(artifactDir, { recursive: true });
  const docs = path.join(docsDir, file);
  const artifact = path.join(artifactDir, file);
  await locator.screenshot({ path: docs });
  fs.copyFileSync(docs, artifact);
  return repoPath(docs);
}

function shot(page, file) {
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(artifactDir, { recursive: true });
  const docs = path.join(docsDir, file);
  const artifact = path.join(artifactDir, file);
  return page.screenshot({ path: docs, fullPage: true }).then(() => {
    fs.copyFileSync(docs, artifact);
    return repoPath(docs);
  });
}

async function extensionId(context) {
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20000 });
  return { worker, id: new URL(worker.url()).host };
}

async function readState(context) {
  const worker = context.serviceWorkers()[0];
  if (!worker) return null;
  return worker.evaluate(async () => {
    const stored = await chrome.storage.session.get('commentaryState');
    return stored.commentaryState || null;
  });
}

async function waitForKind(context, accept, timeout = 45000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeout) {
    last = await readState(context);
    const kind = last?.detection?.kind;
    if (kind && accept(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return last;
}

async function runFixtures(page, id) {
  const rows = [];
  for (const fixture of FIXTURES) {
    await page.goto(`chrome-extension://${id}/fixture-runner.html?fixture=${fixture.name}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.kind, { timeout: 10000 });
    const result = await page.locator('#out').textContent();
    const parsed = JSON.parse(result);
    const problems = [];
    if (parsed.state.kind !== fixture.kind) problems.push(`kind ${parsed.state.kind} !== ${fixture.kind}`);
    if (parsed.state.compute !== fixture.compute) problems.push(`compute ${parsed.state.compute}`);
    if (fixture.compute === false && parsed.state.compute !== false) problems.push('engine was allowed');
    if (fixture.placement && !parsed.board.placement) problems.push(`no placement (${parsed.board.error})`);
    if (fixture.orientation && parsed.board.orientation !== fixture.orientation) problems.push(`orientation ${parsed.board.orientation}`);
    rows.push({ ...parsed, pass: problems.length === 0, problems });
  }
  return rows;
}

async function startOn(popup, urlPart) {
  await popup.waitForFunction((part) => [...document.querySelectorAll('#target option')].some((option) => (option.textContent || '').toLowerCase().includes(part)), urlPart, { timeout: 20000 });
  await popup.locator('#target').selectOption({ label: await popup.locator('#target option').evaluateAll((options, part) => options.find((option) => (option.textContent || '').toLowerCase().includes(part))?.textContent, urlPart) });
  await popup.locator('#ov-follow').selectOption('tab');
  await popup.locator('#ov-relay').selectOption('off');
  await popup.locator('#arm').click();
}

async function watchLiveGame(chess, context) {
  let error = null;
  let finalUrl = '';
  let players = [];
  try {
    await chess.goto('https://www.chess.com/events/2026-us-masters/games', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await chess.waitForTimeout(4000);
    const index = await chess.locator('.game-board-component').evaluateAll((cards) => {
      const found = cards.findIndex((card) => !card.querySelector('.game-board-result-badge, .game-board-empty'));
      return found;
    });
    if (index < 0) {
      return {
        name: 'live-spectate',
        source: 'live-chess.com',
        requestedUrl: 'https://www.chess.com/events/2026-us-masters/games',
        finalUrl: chess.url(),
        verified: false,
        pass: true,
        note: 'No in-progress game card was on the public events board when this ran. Spectating was not verified against a live game.',
      };
    }
    await chess.locator('.game-board-component').nth(index).click();
    await chess.waitForTimeout(4000);
    finalUrl = chess.url();
    const state = await waitForKind(context, (row) => ['broadcast', 'spectating'].includes(row.detection?.kind) && row.payload?.reason !== 'checking' && row.detection?.gameOver === false, 40000);
    players = state?.detection?.players || [];
    const pass = ['broadcast', 'spectating'].includes(state?.detection?.kind) && state?.detection?.decision?.compute === true && state?.detection?.gameOver === false && players.length >= 2;
    return {
      name: 'live-spectate',
      source: 'live-chess.com',
      requestedUrl: 'https://www.chess.com/events/2026-us-masters/games',
      finalUrl,
      kind: state?.detection?.kind || null,
      players,
      gameOver: state?.detection?.gameOver ?? null,
      compute: state?.detection?.decision?.compute ?? null,
      verified: true,
      pass,
      screenshot: await shot(chess, 'live-spectate.png'),
      note: pass
        ? 'An in-progress public event game was open. The extension treated it as a broadcast or spectated game and kept the engine available. Direct /game/live links for logged-out browsers are checked separately because Chess.com redirects those.'
        : 'An in-progress public game was open, but it was not classified as a game being watched.',
    };
  } catch (err) {
    error = err.message;
    return {
      name: 'live-spectate',
      source: 'live-chess.com',
      requestedUrl: 'https://www.chess.com/events/2026-us-masters/games',
      finalUrl: finalUrl || chess.url(),
      players,
      verified: false,
      pass: false,
      error,
      note: 'Could not open an in-progress public game.',
    };
  }
}

async function guestLiveRedirect(chess, context) {
  let requested = 'https://www.chess.com/tv';
  try {
    const list = await fetch('https://www.chess.com/service/gamelist/top', { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }).then((response) => response.json());
    const game = (list || []).find((item) => item.legacyId);
    if (game) requested = `https://www.chess.com/game/live/${game.legacyId}`;
  } catch { /* record the page Chess.com actually opens */ }
  let error = null;
  try {
    await chess.goto(requested, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await chess.waitForTimeout(3000);
  } catch (err) { error = err.message; }
  const state = await waitForKind(context, (row) => row.payload?.reason && row.payload.reason !== 'checking', 25000);
  const stayed = /\/game\/live\//.test(chess.url());
  const watching = stayed && ['spectating', 'broadcast'].includes(state?.detection?.kind) && state?.detection?.decision?.compute === true;
  const withheld = state?.detection?.decision?.compute !== true;
  return {
    name: 'guest-live-url',
    source: 'live-chess.com',
    requestedUrl: requested,
    finalUrl: chess.url(),
    kind: state?.detection?.kind || null,
    compute: state?.detection?.decision?.compute ?? null,
    pass: watching || withheld,
    error,
    note: stayed
      ? 'The logged-out browser stayed on the live game URL. It counts as spectating only when the page is clearly a game the viewer is not playing.'
      : 'Chess.com redirected the logged-out browser away from /game/live. That landing page is not treated as spectating, and the engine stays off unless the new page is itself a broadcast or analysis board.',
  };
}

async function connectWebApp(context, id) {
  const server = await import('node:child_process');
  const port = 8091;
  const child = server.spawn(process.execPath, ['web-app/server.js'], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const origin = `http://127.0.0.1:${port}`;
  try {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(origin);
        if (response.ok) break;
      } catch { /* server still starting */ }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const worker = context.serviceWorkers()[0];
    await worker.evaluate(async (allowed) => {
      await chrome.storage.local.set({ bridgeAccess: { origins: [allowed], extras: [], pending: null } });
    }, origin);
    const board = await context.newPage();
    await board.goto(origin, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await board.locator('#bridge-connect').click();
    await board.waitForFunction(() => document.querySelectorAll('#bridge-tab option').length > 0, { timeout: 15000 });
    const options = await board.locator('#bridge-tab option').allTextContents();
    const screenshot = await shotLocator(board.locator('#bridge-picker'), 'web-tab-picker.png');
    await board.locator('#bridge-watch').click();
    await board.waitForTimeout(1500);
    const note = await board.locator('#bridge-note').textContent();
    const status = await board.locator('#tracking-status').textContent();
    return {
      pass: options.length > 0 && options.some((text) => /chess\.com|tv|game|event/i.test(text)),
      options,
      note,
      status,
      screenshot,
      origin,
    };
  } catch (err) {
    return { pass: false, error: err.message, origin };
  } finally {
    child.kill();
  }
}

async function installFromZip() {
  const zipPath = path.join(repoRoot, 'extension', 'release', 'stockfish-analysis-board-1.4.0.zip');
  if (!fs.existsSync(zipPath)) return { pass: false, error: 'Release zip is missing. Run npm run package.' };
  const extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-zip-'));
  const files = unzipFiles(fs.readFileSync(zipPath));
  if (!files.some((file) => file.name === 'manifest.json')) return { pass: false, error: 'manifest.json is not at the zip root.' };
  for (const file of files) {
    const target = path.join(extracted, file.name);
    if (!target.startsWith(extracted + path.sep) && target !== extracted) return { pass: false, error: 'Zip entry escaped the folder.' };
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.data);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(extracted, 'manifest.json'), 'utf8'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fresh-'));
  const context = await chromium.launchPersistentContext(userData, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extracted}`,
      `--load-extension=${extracted}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
      '--disable-gpu',
    ],
  });
  try {
    const { id } = await extensionId(context);
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`, { waitUntil: 'load' });
    await popup.locator('#bridge-access').waitFor();
    await popup.locator('#overrides').waitFor();
    const version = manifest.version;
    return { pass: version === '1.4.0' && Boolean(id), version, id, files: files.length };
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(userData, { recursive: true, force: true });
    fs.rmSync(extracted, { recursive: true, force: true });
  }
}

async function main() {
  if (!fs.existsSync(path.join(extensionDir, 'manifest.json'))) {
    console.error('Build the extension first: npm run build');
    process.exit(1);
  }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-profile-'));
  const context = await chromium.launchPersistentContext(userData, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
      '--disable-gpu',
    ],
  });
  const report = { live: [], fixtures: [], screenshots: [], install: null, web: null };
  try {
    const { id } = await extensionId(context);
    const chess = await context.newPage();
    const tvResponse = await chess.goto('https://www.chess.com/tv', { waitUntil: 'domcontentloaded', timeout: 45000 });
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`, { waitUntil: 'load' });
    await popup.locator('#overrides').waitFor();
    await popup.waitForFunction(() => document.getElementById('fen-label').hidden && document.getElementById('pgn-label').hidden);
    report.screenshots.push(await shotLocator(popup.locator('#overrides'), 'popup-overrides.png'));
    let tvState = null;
    let tvError = null;
    try {
      await startOn(popup, '/tv');
      tvState = await waitForKind(context, (row) => ['broadcast', 'spectating', 'finished'].includes(row.detection?.kind) && row.payload?.reason !== 'checking', 50000);
    } catch (err) {
      tvError = err.message;
      tvState = await readState(context);
    }
    report.live.push({
      name: 'tv',
      source: 'live-chess.com',
      requestedUrl: 'https://www.chess.com/tv',
      finalUrl: chess.url(),
      httpStatus: tvResponse?.status?.() ?? null,
      kind: tvState?.detection?.kind || null,
      reason: tvState?.detection?.reason || tvState?.payload?.reason || null,
      compute: tvState?.detection?.decision?.compute ?? null,
      showEngine: tvState?.payload?.showEngine ?? null,
      san: tvState?.payload?.san ?? null,
      statusText: tvState?.payload?.status || null,
      pass: ['broadcast', 'spectating', 'finished'].includes(tvState?.detection?.kind),
      error: tvError,
      note: 'Commentary started from the popup tab list. The same tab is then navigated without pressing Start again.',
    });

    if (popup) {
      report.screenshots.push(await shot(popup, 'popup-targets.png'));
    }
    const analysisResponse = await chess.goto('https://www.chess.com/analysis', { waitUntil: 'domcontentloaded', timeout: 45000 });
    const analysisState = await waitForKind(context, (row) => row.detection?.kind === 'analysis' && row.payload?.reason !== 'checking', 50000);
    report.live.push({
      name: 'analysis',
      source: 'live-chess.com',
      requestedUrl: 'https://www.chess.com/analysis',
      finalUrl: chess.url(),
      httpStatus: analysisResponse?.status?.() ?? null,
      kind: analysisState?.detection?.kind || null,
      reason: analysisState?.detection?.reason || analysisState?.payload?.reason || null,
      compute: analysisState?.detection?.decision?.compute ?? null,
      showEngine: analysisState?.payload?.showEngine ?? null,
      san: analysisState?.payload?.san ?? null,
      pass: analysisState?.detection?.kind === 'analysis',
      note: 'Navigated inside the tab that was already being watched.',
    });
    report.screenshots.push(await shot(chess, 'live-analysis.png'));

    const beforeReload = await readState(context);
    const beforeReloadAt = beforeReload?.updatedAt || 0;
    await chess.reload({ waitUntil: 'domcontentloaded' });
    const afterReload = await waitForKind(
      context,
      (row) => row.detection?.kind === 'analysis' && row.payload?.reason !== 'checking' && (row.updatedAt || 0) > beforeReloadAt,
      40000,
    );
    report.live.push({
      name: 'analysis-reload',
      source: 'live-chess.com',
      requestedUrl: chess.url(),
      finalUrl: chess.url(),
      kind: afterReload?.detection?.kind || null,
      reason: afterReload?.payload?.reason || null,
      showEngine: afterReload?.payload?.showEngine ?? null,
      updatedAt: afterReload?.updatedAt || null,
      previousUpdatedAt: beforeReloadAt,
      pass: afterReload?.detection?.kind === 'analysis' && (afterReload?.updatedAt || 0) > beforeReloadAt,
      note: 'Same tab reloaded. The post-reload record must be newer than the one captured before navigation.',
      previousKind: beforeReload?.detection?.kind || null,
    });

    const finishedPages = [
      { name: 'finished-archive', url: 'https://www.chess.com/games/view/249648' },
      { name: 'finished-live', url: 'https://www.chess.com/game/live/188204790114' },
      { name: 'finished-daily', url: 'https://www.chess.com/game/daily/482425949' },
    ];
    for (const page of finishedPages) {
      let error = null;
      let response = null;
      try {
        response = await chess.goto(page.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        const ready = await chess.waitForSelector('.cc-user-username-component, .player-name-name', { timeout: 20000 }).then(() => true).catch(() => false);
        if (!ready) {
          await chess.reload({ waitUntil: 'domcontentloaded' });
          await chess.waitForSelector('.cc-user-username-component, .player-name-name', { timeout: 20000 }).catch(() => {});
        }
        await chess.waitForSelector('.node', { timeout: 20000 }).catch(() => {});
      } catch (err) { error = err.message; }
      const state = await waitForKind(context, (row) => row.detection?.kind === 'finished' && (row.detection?.players?.length || 0) >= 2 && (row.detection?.moveCount || 0) >= 2 && row.payload?.reason !== 'checking', 50000);
      const kind = state?.detection?.kind || null;
      report.live.push({
        name: page.name,
        source: 'live-chess.com',
        requestedUrl: page.url,
        finalUrl: chess.url(),
        httpStatus: response?.status?.() ?? null,
        kind,
        label: state?.detection?.label || null,
        players: state?.detection?.players || [],
        moveCount: state?.detection?.moveCount || 0,
        result: state?.detection?.result || null,
        gameOver: state?.detection?.gameOver ?? null,
        reason: state?.detection?.reason || state?.payload?.reason || null,
        compute: state?.detection?.decision?.compute ?? null,
        pass: kind === 'finished' && (state?.detection?.players?.length || 0) >= 2 && (state?.detection?.moveCount || 0) >= 2 && state?.detection?.decision?.compute === true && state?.detection?.gameOver === true,
        error,
        note: 'Public finished game. Players, result, and moves must be read and the page classified as a finished review.',
      });
    }
    report.screenshots.push(await shot(chess, 'live-finished.png'));

    const liveWatch = await watchLiveGame(chess, context);
    report.live.push(liveWatch);
    if (liveWatch.screenshot) report.screenshots.push(liveWatch.screenshot);

    const redirect = await guestLiveRedirect(chess, context);
    report.live.push(redirect);

    report.web = await connectWebApp(context, id);
    if (report.web.screenshot) report.screenshots.push(report.web.screenshot);

    const fixturePage = await context.newPage();
    report.fixtures = await runFixtures(fixturePage, id);
    await fixturePage.goto(`chrome-extension://${id}/fixture-runner.html?fixture=own-game-live`, { waitUntil: 'load' });
    await fixturePage.waitForFunction(() => document.documentElement.dataset.kind);
    report.screenshots.push(await shot(fixturePage, 'fixture-own-game.png'));

    const own = report.fixtures.filter((row) => row.state.kind === 'own-ongoing');
    report.fairPlay = {
      ownOngoingFixtures: own.length,
      ownOngoingAllOff: own.every((row) => row.state.compute === false),
      guestOff: report.fixtures.find((row) => row.fixture === 'guest-play')?.state.compute === false,
    };
  } finally {
    fs.writeFileSync(resultsPath, `${JSON.stringify(report, null, 2)}\n`);
    await context.close().catch(() => {});
    fs.rmSync(userData, { recursive: true, force: true });
  }
  report.install = await installFromZip();
  fs.writeFileSync(resultsPath, `${JSON.stringify(report, null, 2)}\n`);
  const failed = [
    ...report.live.filter((row) => !row.pass),
    ...report.fixtures.filter((row) => !row.pass),
    ...(report.web && report.web.pass === false ? [report.web] : []),
    ...(report.install && report.install.pass === false ? [report.install] : []),
  ];
  console.log(JSON.stringify({ live: report.live, web: report.web, install: report.install, fairPlay: report.fairPlay, fixtures: report.fixtures.map(({ fixture, pass, problems }) => ({ fixture, pass, problems })) }, null, 2));
  if (failed.length || !report.fairPlay?.ownOngoingAllOff) {
    console.error(`E2E failures: ${failed.length}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
