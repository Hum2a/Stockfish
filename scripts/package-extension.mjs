// Zip extension/dist for the Chrome Web Store. The manifest sits at the root
// of the archive. Test fixtures are left out of the upload package.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'extension', 'dist');
const manifestPath = path.join(dist, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('extension/dist is missing. Run npm run build first.');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(manifest.version || '')) {
  console.error(`Manifest version "${manifest.version}" is not x.y.z.`);
  process.exit(1);
}
const releaseDir = path.join(root, 'extension', 'release');
fs.mkdirSync(releaseDir, { recursive: true });
const out = path.join(releaseDir, `stockfish-analysis-board-${manifest.version}.zip`);
fs.rmSync(out, { force: true });

const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ext-'));
fs.cpSync(dist, staging, {
  recursive: true,
  filter(src) {
    const rel = path.relative(dist, src);
    if (!rel) return true;
    if (rel === 'fixtures' || rel.startsWith(`fixtures${path.sep}`)) return false;
    if (path.basename(src) === 'fixture-runner.html' || path.basename(src) === 'fixture-runner.js') return false;
    return true;
  },
});
execFileSync('zip', ['-r', '-X', out, '.'], { cwd: staging, stdio: 'inherit' });
fs.rmSync(staging, { recursive: true, force: true });

const listing = execFileSync('unzip', ['-Z1', out], { encoding: 'utf8' });
const names = listing.split('\n').filter(Boolean);
if (!names.includes('manifest.json')) {
  console.error('manifest.json is not at the root of the zip.');
  process.exit(1);
}
  if (names.some((name) => name.startsWith('fixtures/') || name === 'fixture-runner.html' || name === 'fixture-runner.js')) {
  console.error('Test fixtures were packed into the store zip.');
  process.exit(1);
}
const packed = JSON.parse(execFileSync('unzip', ['-p', out, 'manifest.json'], { encoding: 'utf8' }));
if (packed.version !== manifest.version) {
  console.error('Packed manifest version does not match extension/dist.');
  process.exit(1);
}
console.log(`\nStore package (${packed.version}):\n  ${out}\n`);
