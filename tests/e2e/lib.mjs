// Shared e2e infrastructure: bundling the fixtures/shim, copying dist/, launching Chromium with the
// unpacked extension, and a network firewall that serves fixtures for https://www.irctc.co.in/nget/**
// and aborts everything else. Nothing here ever reaches the real internet.

import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const CACHE = process.env.IRCTC_E2E_DIR || path.join(os.homedir(), '.cache/irctc_e2e');
export const SHOTS = path.join(CACHE, 'shots');
const BUILD = path.join(CACHE, 'build');
const EXT = path.join(CACHE, 'ext');
const PROFILE = path.join(CACHE, 'profile');

/** Synthetic server clock: the fixture "server" runs this many ms ahead of the local clock. */
export const SERVER_OFFSET_MS = 90_000;

/** Locate Playwright: PLAYWRIGHT_PATH, a local dependency, or a cached npx copy. */
export async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_PATH) candidates.push(process.env.PLAYWRIGHT_PATH);
  try {
    candidates.push(createRequire(path.join(REPO, 'package.json')).resolve('playwright'));
  } catch {
    /* not a local dependency */
  }
  const npx = path.join(os.homedir(), '.npm/_npx');
  if (fs.existsSync(npx)) {
    for (const d of fs.readdirSync(npx)) {
      const p = path.join(npx, d, 'node_modules/playwright');
      if (fs.existsSync(path.join(p, 'package.json'))) candidates.push(p);
    }
  }
  for (const c of candidates) {
    try {
      const dir = c.endsWith('.js') ? path.dirname(c) : c;
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const mod = await import(pathToFileURL(path.join(dir, 'index.mjs')).href);
      // Skip copies whose browser isn't installed.
      const exe = mod.chromium.executablePath();
      if (!fs.existsSync(exe)) continue;
      return { chromium: mod.chromium, version: pkg.version, dir };
    } catch {
      /* try next */
    }
  }
  throw new Error('Playwright with an installed Chromium not found. Run: npx playwright install chromium');
}

/** Bundle the browser shim (IIFE) and the NGET fixtures (ESM for Node). */
export async function buildFixtures() {
  fs.mkdirSync(BUILD, { recursive: true });
  await build({
    entryPoints: [path.join(REPO, 'tests/e2e/shim-entry.ts')],
    bundle: true,
    format: 'iife',
    target: 'chrome116',
    outfile: path.join(BUILD, 'shim.js'),
    logLevel: 'error',
  });
  await build({
    entryPoints: [path.join(REPO, 'tests/fixtures/nget/pages.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: path.join(BUILD, 'pages.mjs'),
    logLevel: 'error',
  });
  const pages = await import(pathToFileURL(path.join(BUILD, 'pages.mjs')).href + `?t=${Date.now()}`);
  const shim = fs.readFileSync(path.join(BUILD, 'shim.js'), 'utf8');
  return { pages, shim };
}

/** Copy dist/ to the scratch dir so the real dist/ is never touched by Chrome. */
export function copyDist() {
  const dist = path.join(REPO, 'dist');
  if (!fs.existsSync(path.join(dist, 'manifest.json')))
    throw new Error('dist/ missing: run npm run build first');
  fs.rmSync(EXT, { recursive: true, force: true });
  fs.cpSync(dist, EXT, { recursive: true });
  return EXT;
}

export function freshProfile() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  return PROFILE;
}

/** Build a fixture document: page HTML + inline shim (the fixture "server" owns the CSP). */
export function fixtureDoc(body, shim, title = 'IRCTC fixture') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body>${body}<script>${shim.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}

/**
 * Network firewall. `routes` maps a pathname (+optional ?fx=) to fixture HTML.
 * Returns a log of every request seen, split into served/aborted.
 */
export async function installFirewall(context, resolveFixture) {
  const log = { served: [], aborted: [], head: [], swFetches: [] };
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    let fromSW = false;
    try {
      fromSW = !!req.serviceWorker?.();
    } catch {
      /* older Playwright */
    }
    if (fromSW) log.swFetches.push(`${req.method()} ${url}`);
    // Extension-internal and inline resources never touch the network.
    if (/^(chrome-extension|data|blob):/.test(url)) return route.continue();
    if (url.startsWith('https://www.irctc.co.in/nget/')) {
      const date = new Date(Date.now() + SERVER_OFFSET_MS).toUTCString();
      if (req.method() === 'HEAD') {
        log.head.push({ url, date, fromSW });
        return route.fulfill({ status: 200, headers: { Date: date, 'Content-Type': 'text/html' }, body: '' });
      }
      const html = resolveFixture(new URL(url));
      if (html) {
        log.served.push(url);
        return route.fulfill({
          status: 200,
          headers: { Date: date, 'Content-Type': 'text/html; charset=utf-8' },
          body: html,
        });
      }
    }
    log.aborted.push(`${req.method()} ${url}${fromSW ? ' [sw]' : ''}`);
    return route.abort('blockedbyclient');
  });
  return log;
}

export async function launch(chromium, extDir, profileDir) {
  const context = await chromium.launchPersistentContext(profileDir, {
    channel: 'chromium', // full Chromium build in new-headless mode (supports extensions)
    headless: process.env.HEADED ? false : true,
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      // Belt and braces: even if a request escaped Playwright routing, DNS for every host fails.
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  return { context, sw, extId };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The real action popup is not exposed as a Playwright Page, so drive it over the browser CDP session
 * (non-flattened Target.attachToTarget + Target.sendMessageToTarget). Opened with chrome.action.openPopup()
 * from the service worker, it is a genuine popup: no sender.tab, exactly like a user click on the icon.
 */
export async function openActionPopup(context, sw, extId) {
  const browser = context.browser();
  const cdp = await browser.newBrowserCDPSession();
  await sw.evaluate(() => chrome.action.openPopup());
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    target = targetInfos.find((t) => t.type === 'page' && t.url === `chrome-extension://${extId}/popup.html`);
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('action popup target not found');
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId: target.targetId,
    flatten: false,
  });
  let seq = 0;
  const pending = new Map();
  const listeners = [];
  cdp.on('Target.receivedMessageFromTarget', (ev) => {
    if (ev.sessionId !== sessionId) return;
    const msg = JSON.parse(ev.message);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} ${msg.error.data ?? ''}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const l of listeners) l(msg.method, msg.params);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      cdp
        .send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) })
        .catch(reject);
    });
  const console = [];
  listeners.push((method, p) => {
    if (method === 'Runtime.consoleAPICalled')
      console.push({ type: p.type, text: p.args.map((a) => a.value ?? a.description).join(' ') });
    if (method === 'Runtime.exceptionThrown')
      console.push({
        type: 'exception',
        text: p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text,
      });
    if (method === 'Log.entryAdded')
      console.push({ type: p.entry.level, text: `${p.entry.source}: ${p.entry.text} ${p.entry.url ?? ''}` });
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  const page = {
    targetId: target.targetId,
    console,
    send,
    /** Evaluate `fn(arg)` in the popup. fn must be self-contained. */
    async eval(fn, arg) {
      const expression = `(${fn.toString()})(${JSON.stringify(arg ?? null)})`;
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails)
        throw new Error(
          `popup eval: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`,
        );
      return r.result.value;
    },
    async text() {
      return page.eval(() => document.body.innerText);
    },
    async waitText(re, timeout = 8000) {
      const t0 = Date.now();
      let last = '';
      while (Date.now() - t0 < timeout) {
        last = await page.text().catch(() => '');
        if (new RegExp(re, 'i').test(last)) return last;
        await sleep(100);
      }
      throw new Error(`popup: timed out waiting for /${re}/. Text was:\n${last.slice(0, 800)}`);
    },
    /** Click the first visible button/link/role=tab|option whose text matches. */
    async click(re, selector = 'button, a, [role="tab"], [role="option"], [role="menuitem"], label') {
      const ok = await page.eval(
        ({ src, selector }) => {
          const re = new RegExp(src, 'i');
          const els = [...document.querySelectorAll(selector)].filter(
            (e) => e.offsetParent !== null || e.getClientRects().length,
          );
          const el = els.find(
            (e) => re.test((e.textContent || '').trim()) || re.test(e.getAttribute('aria-label') || ''),
          );
          if (!el) return false;
          el.scrollIntoView({ block: 'center' });
          el.click();
          return true;
        },
        { src: re, selector },
      );
      if (!ok) throw new Error(`popup: no clickable matching /${re}/`);
      await sleep(150);
    },
    /** Focus the control associated with a visible <label> text and type into it (real CDP text input). */
    async fill(labelRe, value, { nth = 0 } = {}) {
      const ok = await page.eval(
        ({ src, nth }) => {
          const re = new RegExp(src, 'i');
          const labels = [...document.querySelectorAll('label')].filter(
            (l) => re.test((l.textContent || '').trim()) && l.getClientRects().length,
          );
          const l = labels[nth];
          if (!l) return false;
          const el =
            l.control ||
            (l.htmlFor && document.getElementById(l.htmlFor)) ||
            l.querySelector('input,textarea,select');
          if (!el) return false;
          el.focus();
          if ('select' in el) el.select();
          return true;
        },
        { src: labelRe, nth },
      );
      if (!ok) throw new Error(`popup: no field labelled /${labelRe}/`);
      // clear then type
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
      });
      await send('Input.insertText', { text: String(value) });
      await sleep(120);
    },
    async key(key, code = key, vk = 0) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
      await sleep(120);
    },
    /** Choose an <option> (by value or text) of the <select> labelled labelRe. */
    async select(labelRe, optionRe) {
      const ok = await page.eval(
        ({ src, opt }) => {
          const re = new RegExp(src, 'i');
          const ore = new RegExp(opt, 'i');
          const l = [...document.querySelectorAll('label')].find(
            (x) => re.test((x.textContent || '').trim()) && x.getClientRects().length,
          );
          const el = l && (l.control || (l.htmlFor && document.getElementById(l.htmlFor)));
          if (!el || el.tagName !== 'SELECT') return false;
          const o = [...el.options].find((x) => ore.test(x.value) || ore.test(x.textContent));
          if (!o) return false;
          el.value = o.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        },
        { src: labelRe, opt: optionRe },
      );
      if (!ok) throw new Error(`popup: no select /${labelRe}/ with option /${optionRe}/`);
      await sleep(120);
    },
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    async close() {
      await page.eval(() => window.close()).catch(() => undefined);
      await sleep(300);
    },
  };
  return page;
}
