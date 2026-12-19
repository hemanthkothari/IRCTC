#!/usr/bin/env node
// Zips dist/ into irctc-copilot-<version>.zip at the repo root (uses the system `zip`, macOS/Linux).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDist } from './verify-dist.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const problems = await verifyDist(dist, { expectedVersion: version });
if (problems.length) {
  console.error(`dist/ is not valid, run \`npm run build\` first:\n${problems.join('\n')}`);
  process.exit(1);
}
if (readdirHasMaps(dist))
  console.warn('warning: dist/ contains sourcemaps (dev build); use `npm run build` for releases');

const out = join(root, `irctc-copilot-${version}.zip`);
if (existsSync(out)) rmSync(out);
const r = spawnSync('zip', ['-qr', '-X', out, '.', '-x', '*.DS_Store'], { cwd: dist, stdio: 'inherit' });
if (r.error || r.status !== 0) {
  console.error(`zip failed: ${r.error?.message ?? `exit ${r.status}`}`);
  process.exit(1);
}
console.log(`Packaged ${out}`);

function readdirHasMaps(dir) {
  const r2 = spawnSync('find', [dir, '-name', '*.map'], { encoding: 'utf8' });
  return Boolean(r2.stdout && r2.stdout.trim());
}
