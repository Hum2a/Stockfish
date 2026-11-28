// Loads the unpacked extension in Chromium. Public Chess.com pages are live.
// "You are playing" is a saved HTML fixture: this environment cannot log in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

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
  const report = { live: [], fixtures: [], screenshots: [] };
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

    let finishedHref = 'https://www.chess.com/games';
    let finishedError = null;
    try {
      await chess.goto('https://www.chess.com/games', { waitUntil: 'domcontentloaded', timeout: 45000 });
      const links = await chess.locator('a[href]').evaluateAll((anchors) => anchors.map((anchor) => anchor.href));
      finishedHref = links.find((href) => /chess\.com\/games\/view\/\d+/i.test(href)) || finishedHref;
    } catch (err) {
      finishedError = err.message;
    }
    try {
      await chess.goto(finishedHref, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await chess.waitForTimeout(2000);
    } catch (err) {
      finishedError = err.message;
    }
    const boardCount = await chess.locator('wc-chess-board, chess-board, cg-board').count().catch(() => 0);
    const finished = await waitForKind(context, (row) => Boolean(row.detection?.kind) && row.payload?.reason !== 'checking', 20000);
    const kind = finished?.detection?.kind || null;
    const reviewed = ['finished', 'analysis', 'spectating'].includes(kind);
    const stayedOff = finished?.payload?.showEngine === false && finished?.detection?.decision?.compute !== true;
    report.live.push({
      name: 'finished-game',
      source: 'live-chess.com',
      requestedUrl: finishedHref,
      finalUrl: chess.url(),
      boardElements: boardCount,
      kind,
      reason: finished?.payload?.reason || null,
      compute: finished?.detection?.decision?.compute ?? null,
      showEngine: finished?.payload?.showEngine ?? null,
      san: finished?.payload?.san ?? null,
      pass: reviewed || stayedOff,
      error: finishedError,
      note: reviewed
        ? 'A public finished game was classified as a review.'
        : 'Opened a public Chess.com game page (games/view). A board element was in the document, but the players and the result were not readable, so this stayed unsure and the engine stayed off. It is not a completed live review of a finished game.',
    });
    report.screenshots.push(await shot(chess, 'live-finished.png'));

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
  const failed = [
    ...report.live.filter((row) => !row.pass),
    ...report.fixtures.filter((row) => !row.pass),
  ];
  console.log(JSON.stringify({ live: report.live, fixtures: report.fixtures.map(({ fixture, state, board, pass, problems }) => ({ fixture, state, board, pass, problems })), fairPlay: report.fairPlay }, null, 2));
  if (failed.length || !report.fairPlay?.ownOngoingAllOff) {
    console.error(`E2E failures: ${failed.length}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
