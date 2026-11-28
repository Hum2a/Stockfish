// Zip extension/dist for the Chrome Web Store. The manifest sits at the root
// of the archive. Test fixtures are left out of the upload package.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipFiles, zipFiles } from './zip-store.mjs';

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
try {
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
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        files.push({
          name: path.relative(staging, full).split(path.sep).join('/'),
          data: fs.readFileSync(full),
        });
      }
    }
  };
  walk(staging);
  fs.writeFileSync(out, zipFiles(files));
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}

const packedFiles = unzipFiles(fs.readFileSync(out));
const names = packedFiles.map((file) => file.name);
if (!names.includes('manifest.json')) {
  console.error('manifest.json is not at the root of the zip.');
  process.exit(1);
}
if (names.some((name) => name.startsWith('fixtures/') || name === 'fixture-runner.html' || name === 'fixture-runner.js')) {
  console.error('Test fixtures were packed into the store zip.');
  process.exit(1);
}
const packed = JSON.parse(packedFiles.find((file) => file.name === 'manifest.json').data.toString('utf8'));
if (packed.version !== manifest.version) {
  console.error('Packed manifest version does not match extension/dist.');
  process.exit(1);
}
console.log(`\nStore package (${packed.version}):\n  ${out}\n`);
