// Lists test files and passes them to `node --test`. A directory argument is not
// reliable with every Node build, and shell globs are not portable.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || 'tests');
const files = readdirSync(dir)
  .filter((name) => name.endsWith('.js') || name.endsWith('.mjs'))
  .sort()
  .map((name) => path.join(dir, name));
if (!files.length) {
  console.error(`No tests in ${dir}`);
  process.exit(1);
}
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
