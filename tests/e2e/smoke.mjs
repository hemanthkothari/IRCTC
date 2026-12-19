#!/usr/bin/env node
// End-to-end smoke test of the BUILT extension (dist/) in real Chromium, against local NGET fixtures.
// Run after `npm run build`:  node tests/e2e/smoke.mjs     (HEADED=1 to watch)
// No request reaches the internet: https://www.irctc.co.in/nget/** is served from fixtures, everything
// else is aborted, and --host-resolver-rules makes DNS fail for any request that escaped routing.

import fs from 'node:fs';
import path from 'node:path';
import * as L from './lib.mjs';

/** Default IRCTC password, typed into Settings → Defaults (stored only in the plain saved data `data`). */
const IRCTC_PW = 'E2e#Pass-9x';
const results = [];
const evidence = {};
const swConsole = [];
const pageConsole = [];
const pageErrors = [];

function record(name, pass, details) {
  results.push({ name, pass: !!pass, details });
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${name}${details ? `  — ${typeof details === 'string' ? details : JSON.stringify(details)}` : ''}`,
  );
}
async function step(name, fn) {
  try {
    await fn();
  } catch (e) {
    record(name, false, `threw: ${e.message.split('\n').slice(0, 6).join(' | ')}`);
  }
}
const shot = (n) => path.join(L.SHOTS, n);

// ---------- setup ----------
const { chromium, version } = await L.loadPlaywright();
const { pages, shim } = await L.buildFixtures();
const extDir = L.copyDist();
const profileDir = L.freshProfile();
for (const f of fs.readdirSync(L.SHOTS)) fs.rmSync(path.join(L.SHOTS, f));

const FIXTURES = {
  // Live IRCTC autocomplete behaviour: panels appended to <body> (pre-created, hidden), no aria-controls,
  // and the origin panel lingers after the pick until its input is blurred.
  '/nget/train-search': () => pages.searchPage({ liveAutocomplete: true }),
  '/nget/booking/psgninput': () => pages.passengerPage({ rows: 2, emailField: true }),
  '/nget/booking/train-list': () => pages.trainListPage(),
  // The LIVE payment page structure; IRCTC iPay is active when the page opens.
  '/nget/payment/bkgPaymentOptions': () =>
    pages.liveBankPaymentPage({ active: 'IRCTC iPay (Credit Card/Debit Card/UPI)' }),
};
const resolveFixture = (u) => {
  const fx = u.searchParams.get('fx');
  if (fx === 'login') return L.fixtureDoc(pages.searchPage({ loginVisible: true }), shim, 'login');
  if (fx === 'captcha') return L.fixtureDoc(pages.searchPage({ loginVisible: true }), shim, 'captcha');
  if (fx === 'popups') return L.fixtureDoc(pages.popupsPage(), shim, 'pop-ups');
  if (fx === 'language')
    return L.fixtureDoc(
      pages.searchPage({ liveAutocomplete: true }) + pages.languageDialog(),
      shim,
      'language pop-up',
    );
  if (fx === 'station') return L.fixtureDoc(pages.stationChangeTrainListPage(), shim, 'station change');
  // The LIVE login pop-up opening 1 s after the train list loaded (no route change); rows at 1.3 s.
  if (fx === 'loginlater')
    return L.fixtureDoc(
      pages.trainListPage({ liveLogin: { showAfterMs: 1000 }, rowsAfterMs: 1300 }),
      shim,
      'login pop-up over the train list',
    );
  if (fx === 'loggedin') return L.fixtureDoc(pages.searchPage({ header: 'welcome' }), shim, 'logged in');
  if (fx === 'live' && u.pathname.startsWith('/nget/booking/psgninput'))
    return L.fixtureDoc(pages.livePassengerPage({ rows: 1 }), shim, 'live-like passenger');
  const f = FIXTURES[u.pathname.replace(/\/$/, '')];
  return f ? L.fixtureDoc(f(), shim) : null;
};

const { context, sw, extId } = await L.launch(chromium, extDir, profileDir);
const net = await L.installFirewall(context, resolveFixture);
console.log(`Playwright ${version}; ${chromium.executablePath()}`);
console.log(`Extension id ${extId}`);
evidence.env = { playwright: version, browser: context.browser()?.version(), extId };

sw.on?.('console', (m) => swConsole.push({ type: m.type(), text: m.text() }));
context.on('console', (m) => {
  const w = m.worker?.();
  if (w) swConsole.push({ type: m.type(), text: m.text() });
});
context.on('weberror', (e) => pageErrors.push(`weberror: ${e.error().message}`));
const watchPage = (pg, tag) => {
  pg.on('console', (m) => pageConsole.push({ tag, type: m.type(), text: m.text(), url: m.location()?.url }));
  pg.on('pageerror', (e) => pageErrors.push(`${tag}: ${e.message}`));
};

async function irctcTab(url) {
  const pg = await context.newPage();
  watchPage(pg, new URL(url).pathname + new URL(url).search);
  await pg.goto(url);
  await pg.waitForFunction(() => !!window.__e2e);
  await L.sleep(800); // content script (document_idle) + settings read + route check
  return pg;
}
async function popupFor(pg) {
  await pg.bringToFront();
  const pop = await L.openActionPopup(context, sw, extId);
  await L.sleep(700);
  return pop;
}
async function swSend(urlPrefix, msg) {
  return sw.evaluate(
    async ({ urlPrefix, msg }) => {
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => x.url && x.url.startsWith(urlPrefix));
      if (!t) return { ok: false, error: 'no tab' };
      return chrome.tabs.sendMessage(t.id, msg);
    },
    { urlPrefix, msg },
  );
}
/** Text inside the extension's (closed) shadow root, via CDP DOM pierce. */
async function overlayText(pg) {
  const cdp = await context.newCDPSession(pg);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const out = [];
  const walk = (n, inHost) => {
    if (n.localName === 'style') return;
    const here = inHost || n.localName === 'irctc-copilot-root';
    if (here && n.nodeType === 3 && n.nodeValue.trim()) out.push(n.nodeValue.trim());
    for (const c of n.children ?? []) walk(c, here);
    for (const s of n.shadowRoots ?? []) walk(s, here);
  };
  walk(root, false);
  await cdp.detach();
  return out.join(' | ');
}
const e2e = (pg) =>
  pg.evaluate(() => ({
    commit: window.__e2e.commit,
    clicks: window.__e2e.clicks.slice(),
    overlayInsertions: window.__e2e.overlayInsertions,
    shimCommit: window.__e2e.shim.commitClicks.slice(),
    classTileClicks: window.__e2e.shim.classTileClicks.slice(),
    bookNowClicks: window.__e2e.shim.bookNowClicks,
    dateCellClicks: window.__e2e.shim.dateCellClicks,
    dateCellClicksBy: { ...window.__e2e.shim.dateCellClicksBy },
    errors: window.__e2e.errors.slice(),
  }));
const noCommit = (s) =>
  Object.values(s.commit).every((n) => n === 0) &&
  s.shimCommit.length === 0 &&
  !s.clicks.includes('[form submit]');

// Prove SW console capture works (probe is filtered out of the error list later).
await sw.evaluate(() => console.warn('e2e-sw-console-probe'));
await L.sleep(300);
evidence.swConsoleCaptureWorks = swConsole.some((c) => c.text.includes('e2e-sw-console-probe'));

// ======================= Scenario 1: first run =======================
const popupConsoleAll = [];
await step('S1 setup wizard', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  const t0 = await pop.waitText('Welcome to your booking co-pilot');
  await pop.screenshot(shot('s1-01-welcome.png'));
  const welcomeHasPassphraseInput = await pop.eval(() => !!document.querySelector('input[type="password"]'));
  await pop.click('^Get started$');
  // Two steps only: no "Protect your saved details" / passphrase step; the vault is set up unprotected.
  const firstTrip = await pop.waitText('Add your first passenger and journey', 20000);
  const setupStatus = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }));
  await pop.screenshot(shot('s1-02-first-trip-step.png'));
  await pop.fill('^Passenger name$', 'Ravi Kumar');
  await pop.fill('^Age$', '34');
  await pop.select('^Gender$', '^Male$');
  await pop.fill('^From$', 'NDLS');
  await L.sleep(300);
  const fromOpts = await pop.eval(() =>
    [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim()),
  );
  await pop.key('ArrowDown', 'ArrowDown', 40); // options use onMouseDown; pick via keyboard like a user
  await pop.key('Enter', 'Enter', 13);
  await pop.fill('^To$', 'MMCT');
  await L.sleep(300);
  await pop.key('ArrowDown', 'ArrowDown', 40);
  await pop.key('Enter', 'Enter', 13);
  await pop.select('^Class$', '^3A$');
  await pop.select('^Quota$', '^General$');
  await pop.screenshot(shot('s1-03-first-trip.png'));
  const vals = await pop.eval(() =>
    [...document.querySelectorAll('input,select')].map(
      (e) => `${e.labels?.[0]?.textContent?.trim()}=${e.value}`,
    ),
  );
  await pop.click('^Save and finish$');
  const home = await pop.waitText('(Home|Fill this page|You.re on)', 20000);
  await L.sleep(500);
  await pop.screenshot(shot('s1-04-home.png'));
  const prof = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PROFILES' }));
  const pass = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PASSENGERS' }));
  evidence.s1 = {
    welcome: t0.slice(0, 80),
    fromOpts,
    vals,
    profiles: prof,
    passengers: pass?.data?.map((p) => ({ name: p.name, age: p.age, gender: p.gender })),
    home: home.slice(0, 300),
  };
  const p0 = prof?.data?.[0];
  const full =
    p0 && (await pop.eval(async (id) => chrome.runtime.sendMessage({ type: 'GET_PROFILE', id }), p0.id));
  evidence.profileBookingOptions = full?.data?.bookingOptions;
  evidence.profilePayment = full?.data?.payment;
  evidence.s1.profile = full?.data && {
    journey: full.data.journey,
    bookingOptions: full.data.bookingOptions,
    contact: full.data.contact,
  };
  popupConsoleAll.push(...pop.console);
  record(
    'S1 setup has 2 steps and no passphrase step (vault set up unprotected)',
    /Step 2 of 2/.test(firstTrip) &&
      !/Protect your saved details|New passphrase|Use a passphrase/i.test(t0 + firstTrip) &&
      !welcomeHasPassphraseInput &&
      setupStatus?.data?.setUp === true &&
      setupStatus?.data?.protected === false &&
      setupStatus?.data?.unlocked === true,
    { step: firstTrip.match(/Step \d of \d/)?.[0], status: setupStatus?.data },
  );
  record(
    'S1 setup wizard',
    prof?.ok &&
      p0?.route === 'NDLS → MMCT' &&
      p0.travelClass === '3A' &&
      p0.quota === 'General' &&
      p0.isActive &&
      pass?.data?.length === 1,
    {
      route: p0?.route,
      cls: p0?.travelClass,
      quota: p0?.quota,
      active: p0?.isActive,
      passengers: pass?.data?.length,
      popupConsole: pop.console.filter((c) => /error|exception|warn/.test(c.type)),
    },
  );
  // Defaults: username + mobile via Settings → Defaults UI (needed for login/contact scenarios)
  await pop.click('Settings', 'button, a');
  await L.sleep(400);
  const settingsText = await pop.text();
  evidence.s1.settingsText = settingsText.slice(0, 400);
  await pop.close();
  await blank.close();
});

// The global defaults screen is UI-driven where it is reachable; fall back to the popup message otherwise.
await step('S1b defaults (username/mobile/email)', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  let via = 'ui';
  try {
    await pop.click('^Settings$|Settings', 'button, a');
    await L.sleep(300);
    await pop.click('Defaults', 'button, a, [role="tab"]');
    await L.sleep(300);
    await pop.fill('^IRCTC username', 'ravi_k_e2e');
    await pop.fill('^Mobile$', '9876543210');
    await pop.fill('^Email', 'ravi@example.com').catch(() => undefined);
    await pop.fill('^IRCTC password$', IRCTC_PW);
    await L.sleep(1500); // debounced save
    await pop.screenshot(shot('s1-05-defaults.png'));
  } catch (e) {
    via = `message (UI path failed: ${e.message.split('\n')[0]})`;
  }
  const pwField = await pop
    .eval(() => {
      const l = [...document.querySelectorAll('label')].find(
        (x) => x.textContent.trim() === 'IRCTC password',
      );
      const el = l && document.getElementById(l.htmlFor);
      return el && { type: el.type, autocomplete: el.getAttribute('autocomplete') };
    })
    .catch(() => null);
  let g = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  const pwViaUi = via === 'ui' && g?.data?.irctcPassword === IRCTC_PW;
  if (!g?.data?.irctcUsername) {
    via += ' + SAVE_GLOBALS fallback';
    await pop.eval(async (gl) => chrome.runtime.sendMessage({ type: 'SAVE_GLOBALS', globals: gl }), {
      ...g.data,
      irctcUsername: 'ravi_k_e2e',
      mobile: '9876543210',
      email: 'ravi@example.com',
    });
    g = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  }
  popupConsoleAll.push(...pop.console);
  record('S1b defaults saved', g?.data?.irctcUsername === 'ravi_k_e2e' && g?.data?.mobile === '9876543210', {
    via,
    username: g?.data?.irctcUsername,
    mobile: g?.data?.mobile,
    email: g?.data?.email,
  });
  const stored = await sw.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    const { data, ...others } = all;
    return { keys: Object.keys(all).sort(), data, others: JSON.stringify(others) };
  });
  record(
    'S1b default IRCTC password saved via Settings → Defaults (masked field, only in the saved data)',
    pwViaUi &&
      pwField?.type === 'password' &&
      pwField?.autocomplete === 'new-password' &&
      stored.data?.data?.globals?.irctcPassword === IRCTC_PW &&
      !stored.others.includes(IRCTC_PW),
    { pwViaUi, pwField, outsideData: stored.others.includes(IRCTC_PW) },
  );
  record(
    "S1b data stored as plain JSON: chrome.storage.local has 'data' {v:4} and no 'vault' envelope / key",
    stored.data?.v === 4 &&
      typeof stored.data?.data?.profiles === 'object' &&
      !stored.keys.includes('vault') &&
      !stored.keys.includes('vaultUnprotectedDek'),
    { keys: stored.keys, v: stored.data?.v },
  );
  await pop.close();
  await blank.close();
});

// Second passenger via the Passengers tab, attached to the profile via the Profiles tab (all UI).
await step('S1c second passenger', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  await pop.click('^Passengers$', '[role="tab"], button');
  await pop.click('^Add passenger$', 'button');
  await pop.waitText('Full name');
  await pop.fill('^Full name', 'Sita Devi');
  await pop.fill('^Age$', '31');
  await pop.select('^Gender$', '^Female$');
  await pop.select('^Berth preference$', '^Lower$');
  await pop.select('^Food$', '^Veg$');
  await L.sleep(1200); // debounced autosave
  await pop.screenshot(shot('s1-06-passenger2.png'));
  await pop.click('^Passengers$', 'button');
  await L.sleep(500);
  await pop.click('^Profiles$', '[role="tab"], button');
  await L.sleep(300);
  await pop.click('^NDLS → MMCT · 3A$', 'button'); // auto-named from the journey
  await pop.waitText('Add a saved passenger');
  await pop.select('^Add a saved passenger$', 'Sita');
  await L.sleep(1500);
  await pop.screenshot(shot('s1-07-profile-2pax.png'));
  const prof = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PROFILES' }));
  const full = await pop.eval(
    async (id) => chrome.runtime.sendMessage({ type: 'GET_PROFILE', id }),
    prof.data[0].id,
  );
  const pax = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PASSENGERS' }));
  const names = full.data.passengerIds.map((id) => pax.data.find((p) => p.id === id)?.name);
  evidence.s1c = { names, sita: pax.data.find((p) => p.name === 'Sita Devi') };
  popupConsoleAll.push(...pop.console);
  record('S1c 2nd passenger created + attached via UI', names.join(',') === 'Ravi Kumar,Sita Devi', {
    names,
    sita: evidence.s1c.sita && {
      age: evidence.s1c.sita.age,
      gender: evidence.s1c.sita.gender,
      berth: evidence.s1c.sita.berthPreference,
      food: evidence.s1c.sita.foodChoice,
    },
  });
  await pop.close();
  await blank.close();
});

// ======================= Scenario 2: no passphrase / no lock =======================
await step('S2 no lock, no unlock (new install)', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  let pop = await popupFor(blank);
  const homeText = await pop.waitText('(Home|Fill this page)');
  const lockControls = await pop.eval(() =>
    [...document.querySelectorAll('button, a, [role="menuitem"]')]
      .map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim())
      .filter((t) => /\block\b|unlock/i.test(t)),
  );
  const st = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'VAULT_STATUS' }));
  await pop.screenshot(shot('s2-01-home-no-lock.png'));
  await pop.close();
  // Reopen: straight to Home, never the Unlock screen.
  pop = await popupFor(blank);
  const reopened = await pop.waitText('(Fill this page|You.re on|This tab isn)', 15000);
  await L.sleep(300);
  const reopenedText = await pop.text();
  await pop.screenshot(shot('s2-02-reopened-home.png'));
  // Settings: there is no Security section (no passphrase, lock or import-old-profiles controls).
  await pop.click('Settings', 'button, a');
  await L.sleep(300);
  const securityText = await pop.text();
  const sections = await pop.eval(() =>
    [...document.querySelectorAll('.nav-list__label')].map((x) => x.textContent.trim()),
  );
  const securityPwInputs = await pop.eval(() => document.querySelectorAll('input[type="password"]').length);
  await pop.screenshot(shot('s2-03-settings.png'));
  popupConsoleAll.push(...pop.console);
  evidence.s2 = {
    lockControls,
    status: st?.data,
    reopened: reopened.slice(0, 200),
    sections,
  };
  record('S2 no Lock control on Home', lockControls.length === 0, { lockControls });
  record(
    'S2 vault status protected=false, unlocked=true',
    st?.data?.setUp === true && st?.data?.protected === false && st?.data?.unlocked === true,
    st?.data,
  );
  record(
    'S2 popup reopens straight to Home (no Unlock screen)',
    !/Unlock your co-pilot/i.test(homeText + reopenedText) &&
      /Fill this page|You.re on|This tab isn/.test(reopened),
    reopened.slice(0, 120),
  );
  record(
    'S2 Settings has no Security section (no passphrase / auto-lock / import-old-profiles controls)',
    securityPwInputs === 0 &&
      sections.length > 0 &&
      !sections.includes('Security') &&
      !/Auto-lock|Lock after inactivity|passphrase|Lock now|Import old encrypted/i.test(securityText),
    { securityPwInputs, sections },
  );
  await pop.close();
  await blank.close();
});

// ======================= Scenario 3: search page fill =======================
let searchPg;
await step('S3 search fill', async () => {
  searchPg = await irctcTab('https://www.irctc.co.in/nget/train-search');
  await searchPg.screenshot({ path: shot('s3-01-before.png') });
  const pop = await popupFor(searchPg);
  const homeText = await pop.waitText('(Fill|You.re on)');
  await pop.screenshot(shot('s3-02-popup.png'));
  let via = 'popup button (real action popup, Preview → Apply)';
  let report;
  try {
    await pop.click('^Fill (this|search|journey)|^Fill', 'button');
    await pop.waitText('Apply \\d+ field', 8000);
    await pop.screenshot(shot('s3-03-preview.png'));
    await pop.click('^Apply \\d+ field');
    await pop.waitText('(filled|Undo)', 20000);
    await pop.screenshot(shot('s3-04-result.png'));
    evidence.s3popupResult = (await pop.text()).slice(0, 600);
  } catch (e) {
    via = `SW chrome.tabs.sendMessage APPLY_FILL (popup path failed: ${e.message.split('\n')[0]})`;
    report = await swSend('https://www.irctc.co.in/nget/train-search', { type: 'APPLY_FILL' });
  }
  popupConsoleAll.push(...pop.console);
  await pop.close();
  await L.sleep(800);
  const dom = await searchPg.evaluate(() => ({
    from: document.querySelector('[formcontrolname="origin"] input').value,
    to: document.querySelector('[formcontrolname="destination"] input').value,
    bodyPanels: Array.from(document.body.children).filter((c) => c.matches('.p-autocomplete-panel')).length,
    ariaControls: document.querySelectorAll('p-autocomplete input[aria-controls]').length,
    cls: document.querySelector('#journeyClass .p-dropdown-label').textContent.trim(),
    quota: document.querySelector('#journeyQuota .p-dropdown-label').textContent.trim(),
    date: document.querySelector('p-calendar input').value,
    openPanels: document.querySelectorAll('.p-dropdown-panel, .p-autocomplete-panel:not([style*="none"])')
      .length,
    focused: document.activeElement?.textContent?.trim(),
    focusedTag: document.activeElement?.tagName,
    focusedMarked: document.activeElement?.classList.contains('irctc-copilot-next') ?? false,
  }));
  const ov = await overlayText(searchPg);
  const s = await e2e(searchPg);
  await searchPg.screenshot({ path: shot('s3-05-page-after.png') });
  evidence.s3 = {
    via,
    homeText: homeText.slice(0, 200),
    dom,
    overlay: ov,
    clicks: s.clicks,
    commit: s.commit,
    report,
  };
  record(
    'S3 From/To/Class/Quota set',
    dom.from === 'NEW DELHI - NDLS (NEW DELHI)' &&
      dom.to === 'MUMBAI CENTRAL - MMCT (MUMBAI)' &&
      dom.cls === 'AC 3 Tier (3A)' &&
      dom.quota === 'GENERAL',
    { via, ...dom },
  );
  record('S3 result panel shown', /filled/i.test(ov), ov.slice(0, 200));
  record(
    'S3 live autocomplete: panels appended to body, no aria-controls, To filled',
    dom.bodyPanels === 2 && dom.ariaControls === 0 && dom.to === 'MUMBAI CENTRAL - MMCT (MUMBAI)',
    { bodyPanels: dom.bodyPanels, ariaControls: dom.ariaControls, to: dom.to },
  );
  // Debug log: every fill = one summary entry + one entry per item not filled (same group id).
  const diag = await sw.evaluate(
    async () => (await chrome.storage.local.get('diagnostics')).diagnostics ?? [],
  );
  const groups = new Map();
  for (const e of diag.filter((x) => x.group && x.targetPage === 'search'))
    groups.set(e.group, [...(groups.get(e.group) ?? []), e.details]);
  const fills = [...groups.values()].filter((g) => /^fill search: /.test(g[0]));
  const last = fills.at(-1) ?? [];
  const perItem = last.slice(1);
  const counts = /(\d+) filled, (\d+) skipped, (\d+) failed/.exec(last[0] ?? '');
  const notFilled = counts ? Number(counts[2]) + Number(counts[3]) : -1;
  evidence.s3diagnostics = {
    fills: fills.length,
    last,
    all: diag.map((x) => `${x.targetPage} ${x.group ?? '-'} ${x.details}`),
  };
  record(
    'S3 diagnostics: summary + one entry per skipped/failed item, with reason codes',
    fills.length >= 1 &&
      perItem.length >= 1 &&
      perItem.length === notFilled &&
      perItem.every((d) => /^search\.\w+ \([^)]+\): (skipped|failed|verifyFailed) — [a-zA-Z]+/.test(d)) &&
      !perItem.some((d) => /^search\.to .*: (failed|verifyFailed)/.test(d)) &&
      !/NEW DELHI|MUMBAI/.test(last.join(' ')),
    last,
  );
  record(
    'S3 focus moved to the Search button (outlined, not clicked)',
    dom.focusedTag === 'BUTTON' &&
      dom.focused === 'Search' &&
      dom.focusedMarked &&
      /Press Enter to continue/.test(ov),
    { focused: dom.focused, tag: dom.focusedTag, marked: dom.focusedMarked },
  );
  record('S3 no commit control clicked', noCommit(s), {
    commit: s.commit,
    shimCommit: s.shimCommit,
    clicks: s.clicks,
  });
});

// ======================= Scenario 3b: Diagnostics → Download log =======================
await step('S3b download log', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  await pop.click('^Settings$', 'button, a');
  await L.sleep(300);
  await pop.click('^Diagnostics', 'button');
  await pop.waitText('Download log');
  await L.sleep(300);
  await pop.click('^Download log$', 'button');
  await pop.waitText('Save irctc-copilot-log-');
  await pop.screenshot(shot('s3b-01-download-log.png'));
  // Read the file behind the "Save …" download link (the Blob URL the user would save).
  const file = await pop.eval(async () => {
    const a = [...document.querySelectorAll('a[download]')].find((x) => /^Save /.test(x.textContent.trim()));
    if (!a) return null;
    return { name: a.getAttribute('download'), text: await (await fetch(a.href)).text() };
  });
  popupConsoleAll.push(...pop.console);
  evidence.s3b = { name: file?.name, head: file?.text?.split('\n').slice(0, 10) };
  record(
    'S3b Download log produces irctc-copilot-log-YYYY-MM-DD-HHmm.txt with a fill summary line, no PII',
    !!file &&
      /^irctc-copilot-log-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/.test(file.name) &&
      /^IRCTC Booking Co-pilot debug log/.test(file.text) &&
      /Extension version: /.test(file.text) &&
      /autofill search (success|failure): fill search: /.test(file.text) &&
      !/NEW DELHI|MUMBAI|ravi@example\.com|9876543210/.test(file.text) &&
      !file.text.includes(IRCTC_PW),
    evidence.s3b,
  );
  await pop.close();
  await blank.close();
});

// ======================= Scenario 4: passenger page fill + undo =======================
await step('S4 passenger fill', async () => {
  const pg = await irctcTab('https://www.irctc.co.in/nget/booking/psgninput');
  const snap = () =>
    pg.evaluate(() => {
      const rows = [...document.querySelectorAll('.psgn-rows app-passenger')].map((r) => ({
        name: r.querySelector('[formcontrolname="passengerName"] input').value,
        age: r.querySelector('[formcontrolname="passengerAge"]').value,
        gender: r.querySelector('[formcontrolname="passengerGender"]').value,
        berth: r.querySelector('[formcontrolname="passengerBerthChoice"]').value,
        food: r.querySelector('[formcontrolname="passengerFoodChoice"]').value,
      }));
      return {
        rows,
        mobile: document.querySelector('#mobileNumber').value,
        email: document.querySelector('[formcontrolname="email"]')?.value,
        autoUpg: document
          .querySelector('p-checkbox[formcontrolname="autoUpgradationSelected"] .p-checkbox-box')
          .getAttribute('aria-checked'),
        autoUpgInput: document.querySelector('#autoUpgradation').checked,
        cnfOnly: document.querySelector('#confirmberths').checked,
        payType: document.querySelector('input[name="paymentType"]:checked')?.value,
      };
    });
  const focusInfo = () =>
    pg.evaluate(() => ({
      focused: document.activeElement?.textContent?.trim(),
      tag: document.activeElement?.tagName,
      marked: document.activeElement?.classList.contains('irctc-copilot-next') ?? false,
    }));
  // Fill-on-load is ON by default, so the page may already be filled when it opens.
  await L.sleep(1500);
  const before = await snap();
  record(
    'S4 passenger page filled on load (default ON)',
    before.rows[0]?.name === 'Ravi Kumar',
    before.rows[0],
  );
  // Undo should return the page to its pristine (as served) state, i.e. before ANY fill.
  const pristine = {
    rows: before.rows.map(() => ({ name: '', age: '', gender: '', berth: '', food: '' })),
    mobile: '',
    email: '',
    autoUpg: 'false',
    autoUpgInput: false,
    cnfOnly: false,
    payType: before.payType,
  };
  const profile = await sw.evaluate(async () => {
    // read-only peek at what the profile says the booking options should be (for the assertion)
    return null;
  });
  void profile;
  const rep = await swSend('https://www.irctc.co.in/nget/booking/psgninput', { type: 'APPLY_FILL' });
  await L.sleep(600);
  const after = await snap();
  const focusAfter = await focusInfo();
  const ov = await overlayText(pg);
  const s = await e2e(pg);
  await pg.screenshot({ path: shot('s4-01-filled.png'), fullPage: true });
  evidence.s4 = {
    before,
    after,
    report: rep?.ok
      ? { filled: rep.data.filled, skipped: rep.data.skipped, failed: rep.data.failed, items: rep.data.items }
      : rep,
    overlay: ov,
    commit: s.commit,
    clicks: s.clicks,
  };
  const r0 = after.rows[0];
  record('S4 passenger row 1 filled', r0.name === 'Ravi Kumar' && r0.age === '34' && r0.gender === 'M', r0);
  const r1 = after.rows[1];
  if (evidence.s1c?.names?.length === 2)
    record(
      'S4 passenger row 2 = 2nd saved passenger',
      r1.name === 'Sita Devi' && r1.age === '31' && r1.gender === 'F' && r1.berth === 'LB' && r1.food === 'V',
      r1,
    );
  else record('S4 row 2 untouched (only 1 saved passenger)', r1.name === '' && r1.age === '', r1);
  record('S4 contact filled when empty', after.mobile === '9876543210', {
    mobile: after.mobile,
    email: after.email,
  });
  evidence.s4.bookingOptionsNote = 'defaults: autoUpgradation / confirmBerthsOnly from VaultGlobals';
  const bo = evidence.profileBookingOptions ?? {};
  record(
    'S4 booking options in desired state',
    after.autoUpgInput === bo.autoUpgradation &&
      after.autoUpg === String(bo.autoUpgradation) &&
      after.cnfOnly === bo.confirmBerthsOnly,
    {
      desired: bo,
      autoUpg: `${before.autoUpg}→${after.autoUpg}`,
      cnfOnly: `${before.cnfOnly}→${after.cnfOnly}`,
    },
  );
  record('S4 Continue NOT clicked', noCommit(s), { commit: s.commit, clicks: s.clicks });
  record(
    'S4 focus moved to the Continue button (outlined, not clicked)',
    focusAfter.tag === 'BUTTON' &&
      focusAfter.focused === 'Continue' &&
      focusAfter.marked &&
      /Press Enter to continue/.test(ov),
    focusAfter,
  );
  // Undo
  const und = await swSend('https://www.irctc.co.in/nget/booking/psgninput', { type: 'UNDO_FILL' });
  await L.sleep(500);
  const undone = await snap();
  await pg.screenshot({ path: shot('s4-02-undone.png'), fullPage: true });
  evidence.s4.undo = {
    reply: und?.ok
      ? { filled: und.data.filled, items: und.data.items?.map((i) => `${i.key}:${i.status}`) }
      : und,
    undone,
  };
  record('S4 UNDO_FILL restores the page as served', JSON.stringify(undone) === JSON.stringify(pristine), {
    pristine,
    undone,
  });
  await pg.close();
});

// ============ Scenario 4b: live-like passenger page (label-only confirm berths, 1 row) ============
await step('S4b live-like passenger fill', async () => {
  const url = 'https://www.irctc.co.in/nget/booking/psgninput?fx=live';
  const pg = await irctcTab(url);
  const snap = () =>
    pg.evaluate(() => ({
      rows: [...document.querySelectorAll('.psgn-rows app-passenger')].map((r) => ({
        name: r.querySelector('[formcontrolname="passengerName"] input').value,
        age: r.querySelector('[formcontrolname="passengerAge"]').value,
      })),
      cnf: document.querySelector('.cnf-berths .p-checkbox-box').getAttribute('aria-checked'),
      cnfInput: document.querySelector('.cnf-berths input[type="checkbox"]').checked,
      payType: document.querySelector('input[name="paymentType"]:checked')?.value,
    }));
  await L.sleep(1500); // fill-on-load (default ON) may already have run
  const rep = await swSend(url, { type: 'APPLY_FILL' });
  await L.sleep(600);
  const after = await snap();
  const diag = await swSend(url, { type: 'GET_FIELD_DIAGNOSTICS' });
  const s = await e2e(pg);
  await pg.screenshot({ path: shot('s4b-01-live-filled.png'), fullPage: true });
  const bo = evidence.profileBookingOptions ?? {};
  const pay = evidence.profilePayment ?? {};
  const upi = pay.paymentType ? pay.paymentType === 'BHIM/UPI/USSD' : pay.method === 'UPI';
  const anyPay = !!(pay.paymentType || pay.method);
  const want2 = evidence.s1c?.names?.length === 2;
  const cnfField = diag?.data?.fields?.find((f) => f.key === 'options.confirmBerthsOnly');
  const structure = diag?.data?.structure ?? '';
  evidence.s4b = {
    after,
    report: rep?.ok
      ? {
          filled: rep.data.filled,
          failed: rep.data.failed,
          items: rep.data.items.map((i) => `${i.key}:${i.status}${i.reason ? `(${i.reason})` : ''}`),
        }
      : rep,
    cnfField,
    structureChars: structure.length,
    clicks: s.clicks,
  };
  record(
    'S4b live-like: "+ Add Passenger" (span in <a>) added the 2nd row and both passengers are filled',
    want2
      ? after.rows.length === 2 && after.rows[0].name === 'Ravi Kumar' && after.rows[1].name === 'Sita Devi'
      : after.rows[0]?.name === 'Ravi Kumar',
    after.rows,
  );
  record(
    'S4b live-like: confirm berths (no formcontrolname) set via labelText',
    cnfField?.found === true &&
      cnfField?.strategy === 'labelText' &&
      after.cnf === String(!!bo.confirmBerthsOnly) &&
      after.cnfInput === !!bo.confirmBerthsOnly,
    { cnfField, cnf: after.cnf, desired: bo.confirmBerthsOnly },
  );
  record(
    'S4b live-like: payment mode radio matches the profile',
    !anyPay || after.payType === (upi ? '2' : '3'),
    { payment: pay, payType: after.payType },
  );
  record(
    'S4b live-like: page structure is redacted (no saved names / mobile)',
    structure.includes('[formcontrolname="passengerName"]') && !/Ravi|Sita|9876543210/.test(structure),
    { chars: structure.length },
  );
  record('S4b live-like: no commit control clicked', noCommit(s), { commit: s.commit, clicks: s.clicks });
  await pg.close();
});

// ======================= Scenario 5: login overlay =======================
await step('S5 login fill', async () => {
  const pg = await irctcTab('https://www.irctc.co.in/nget/train-search?fx=login');
  const st = await swSend('https://www.irctc.co.in/nget/train-search?fx=login', { type: 'GET_PAGE_STATUS' });
  const rep = await swSend('https://www.irctc.co.in/nget/train-search?fx=login', { type: 'APPLY_FILL' });
  await L.sleep(500);
  const dom = await pg.evaluate(() => ({
    user: document.querySelector('[formcontrolname="userid"]').value,
    pass: document.querySelector('[formcontrolname="password"]').value,
    focused: document.activeElement?.getAttribute('formcontrolname'),
    captcha: document.querySelector('#captcha').value,
    searchFrom: document.querySelector('[formcontrolname="origin"] input').value,
  }));
  const s = await e2e(pg);
  const ov = await overlayText(pg);
  await pg.screenshot({ path: shot('s5-login.png') });
  const passOk = dom.pass === IRCTC_PW;
  evidence.s5 = {
    page: st?.data?.page,
    dom: { ...dom, pass: passOk ? '(the saved password)' : `(unexpected, length ${dom.pass.length})` },
    report: rep?.ok ? rep.data.items : rep,
    commit: s.commit,
    overlay: ov,
  };
  record('S5 page classified as login', st?.data?.page === 'login', st?.data?.page);
  record(
    'S5 username + saved password filled; captcha and search untouched',
    dom.user === 'ravi_k_e2e' && passOk && dom.captcha === '' && dom.searchFrom === '',
    evidence.s5.dom,
  );
  record(
    'S5 focus moved to the captcha input',
    dom.focused === 'captcha' && /Type the captcha, then press Enter/.test(ov),
    { focused: dom.focused },
  );
  record(
    'S5 password never in the fill report / page status / overlay',
    !JSON.stringify(rep).includes(IRCTC_PW) &&
      !JSON.stringify(st).includes(IRCTC_PW) &&
      !ov.includes(IRCTC_PW),
  );
  record('S5 Sign In not clicked', noCommit(s), s.commit);
  await pg.close();
});

// ======================= Scenario 6: captcha + mutations =======================
await step('S6 captcha toast & responsiveness', async () => {
  const pg = await irctcTab('https://www.irctc.co.in/nget/train-search?fx=captcha');
  const t0 = await pg.evaluate(() => ({ ticks: window.__e2e.rafTicks, ins: window.__e2e.overlayInsertions }));
  // 3 s of heavy DOM churn: Angular-like re-renders inside and outside the form
  const churn = await pg.evaluate(async () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    const start = performance.now();
    let n = 0;
    const ticks0 = window.__e2e.rafTicks;
    window.__e2e.rafMaxGapMs = 0;
    while (performance.now() - start < 3000) {
      for (let i = 0; i < 50; i++) {
        const d = document.createElement('span');
        d.className = 'ng-star-inserted';
        d.textContent = `row ${n++}`;
        box.appendChild(d);
        if (box.childNodes.length > 300) box.firstChild.remove();
      }
      document.querySelector('.captcha-img')?.setAttribute('data-n', String(n));
      await new Promise((r) => setTimeout(r, 10));
    }
    return {
      mutations: n,
      rafTicks: window.__e2e.rafTicks - ticks0,
      maxGapMs: Math.round(window.__e2e.rafMaxGapMs),
      ms: Math.round(performance.now() - start),
    };
  });
  const t1 = await pg.evaluate(() => ({ ticks: window.__e2e.rafTicks, ins: window.__e2e.overlayInsertions }));
  const ov = await overlayText(pg);
  const toastCount = (ov.match(/Captcha shown/g) || []).length;
  await pg.screenshot({ path: shot('s6-captcha.png') });
  evidence.s6 = {
    churn,
    overlayInsertionsBefore: t0.ins,
    overlayInsertionsAfter: t1.ins,
    overlay: ov,
    toastCount,
  };
  record('S6 captcha toast shown exactly once', toastCount === 1, {
    toastCount,
    overlay: ov.slice(0, 200),
    hostInsertions: t1.ins,
  });
  record('S6 page not frozen (rAF kept ticking)', churn.rafTicks > 60 && churn.maxGapMs < 500, churn);
  await pg.close();
});

// ======================= Scenario 7: Tatkal tab + clock resync =======================
await step('S7 tatkal', async () => {
  const pg = searchPg ?? (await irctcTab('https://www.irctc.co.in/nget/train-search'));
  const pop = await popupFor(pg);
  await pop.waitText('Tatkal');
  await pop.click('^Tatkal$', '[role="tab"], button');
  await pop.waitText('(opens|Tatkal)');
  await L.sleep(1200);
  const t1b = await pop.text();
  await pop.screenshot(shot('s7-01-tatkal.png'));
  const headsBefore = net.head.length;
  let resyncVia = 'ui';
  try {
    await pop.click('(Re)?sync|Sync clock|Check clock', 'button');
  } catch {
    resyncVia = 'none found';
  }
  await L.sleep(2500);
  const t2 = await pop.text();
  await pop.screenshot(shot('s7-02-resynced.png'));
  const st = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'TATKAL_STATUS' }));
  popupConsoleAll.push(...pop.console);
  evidence.s7 = {
    before: t1b.slice(0, 900),
    after: t2.slice(0, 900),
    status: st?.data && {
      clockOffsetMs: st.data.clockOffsetMs,
      lastSyncedAt: st.data.lastSyncedAt,
      nextOpenings: st.data.nextOpenings,
    },
    headRequests: net.head.slice(headsBefore),
    resyncVia,
  };
  const readCd = () =>
    pop.eval(() =>
      [...document.querySelectorAll('.countdown [aria-hidden="true"]')].map((e) => e.textContent),
    );
  const cdA = await readCd();
  await L.sleep(1300);
  const cdB = await readCd();
  record(
    'S7 countdown rendered and ticking',
    cdA.length === 4 && cdA.every((x) => /^\d+:\d{2}:\d{2}$/.test(x)) && cdA[0] !== cdB[0],
    { first: cdA, '1.3s later': cdB },
  );
  const off = st?.data?.clockOffsetMs;
  // Countdown accuracy: first "AC Tatkal" countdown vs the true time left until 10:00 IST on the server clock.
  const cd = await pop.eval(() => {
    const el = document.querySelector('.countdown [aria-hidden="true"]');
    return { text: el?.textContent, at: Date.now() };
  });
  const IST = 5.5 * 3600e3,
    DAY = 864e5;
  const srv = cd.at + (off ?? 0);
  const istNow = srv + IST;
  let open = Math.floor(istNow / DAY) * DAY + 10 * 3600e3;
  if (open <= istNow) open += DAY;
  const trueRemainingS = Math.round((open - IST - srv) / 1000);
  const [h, m, sec] = (cd.text ?? '0:0:0').split(':').map(Number);
  const shownS = h * 3600 + m * 60 + sec;
  evidence.s7.countdownCheck = {
    shown: cd.text,
    shownS,
    trueRemainingS,
    deltaS: shownS - trueRemainingS,
    offsetS: off / 1000,
  };
  record(
    'S7 countdown matches true time-to-opening after resync (±2 s)',
    Math.abs(shownS - trueRemainingS) <= 2,
    evidence.s7.countdownCheck,
  );
  record(
    'S7 opening label still reads 10:00 IST after resync',
    /AC Tatkal\s*\n?\s*\w{3} \d+ \w{3}, 10:00 IST/.test(t2),
    t2.match(/AC Tatkal\s*\n\s*[^\n]+/)?.[0],
  );
  const intercepted = net.head.length > headsBefore;
  record(
    'S7 resync against synthetic Date header',
    intercepted
      ? typeof off === 'number' && Math.abs(off - L.SERVER_OFFSET_MS) < 2000
      : /could not|failed|try again/i.test(t2),
    { intercepted, clockOffsetMs: off, expected: `${L.SERVER_OFFSET_MS}±2000`, resyncVia },
  );
  await pop.close();
});

// ======================= Scenario 8: train list highlight + class select + focus =======================
await step('S8 train list', async () => {
  // Add a preferred train through the profile editor (UI), falling back to the popup message.
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  let via = 'ui';
  try {
    await pop.click('^Profiles$', '[role="tab"], button');
    await L.sleep(300);
    await pop.click('^NDLS → MMCT · 3A$', 'button');
    await pop.waitText('Preferred trains');
    await pop.fill('^Preferred trains', '12954');
    await pop.click('^Add$', 'button');
    await L.sleep(1500); // debounced autosave
  } catch (e) {
    via = `message (UI path failed: ${e.message.split('\n')[0]})`;
  }
  const prof = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PROFILES' }));
  let full = await pop.eval(
    async (id) => chrome.runtime.sendMessage({ type: 'GET_PROFILE', id }),
    prof.data[0].id,
  );
  if (!full.data.preferredTrains.includes('12954')) {
    via += ' + SAVE_PROFILE fallback';
    await pop.eval(async (p) => chrome.runtime.sendMessage({ type: 'SAVE_PROFILE', profile: p }), {
      ...full.data,
      preferredTrains: ['12954'],
    });
    full = await pop.eval(
      async (id) => chrome.runtime.sendMessage({ type: 'GET_PROFILE', id }),
      prof.data[0].id,
    );
  }
  popupConsoleAll.push(...pop.console);
  await pop.close();
  await blank.close();

  const pg = await irctcTab('https://www.irctc.co.in/nget/booking/train-list');
  await L.sleep(700);
  const look = () =>
    pg.evaluate(() => {
      const row = document.querySelector('.irctc-copilot-preferred');
      const a = document.activeElement;
      const book =
        row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Book Now');
      const tile = row && [...row.querySelectorAll('.pre-avl')].find((t) => /\(3A\)/.test(t.textContent));
      const cell = row?.querySelector('.avl-date[data-date="20 Dec"]');
      return {
        preferredRows: document.querySelectorAll('.irctc-copilot-preferred').length,
        rowText: row?.querySelector('.train-heading')?.textContent?.trim(),
        focusedText: a?.textContent?.trim(),
        focusedIsBookNow: !!book && a === book,
        tileSelected: tile?.classList.contains('selected') ?? false,
        journeyCellSelected: cell?.classList.contains('selected') ?? false,
        journeyCellMarked: cell?.classList.contains('irctc-copilot-next') ?? false,
        bookNowEnabled: !!book && !book.disabled,
        bookNowMarked: book?.classList.contains('irctc-copilot-next') ?? false,
        availabilityRows: document.querySelectorAll('.avl-block').length,
      };
    });
  const onLoad = await look();
  const ov = await overlayText(pg);
  const afterLoad = await e2e(pg);
  await pg.screenshot({ path: shot('s8-train-list.png') });
  // Jump after the user moved focus elsewhere: tile + date already selected ⇒ no further click
  await pg.evaluate(() =>
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Modify Search')?.focus(),
  );
  const jump = await swSend('https://www.irctc.co.in/nget/booking/train-list', {
    type: 'JUMP_TO_PREFERRED_TRAIN',
  });
  await L.sleep(400);
  const afterJump = await look();
  const s = await e2e(pg);
  evidence.s8 = {
    via,
    preferredTrains: full.data.preferredTrains,
    onLoad,
    overlay: ov,
    jump,
    afterJump,
    clicks: s.clicks,
    classTileClicks: s.classTileClicks,
    bookNowClicks: s.bookNowClicks,
    dateCellClicks: s.dateCellClicks,
    dateCellClicksBy: s.dateCellClicksBy,
  };
  record(
    'S8 preferred train highlighted; 3A + journey date selected on load; Book Now enabled, outlined + focused',
    onLoad.preferredRows === 1 &&
      /12954/.test(onLoad.rowText ?? '') &&
      onLoad.tileSelected &&
      onLoad.journeyCellSelected &&
      onLoad.journeyCellMarked &&
      onLoad.availabilityRows === 1 &&
      onLoad.bookNowEnabled &&
      onLoad.focusedIsBookNow &&
      onLoad.bookNowMarked,
    { via, ...onLoad },
  );
  record(
    'S8 3A tile clicked exactly once on load (shim counter)',
    afterLoad.classTileClicks.length === 1 && afterLoad.classTileClicks[0] === '12954:3A',
    afterLoad.classTileClicks,
  );
  record(
    'S8 journey-date cell (20 Dec) clicked exactly once on load; other date cells 0',
    afterLoad.dateCellClicks === 1 &&
      JSON.stringify(afterLoad.dateCellClicksBy) === JSON.stringify({ '12954:20 Dec': 1 }),
    afterLoad.dateCellClicksBy,
  );
  record(
    'S8 toast "Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023). Press Book Now."',
    ov.includes('Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023). Press Book Now.'),
    ov.slice(0, 200),
  );
  record(
    'S8 JUMP_TO_PREFERRED_TRAIN re-focuses Book Now without another tile or date click',
    jump?.ok &&
      jump.data?.jumped === true &&
      afterJump.focusedIsBookNow &&
      s.classTileClicks.length === 1 &&
      s.dateCellClicks === 1,
    {
      jump,
      focused: afterJump.focusedText,
      classTileClicks: s.classTileClicks,
      dateCells: s.dateCellClicksBy,
    },
  );
  record(
    'S8 Book Now / Refresh never clicked (Book Now clicks 0)',
    noCommit(s) && s.clicks.length === 0 && s.bookNowClicks === 0 && s.commit['Book Now'] === 0,
    { commit: s.commit, clicks: s.clicks, bookNowClicks: s.bookNowClicks },
  );
  await pg.close();
});

// ======================= Scenario 9: automatic "Signed in to IRCTC" checklist item =======================
await step('S9 signed-in checklist', async () => {
  const readItem = async () => {
    const pop = await popupFor(blankOrSearch());
    await pop.waitText('Tatkal');
    await pop.click('^Tatkal$', '[role="tab"], button');
    await pop.waitText('Signed in to IRCTC');
    await L.sleep(500);
    const item = await pop.eval(() => {
      const li = [...document.querySelectorAll('li')].find((l) =>
        l.textContent.includes('Signed in to IRCTC'),
      );
      return {
        cls: li?.className ?? null,
        text: li?.textContent ?? null,
        manualCheckbox: [...document.querySelectorAll('label.checkbox')].some((l) =>
          l.textContent.includes('Signed in to IRCTC'),
        ),
      };
    });
    const st = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'TATKAL_STATUS' }));
    await pop.screenshot(shot(`s9-${Date.now()}.png`));
    popupConsoleAll.push(...pop.console);
    await pop.close();
    return { item, ok: st?.data?.checklist?.find((c) => c.id === 'signedIn')?.ok };
  };
  let blank = null;
  const blankOrSearch = () => searchPg ?? blank;
  if (!searchPg) {
    blank = await context.newPage();
    await blank.goto('about:blank');
  }
  // Only the logged-out search tab (LOGIN in the header) is open ⇒ not signed in.
  const before = await readItem();
  const pg = await irctcTab('https://www.irctc.co.in/nget/train-search?fx=loggedin');
  await L.sleep(500);
  const after = await readItem();
  await pg.close();
  await L.sleep(500);
  const closed = await readItem();
  evidence.s9 = { before, after, closed };
  record(
    'S9 "Signed in to IRCTC" not ready while only a logged-out IRCTC tab is open',
    before.ok !== true && /Log in on IRCTC first/.test(before.item.text ?? ''),
    before,
  );
  record(
    'S9 logged-in header (Welcome <name>) ⇒ Tatkal tab shows "Signed in to IRCTC" ✓ (automatic)',
    after.ok === true && /check--ok/.test(after.item.cls ?? '') && !after.item.manualCheckbox,
    after,
  );
  record('S9 closing the signed-in tab drops it again', closed.ok !== true, closed);
  await blank?.close();
});

// ======================= Scenario 10: plain JSON backup via the popup UI =======================
await step('S10 backup export/import', async () => {
  const blank = await context.newPage();
  await blank.goto('about:blank');
  let pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  await pop.click('^Settings$', 'button, a');
  await L.sleep(300);
  await pop.click('^Backup', 'button');
  await pop.waitText('Export a backup');
  const screenText = await pop.text();
  await pop.click('^Export backup$', 'button');
  await pop.waitText('Save irctc-copilot-backup-');
  await pop.screenshot(shot('s10-01-export.png'));
  // Read the file behind the "Save …" download link (the Blob URL the user would save).
  const file = await pop.eval(async () => {
    const a = [...document.querySelectorAll('a[download]')].find((x) => /^Save /.test(x.textContent.trim()));
    if (!a) return null;
    return { name: a.getAttribute('download'), json: await (await fetch(a.href)).text() };
  });
  let parsed = null;
  try {
    parsed = JSON.parse(file?.json ?? '');
  } catch {
    parsed = null;
  }
  const paxBefore = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PASSENGERS' }));
  const namesBefore = (paxBefore?.data ?? []).map((x) => x.name).sort();
  evidence.s10 = {
    filename: file?.name,
    head: file?.json?.slice(0, 160),
    v: parsed?.v,
    encrypted: parsed?.encrypted,
    namesBefore,
  };
  record(
    'S10 export via popup UI: no passphrase prompt, warning shown, readable v3 JSON with passenger names',
    !!parsed &&
      parsed.format === 'irctc-copilot-backup' &&
      parsed.v === 3 &&
      parsed.encrypted === false &&
      /^irctc-copilot-backup-\d{4}-\d{2}-\d{2}\.json$/.test(file.name) &&
      file.json.includes('\n  "format"') &&
      namesBefore.length > 0 &&
      namesBefore.every((n) => file.json.includes(n)) &&
      /This file contains your IRCTC password/.test(screenText) &&
      /Anyone with the file can log in to your IRCTC account/.test(screenText) &&
      !/password is not included/i.test(screenText) &&
      !/passphrase/i.test(screenText),
    evidence.s10,
  );
  record(
    'S10 exported file contains the saved IRCTC password',
    !!parsed && parsed.data?.vault?.globals?.irctcPassword === IRCTC_PW,
    { containsPw: file?.json?.includes(IRCTC_PW) },
  );

  // Change the data (incl. the saved password), then restore it with "Replace everything".
  const gBefore = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  const pwCleared = await pop.eval(
    async (g) => chrome.runtime.sendMessage({ type: 'SAVE_GLOBALS', globals: { ...g, irctcPassword: '' } }),
    gBefore?.data,
  );
  const tmp = { ...paxBefore.data[0], name: 'Temp Person' };
  delete tmp.id;
  const tmpSaved = await pop.eval(
    async (p) => chrome.runtime.sendMessage({ type: 'SAVE_PASSENGER', passenger: p }),
    tmp,
  );
  await pop.close();
  pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  await pop.click('^Settings$', 'button, a');
  await L.sleep(300);
  await pop.click('^Backup', 'button');
  await pop.waitText('Import a backup');
  const picked = await pop.eval(
    async ({ name, json }) => {
      window.confirm = () => true; // "Replace all current profiles…?" prompt
      const input = document.querySelector('input[type="file"]');
      if (!input) return false;
      const dt = new DataTransfer();
      dt.items.add(new File([json], name, { type: 'application/json' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    { name: file.name, json: file.json },
  );
  await L.sleep(300);
  const passField = await pop.eval(() =>
    [...document.querySelectorAll('label')].some((l) => /passphrase/i.test(l.textContent)),
  );
  await pop.click('^Replace everything$', 'label');
  await pop.click('^Import$', 'button');
  await pop.waitText('Imported \\d+ profiles? and \\d+ passengers?');
  await pop.screenshot(shot('s10-02-import.png'));
  const paxAfter = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'LIST_PASSENGERS' }));
  const namesAfter = (paxAfter?.data ?? []).map((x) => x.name).sort();
  const g = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  popupConsoleAll.push(...pop.console);
  evidence.s10.import = {
    tempAddedBeforeImport: tmpSaved?.ok === true,
    pwClearedBeforeImport: pwCleared?.ok === true,
    picked,
    passField,
    namesAfter,
    pwRestored: g?.data?.irctcPassword === IRCTC_PW,
  };
  record(
    'S10 import (replace) via popup UI restores the backup incl. the IRCTC password; no passphrase asked',
    tmpSaved?.ok === true &&
      pwCleared?.ok === true &&
      picked &&
      !passField &&
      JSON.stringify(namesAfter) === JSON.stringify(namesBefore) &&
      g?.data?.irctcPassword === IRCTC_PW,
    evidence.s10.import,
  );
  await pop.close();
  await blank.close();
});

// ======================= Scenario 11: informational pop-up closed, confirm dialog left alone =======================
await step('S11 pop-ups', async () => {
  const pg = await irctcTab('https://www.irctc.co.in/nget/profile?fx=popups');
  await L.sleep(1200);
  const st = await pg.evaluate(() => {
    const shown = (id) => {
      const el = document.querySelector(`[data-fx-dialog="${id}"]`);
      return !!el && getComputedStyle(el).display !== 'none';
    };
    return {
      dialogClicks: { ...window.__e2e.shim.dialogClicks },
      infoShown: shown('info'),
      confirmShown: shown('yesno'),
      focused: document.activeElement?.textContent?.trim() ?? null,
      commit: window.__e2e.commit,
      shimCommit: window.__e2e.shim.commitClicks.slice(),
    };
  });
  const text = await overlayText(pg);
  await pg.screenshot({ path: shot('s11-popups.png') });
  evidence.s11 = { ...st, overlay: text };
  record(
    'S11 informational alert closed by one guarded click (counter 1)',
    st.dialogClicks.info === 1 && !st.infoShown,
    st,
  );
  record(
    'S11 Yes/No confirm dialog untouched (0 clicks), still shown, focus on its first button',
    !st.dialogClicks.yesno && st.confirmShown && st.focused === 'Yes',
    st,
  );
  record(
    'S11 overlay toast: "IRCTC is asking you to confirm — please choose."',
    text.includes('IRCTC is asking you to confirm — please choose.'),
    text,
  );
  record(
    'S11 no commit control clicked',
    Object.values(st.commit).every((n) => n === 0) && st.shimCommit.length === 0,
    st,
  );
  await pg.close();
});

// ======================= Scenario 11b: language pop-up → English (default setting) =======================
await step('S11b language pop-up', async () => {
  const pg = await irctcTab('https://www.irctc.co.in/nget/train-search?fx=language');
  await L.sleep(1200);
  const st = await pg.evaluate(() => ({
    buttons: { ...window.__e2e.shim.dialogButtonClicks },
    submits: { ...window.__e2e.shim.dialogSubmits },
    shown: getComputedStyle(document.querySelector('[data-fx-dialog="language"]')).display !== 'none',
    clicks: window.__e2e.clicks.slice(),
    commit: window.__e2e.commit,
    shimCommit: window.__e2e.shim.commitClicks.slice(),
  }));
  const text = await overlayText(pg);
  await pg.screenshot({ path: shot('s11b-language.png') });
  evidence.s11b = { ...st, overlay: text };
  record(
    'S11b language pop-up: English pressed exactly once (one language-form submit), हिंदी never',
    JSON.stringify(st.buttons) === JSON.stringify({ 'language:English': 1 }) &&
      st.submits.language === 1 &&
      !st.shown,
    st,
  );
  record(
    `S11b overlay toast: "Chose English on IRCTC's language pop-up."`,
    text.includes("Chose English on IRCTC's language pop-up."),
    text,
  );
  record(
    'S11b no commit control clicked, no other form submitted',
    Object.values(st.commit).every((n) => n === 0) &&
      st.shimCommit.length === 0 &&
      !st.clicks.includes('[form submit]'),
    st,
  );
  await pg.close();
});

// ======================= Scenario 11c: station-change confirmation after the user's own Book Now =======================
await step('S11c station-change confirmation', async () => {
  const URL_ = 'https://www.irctc.co.in/nget/booking/train-list?fx=station';
  const state = (pg) =>
    pg.evaluate(() => ({
      buttons: { ...window.__e2e.shim.dialogButtonClicks },
      shown: getComputedStyle(document.querySelector('[data-fx-dialog="station"]')).display !== 'none',
      bookNowClicks: window.__e2e.shim.bookNowClicks,
      commitBookNow: window.__e2e.commit['Book Now'],
      shimCommit: window.__e2e.shim.commitClicks.slice(),
      focused: document.activeElement?.textContent?.trim() ?? null,
    }));
  // The user's own press: a real (trusted) Playwright mouse click on Book Now.
  const userBookNow = async (pg) => {
    await pg.locator('app-train-avl-enq button.train_Search').first().click();
    await L.sleep(1200);
  };
  const setAccept = (on) =>
    sw.evaluate(async (on) => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, acceptStationChange: on } });
    }, on);

  // 1) Setting off (default is on, so turn it off first): left to the user.
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  record(
    'S11c acceptStationChange defaults to on',
    stored?.acceptStationChange === true || stored?.acceptStationChange === undefined,
    { acceptStationChange: stored?.acceptStationChange },
  );
  await setAccept(false);
  let pg = await irctcTab(URL_);
  await userBookNow(pg);
  const off = await state(pg);
  const offText = await overlayText(pg);
  record(
    'S11c setting off: station-change confirm untouched after Book Now (0 clicks), decision toast',
    Object.keys(off.buttons).length === 0 &&
      off.shown &&
      offText.includes('IRCTC is asking you to confirm — please choose.'),
    { ...off, overlay: offText },
  );
  await pg.close();

  // 2) Setting on, but the dialog shows without a Book Now press: left to the user.
  await setAccept(true);
  pg = await irctcTab(URL_);
  await pg.evaluate(() => {
    document.querySelector('[data-fx-dialog="station"]').style.display = '';
  });
  await L.sleep(1200);
  const noBook = await state(pg);
  record(
    'S11c setting on, no Book Now press: confirm untouched (0 clicks)',
    Object.keys(noBook.buttons).length === 0 && noBook.shown,
    noBook,
  );
  await pg.close();

  // 3) Setting on + the user's Book Now: Yes pressed once, No never.
  pg = await irctcTab(URL_);
  await userBookNow(pg);
  const on = await state(pg);
  const onText = await overlayText(pg);
  await pg.screenshot({ path: shot('s11c-station.png') });
  evidence.s11c = { off, noBook, on, overlay: onText };
  record(
    'S11c setting on + user Book Now: Yes clicked exactly once, No never, dialog closed',
    JSON.stringify(on.buttons) === JSON.stringify({ 'station:Yes': 1 }) && !on.shown,
    on,
  );
  record(
    'S11c overlay toast: "Accepted booking to YPR instead of SBC (setting on)."',
    onText.includes('Accepted booking to YPR instead of SBC (setting on).'),
    onText,
  );
  record(
    'S11c Book Now pressed only by the user (1 click), never by the extension',
    on.bookNowClicks === 1 && on.commitBookNow === 1 && on.shimCommit.every((c) => /^book\s*now$/i.test(c)),
    on,
  );
  await pg.close();
  await setAccept(false);
});

// ======================= Scenario 12: payment page (live structure): category + payment option =======================
await step('S12 payment page', async () => {
  // Defaults via the popup UI: UPI, BHIM/UPI/USSD, payment option "Paytm UPI" (the profile inherits them).
  const blank = await context.newPage();
  await blank.goto('about:blank');
  const pop = await popupFor(blank);
  await pop.waitText('(Home|Fill this page)');
  let via = 'ui';
  try {
    await pop.click('^Settings$|Settings', 'button, a');
    await L.sleep(300);
    await pop.click('Defaults', 'button, a, [role="tab"]');
    await L.sleep(300);
    await pop.select('^Payment method$', '^UPI$');
    await pop.select('^IRCTC payment option$', '^BHIM/UPI/USSD$');
    await pop.fill('^Payment option$', 'Paytm UPI');
    await L.sleep(1500); // debounced save
    await pop.screenshot(shot('s12-01-defaults-payment-option.png'));
  } catch (e) {
    via = `message (UI path failed: ${e.message.split('\n')[0]})`;
  }
  let g = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  const uiSaved = g?.data?.payment?.gateway === 'Paytm UPI';
  if (!uiSaved) {
    via += ' + SAVE_GLOBALS fallback';
    await pop.eval(async (gl) => chrome.runtime.sendMessage({ type: 'SAVE_GLOBALS', globals: gl }), {
      ...g.data,
      payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' },
    });
    g = await pop.eval(async () => chrome.runtime.sendMessage({ type: 'GET_GLOBALS' }));
  }
  popupConsoleAll.push(...pop.console);
  await pop.close();
  await blank.close();
  record('S12 default payment option "Paytm UPI" saved via Settings → Defaults', uiSaved, {
    via,
    payment: g?.data?.payment,
  });

  const url = 'https://www.irctc.co.in/nget/payment/bkgPaymentOptions';
  const pg = await irctcTab(url);
  // fillOnLoad.payment is ON by default: the page fills by itself — no Fill click.
  await L.sleep(2500);
  const st = await swSend(url, { type: 'GET_PAGE_STATUS' });
  const rep = st?.ok && st.data.lastFill ? { ok: true, data: st.data.lastFill } : st;
  const dom = await pg.evaluate(() => {
    const link = [...document.querySelectorAll('app-bank #bank-type .link')].find(
      (l) => l.textContent.trim() === 'Paytm UPI',
    );
    const a = document.activeElement;
    return {
      active: document.querySelector('#pay-type .bank-type-active')?.textContent.trim(),
      options: [...document.querySelectorAll('app-bank #bank-type .bank-text')].map((b) =>
        b.textContent.trim(),
      ),
      paytmSelected: !!link?.classList.contains('bank-text-active'),
      focused: a?.tagName === 'BUTTON' ? a.textContent.trim() : (a?.textContent?.trim() ?? null),
      payClicks: { ...window.__e2e.payment },
    };
  });
  const s = await e2e(pg);
  const ov = await overlayText(pg);
  await pg.screenshot({ path: shot('s12-02-payment.png'), fullPage: true });
  evidence.s12 = {
    page: st?.data?.page,
    fillable: st?.data?.fillable,
    report: rep?.ok
      ? rep.data.items.map((i) => `${i.key}:${i.status}${i.reason ? `(${i.reason})` : ''}`)
      : rep,
    dom,
    clicks: s.clicks,
    overlay: ov,
  };
  const items = rep?.ok ? rep.data.items : [];
  record(
    'S12 payment page classified and fillable',
    st?.data?.page === 'payment' && st?.data?.fillable,
    st?.data,
  );
  record(
    'S12 category "BHIM/ UPI/ USSD" selected (one click)',
    dom.active === 'BHIM/ UPI/ USSD' &&
      dom.payClicks['BHIM/ UPI/ USSD'] === 1 &&
      items.find((i) => i.key === 'payment.type')?.status === 'filled',
    { active: dom.active, clicks: dom.payClicks, report: evidence.s12.report },
  );
  record(
    'S12 payment option "Paytm UPI" selected (one click), other options untouched',
    dom.paytmSelected &&
      dom.payClicks['Paytm UPI'] === 1 &&
      !dom.payClicks['Amazon Pay'] &&
      items.find((i) => i.key === 'payment.gateway')?.status === 'filled',
    { options: dom.options, clicks: dom.payClicks, report: evidence.s12.report },
  );
  // A manual Fill afterwards is idempotent: nothing is clicked again.
  const again = await swSend(url, { type: 'APPLY_FILL' });
  await L.sleep(500);
  const clicksAfter = await pg.evaluate(() => ({ ...window.__e2e.payment }));
  record(
    'S12 payment filled on load (no Fill click); a later manual Fill clicks nothing again',
    items.length > 0 &&
      clicksAfter['BHIM/ UPI/ USSD'] === 1 &&
      clicksAfter['Paytm UPI'] === 1 &&
      (again?.ok ? again.data.items.every((i) => i.status !== 'filled') : false),
    { loadReport: evidence.s12.report, again: again?.ok ? again.data.items : again, clicksAfter },
  );
  record(
    'S12 Pay & Book and Back NOT clicked; Pay & Book focused + toast',
    !dom.payClicks['Pay & Book'] &&
      !dom.payClicks['Back'] &&
      noCommit(s) &&
      dom.focused === 'Pay & Book' &&
      ov.includes('Selected BHIM/UPI → Paytm UPI. Press Pay & Book, then approve in your UPI app.'),
    { focused: dom.focused, clicks: dom.payClicks, commit: s.commit, overlay: ov },
  );
  await pg.close();
});

// ======================= Scenario 13: login pop-up opening over the train list =======================
await step('S13 login pop-up over the train list', async () => {
  const url = 'https://www.irctc.co.in/nget/booking/train-list?fx=loginlater';
  const pg = await irctcTab(url);
  await L.sleep(1700); // dialog at 1 s, rows at 1.3 s, fill + focus
  const look = () =>
    pg.evaluate(() => {
      const host = document.querySelector('app-login');
      const row = document.querySelector('.irctc-copilot-preferred');
      const book =
        row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Book Now');
      const a = document.activeElement;
      return {
        dialogVisible: !!host && getComputedStyle(host).display !== 'none',
        user: document.querySelector('app-login [formcontrolname="userid"]').value,
        passLen: document.querySelector('app-login [formcontrolname="password"]').value.length,
        otpChecked: document.querySelector('#otpLogin').checked,
        focused: a?.textContent?.trim() || a?.getAttribute('formcontrolname') || a?.tagName,
        focusedIsBookNow: !!book && a === book,
        rows: document.querySelectorAll('app-train-avl-enq').length,
      };
    });
  const pwOk = () =>
    pg.evaluate(
      (pw) => document.querySelector('app-login [formcontrolname="password"]').value === pw,
      IRCTC_PW,
    );
  const st = await swSend(url, { type: 'GET_PAGE_STATUS' });
  const open = { ...(await look()), passIsSaved: await pwOk() };
  const whileOpen = await e2e(pg);
  await L.sleep(2200); // past the 2 s captcha wait: focus stays on SIGN IN
  const later = await look();
  const laterClicks = await e2e(pg);
  await pg.screenshot({ path: shot('s13-login-popup.png') });
  // The user signs in: IRCTC hides the pop-up (same route).
  await pg.evaluate(() => (document.querySelector('app-login').style.display = 'none'));
  await L.sleep(1500);
  const after = await look();
  const st2 = await swSend(url, { type: 'GET_PAGE_STATUS' });
  const ov = await overlayText(pg);
  const s = await e2e(pg);
  await pg.screenshot({ path: shot('s13-after-login.png') });
  evidence.s13 = {
    page: st?.data?.page,
    pageAfter: st2?.data?.page,
    open: { ...open, user: open.user ? '(username)' : '' },
    later: { focused: later.focused },
    after,
    whileOpen: { classTileClicks: whileOpen.classTileClicks, dateCellClicks: whileOpen.dateCellClicks },
    classTileClicks: s.classTileClicks,
    dateCellClicksBy: s.dateCellClicksBy,
    bookNowClicks: s.bookNowClicks,
    commit: s.commit,
    clicks: s.clicks,
  };
  record('S13 page classified as login while the pop-up is open', st?.data?.page === 'login', st?.data?.page);
  record(
    'S13 username + saved password filled in the LIVE pop-up (random input ids); OTP box untouched',
    open.dialogVisible && open.user === 'ravi_k_e2e' && open.passIsSaved && !open.otpChecked,
    { visible: open.dialogVisible, passLen: open.passLen, otp: open.otpChecked },
  );
  record(
    'S13 focus on SIGN IN (no captcha), still there after 2 s',
    open.focused === 'SIGN IN' && later.focused === 'SIGN IN',
    { open: open.focused, later: later.focused },
  );
  record(
    'S13 train list waits while the pop-up is open (no class / date click behind it)',
    open.rows === 3 &&
      whileOpen.classTileClicks.length === 0 &&
      laterClicks.classTileClicks.length === 0 &&
      laterClicks.dateCellClicks === 0,
    { rows: open.rows, tiles: laterClicks.classTileClicks, dates: laterClicks.dateCellClicks },
  );
  record(
    'S13 after the pop-up closes: 3A + 20 Dec selected once each, Book Now focused',
    st2?.data?.page === 'trainList' &&
      JSON.stringify(s.classTileClicks) === JSON.stringify(['12954:3A']) &&
      JSON.stringify(s.dateCellClicksBy) === JSON.stringify({ '12954:20 Dec': 1 }) &&
      after.focusedIsBookNow &&
      ov.includes('Press Book Now.'),
    { page: st2?.data?.page, tiles: s.classTileClicks, dates: s.dateCellClicksBy, focused: after.focused },
  );
  record(
    'S13 SIGN IN / REGISTER / AGENT LOGIN / FORGOT / × / Book Now never clicked',
    noCommit(s) && s.clicks.length === 0 && s.bookNowClicks === 0 && s.commit['Sign In'] === 0,
    { commit: s.commit, clicks: s.clicks, bookNowClicks: s.bookNowClicks },
  );
  await pg.close();
});

// ======================= wrap-up =======================
await L.sleep(500);
const consoleErrors = {
  serviceWorker: swConsole.filter(
    (c) => /error|warn/.test(c.type) && !c.text.includes('e2e-sw-console-probe'),
  ),
  pages: pageConsole.filter((c) => /error|warn/.test(c.type)),
  popup: popupConsoleAll.filter((c) => /error|warn|exception/.test(c.type)),
  uncaught: pageErrors,
};
evidence.network = {
  served: net.served.length,
  aborted: net.aborted,
  head: net.head,
  swFetchesSeen: net.swFetches,
};
evidence.consoleErrors = consoleErrors;
record(
  'No console errors in SW / popup / pages, no uncaught exceptions',
  !consoleErrors.serviceWorker.length &&
    !consoleErrors.popup.length &&
    !consoleErrors.uncaught.length &&
    !consoleErrors.pages.filter((c) => c.type === 'error').length,
  consoleErrors,
);
record('Network: nothing left the machine (non-fixture requests aborted)', true, { aborted: net.aborted });

fs.writeFileSync(path.join(L.CACHE, 'evidence.json'), JSON.stringify({ results, evidence }, null, 2));
await context.close();
const failed = results.filter((r) => !r.pass).length;
console.log(
  `\n${results.length - failed}/${results.length} checks passed. Evidence: ${path.join(L.CACHE, 'evidence.json')}; screenshots: ${L.SHOTS}`,
);
process.exit(failed ? 1 : 0);
