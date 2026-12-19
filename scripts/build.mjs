#!/usr/bin/env node
// Builds a self-contained, loadable MV3 extension into dist/.
//
//   node scripts/build.mjs          production (minified, no sourcemaps)
//   node scripts/build.mjs --dev    development (unminified, sourcemaps)
//
// Steps (sequential): clean dist/ once -> popup (popup.html, ES modules) -> content script (single IIFE + CSS)
// -> service worker (single IIFE, classic worker) -> dist/manifest.json (version from package.json) -> icons
// -> verify-dist.
import { build } from 'vite';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDist } from './verify-dist.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const dev = process.argv.includes('--dev');
const mode = dev ? 'development' : 'production';

const common = {
  root,
  mode,
  logLevel: 'warn',
  configFile: false,
  publicDir: false,
  resolve: { alias: { '@': resolve(root, 'src') } },
  define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
};

const buildOpts = {
  emptyOutDir: false,
  target: 'chrome116',
  minify: dev ? false : 'esbuild',
  sourcemap: dev,
  reportCompressedSize: false,
};

/** Single-file IIFE bundle (no imports, no chunks) for content scripts / classic service workers. */
function iifeConfig({ entry, outDir, fileName, name, cssFileName }) {
  return {
    ...common,
    build: {
      ...buildOpts,
      outDir: resolve(dist, outDir),
      cssCodeSplit: false,
      lib: { entry: resolve(root, entry), name, formats: ['iife'], fileName: () => fileName },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
          assetFileNames: (info) =>
            cssFileName && info.name && info.name.endsWith('.css') ? cssFileName : '[name][extname]',
        },
      },
    },
  };
}

async function step(label, fn) {
  const t = Date.now();
  process.stdout.write(`- ${label} ... `);
  await fn();
  console.log(`ok (${Date.now() - t} ms)`);
}

async function main() {
  const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  console.log(`Building ${pkg.name}@${pkg.version} (${mode})`);

  await step('clean dist/', () => rm(dist, { recursive: true, force: true }).then(() => mkdir(dist)));

  await step('popup', () =>
    build({
      configFile: resolve(root, 'vite.config.ts'),
      root,
      mode,
      logLevel: 'warn',
      publicDir: false,
      build: { ...buildOpts, outDir: dist },
    }),
  );

  await step('content script', () =>
    build(
      iifeConfig({
        entry: 'src/content/content-entry.ts',
        outDir: 'content',
        fileName: 'content-main.js',
        name: 'IrctcCopilotContent',
        cssFileName: 'content-styles.css',
      }),
    ),
  );

  await step('service worker', () =>
    build(
      iifeConfig({
        entry: 'src/background/service-worker-entry.ts',
        outDir: 'background',
        fileName: 'service-worker.js',
        name: 'IrctcCopilotServiceWorker',
      }),
    ),
  );

  await step('manifest.json', async () => {
    const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
    manifest.version = pkg.version;
    await writeFile(resolve(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  });

  await step('icons', async () => {
    const src = resolve(root, 'icons');
    if (!existsSync(src)) throw new Error('icons/ missing - run `node scripts/generate-icons.mjs`');
    await cp(src, resolve(dist, 'icons'), { recursive: true, filter: (p) => !p.endsWith('.DS_Store') });
  });

  const problems = await verifyDist(dist, { expectedVersion: pkg.version });
  if (problems.length) {
    console.error(`\nverify-dist FAILED:\n${problems.map((p) => `  x ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(
    '- verify-dist ... ok\n\nLoad unpacked: chrome://extensions -> Developer mode -> Load unpacked -> dist/',
  );
}

main().catch((err) => {
  console.error(`\nBuild failed: ${err && err.stack ? err.stack : err}`);
  process.exit(1);
});
