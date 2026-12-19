#!/usr/bin/env node
// Verifies dist/ is a complete, self-contained MV3 extension:
// every file referenced by dist/manifest.json and dist/popup.html exists, paths are dist-relative,
// permissions match the co-pilot policy, and bundles that must be classic scripts contain no ES imports.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_PERMISSIONS = ['alarms', 'notifications', 'storage'];
const EXPECTED_HOSTS = ['https://www.irctc.co.in/*'];

export async function verifyDist(dist, { expectedVersion } = {}) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const manifestPath = join(dist, 'manifest.json');
  if (!existsSync(manifestPath)) return ['dist/manifest.json missing'];

  let m;
  try {
    m = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    return [`dist/manifest.json is not valid JSON: ${e.message}`];
  }

  if (m.manifest_version !== 3) fail('manifest_version must be 3');
  if (expectedVersion && m.version !== expectedVersion)
    fail(`version ${m.version} != package.json ${expectedVersion}`);

  const perms = [...(m.permissions ?? [])].sort();
  if (JSON.stringify(perms) !== JSON.stringify(EXPECTED_PERMISSIONS))
    fail(`permissions must be exactly ${EXPECTED_PERMISSIONS.join(', ')} (got ${perms.join(', ')})`);
  if (JSON.stringify(m.host_permissions ?? []) !== JSON.stringify(EXPECTED_HOSTS))
    fail(`host_permissions must be exactly ${EXPECTED_HOSTS.join(', ')}`);

  const refs = new Set();
  const add = (p, why) => {
    if (typeof p !== 'string' || !p) return fail(`${why}: missing path`);
    if (p.startsWith('dist/') || p.startsWith('/') || p.includes('..')) fail(`${why}: bad path "${p}"`);
    refs.add(p);
  };
  add(m.background?.service_worker, 'background.service_worker');
  for (const [i, cs] of (m.content_scripts ?? []).entries()) {
    for (const p of cs.js ?? []) add(p, `content_scripts[${i}].js`);
    for (const p of cs.css ?? []) add(p, `content_scripts[${i}].css`);
  }
  add(m.action?.default_popup, 'action.default_popup');
  for (const p of Object.values(m.action?.default_icon ?? {})) add(p, 'action.default_icon');
  for (const p of Object.values(m.icons ?? {})) add(p, 'icons');
  for (const size of ['16', '32', '48', '128']) if (!m.icons?.[size]) fail(`icons.${size} missing`);

  for (const p of refs) if (!existsSync(join(dist, p))) fail(`referenced file missing: ${p}`);

  // popup.html assets
  const popup = m.action?.default_popup;
  if (popup && existsSync(join(dist, popup))) {
    const html = readFileSync(join(dist, popup), 'utf8');
    if (!/<div id="app"><\/div>/.test(html)) fail('popup.html: <div id="app"></div> missing');
    if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/.test(html)) fail('popup.html: inline <script> violates CSP');
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^(https?:|data:|#)/.test(url)) continue;
      if (url.includes('/src/')) fail(`popup.html references unbuilt source ${url}`);
      const rel = url.replace(/^\.?\//, '');
      if (!existsSync(join(dirname(join(dist, popup)), rel)) && !existsSync(join(dist, rel)))
        fail(`popup.html asset missing: ${url}`);
    }
  }

  // Classic-script bundles must not contain static ES module syntax.
  const classic = [m.background?.service_worker, ...(m.content_scripts ?? []).flatMap((c) => c.js ?? [])];
  const isModuleSw = m.background?.type === 'module';
  for (const p of classic) {
    if (!p || !existsSync(join(dist, p))) continue;
    if (isModuleSw && p === m.background.service_worker) continue;
    const code = readFileSync(join(dist, p), 'utf8');
    if (/^\s*(import\s[^(]|export\s)/m.test(code))
      fail(`${p} contains ES module import/export (must be IIFE)`);
  }

  // Nothing that should never ship.
  for (const bad of ['node_modules', 'src', 'tests', 'package.json']) {
    if (existsSync(join(dist, bad))) fail(`dist/ must not contain ${bad}`);
  }
  return problems;
}

export function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? listFiles(p, base) : [p.slice(base.length + 1)];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dist = resolve(root, process.argv[2] ?? 'dist');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const problems = await verifyDist(dist, { expectedVersion: pkg.version });
  if (problems.length) {
    console.error(problems.map((p) => `x ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`dist/ OK (${listFiles(dist).length} files)`);
}
