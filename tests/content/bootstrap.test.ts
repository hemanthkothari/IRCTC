import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import { mergeSettings, readSettings } from '../../src/content/settings-reader';
import { DEFAULT_SETTINGS_V2 } from '../../src/types/model';
import type { FillData, Reply } from '../../src/types/messages';
import { createChromeStub, type ChromeStub } from '../fixtures/chrome-stub';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import {
  HEADER_WELCOME,
  mount,
  paymentPage,
  popupsPage,
  searchPage,
  trainListPage,
} from '../fixtures/nget/pages';
import { JOURNEY } from '../fixtures/passengers';

const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
let shim: Shim;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;

const fillData = (page: string): Reply<FillData> => {
  if (page === 'search') return { ok: true, data: { page: 'search', journey: JOURNEY, preferredTrains: [] } };
  if (page === 'trainList')
    return { ok: true, data: { page: 'trainList', preferredTrains: ['12904'], preferredClass: '3A' } };
  if (page === 'login') return { ok: true, data: { page: 'login', username: 'traveller1', password: null } };
  return { ok: false, error: 'NOT_FOUND' };
};

const NO_FILL_ON_LOAD = {
  ...DEFAULT_SETTINGS_V2,
  fillOnLoad: { login: false, search: false, passenger: false, payment: false },
};

function start(settings?: unknown) {
  chromeStub = createChromeStub({ settings, fillData: fillData as never });
  app = startContentApp({ win: window, doc: document, chrome: chromeStub });
  return app;
}

beforeEach(() => {
  shim = installFakePrimeng(document);
});
afterEach(() => {
  app?.teardown();
  app = null;
  shim.dispose();
  document.body.innerHTML = '';
});

describe('content bootstrap', () => {
  it('fills the search form on load by default (fillOnLoad on), never clicking Search', async () => {
    mount(searchPage());
    start();
    await tick(300);
    expect(chromeStub.sent).toContainEqual(
      expect.objectContaining({ type: 'GET_FILL_DATA', page: 'search' }),
    );
    expect(document.querySelector<HTMLInputElement>('#origin input')!.value).toContain('NDLS');
    expect(shim.commitClicks).toEqual([]);
  });

  it('does nothing on load when fillOnLoad is off and reports PAGE_STATUS', async () => {
    mount(searchPage());
    start(NO_FILL_ON_LOAD);
    await tick(300);
    const from = document.querySelector<HTMLInputElement>('#origin input')!;
    expect(from.value).toBe('');
    expect(chromeStub.sent.some((m) => (m as { type: string }).type === 'PAGE_STATUS')).toBe(true);
    expect(chromeStub.sent.some((m) => (m as { type: string }).type === 'GET_FILL_DATA')).toBe(false);
  });

  it('re-reports PAGE_STATUS when the header changes from LOGIN to signed in (no route change)', async () => {
    mount(searchPage());
    start(NO_FILL_ON_LOAD);
    await tick(300);
    const reports = () =>
      chromeStub.sent
        .filter((m) => (m as { type: string }).type === 'PAGE_STATUS')
        .map((m) => (m as { status: { loggedIn: boolean | null } }).status.loggedIn);
    expect(reports()).toEqual([false]);
    // unrelated DOM churn: no extra report
    document.body.appendChild(document.createElement('div'));
    await tick(400);
    expect(reports()).toEqual([false]);
    document.querySelector('app-header')!.outerHTML = HEADER_WELCOME;
    await tick(400);
    expect(reports()).toEqual([false, true]);
    const st = (await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' })) as Reply<{ loggedIn: boolean }>;
    expect(st.ok && st.data.loggedIn).toBe(true);
  });

  const logEntries = () =>
    chromeStub.sent
      .filter((m) => (m as { type: string }).type === 'LOG_ACTION')
      .map((m) => (m as { entry: { details: string; outcome: string; group?: string } }).entry);

  it('APPLY_FILL logs a summary plus one entry per item not filled, sharing one group id', async () => {
    // "To" offers no MMCT → noMatch with a suggestion count.
    mount(searchPage({ stations: { destination: ['BANDRA TERMINUS - BDTS', 'MUMBAI CST - CSMT'] } }));
    start(NO_FILL_ON_LOAD);
    const r = (await chromeStub.dispatch({ type: 'APPLY_FILL' })) as Reply<{ failed: number }>;
    expect(r.ok && r.data.failed).toBe(1);
    await tick();
    const fills = logEntries().filter((e) => /^(fill |search\.)/.test(e.details));
    expect(fills.map((e) => e.details)).toEqual([
      'fill search: 3 filled, 0 skipped, 1 failed',
      'search.to (To station): failed — noMatch: wanted MMCT, 2 suggestions',
    ]);
    expect(fills.map((e) => e.outcome)).toEqual(['failure', 'failure']);
    expect(fills[0].group).toMatch(/^fill-search-[a-z0-9-]+$/);
    expect(new Set(fills.map((e) => e.group)).size).toBe(1);
  });

  it('fill-on-load logs per-item entries too (skipped: same), marked as on page load', async () => {
    mount(searchPage());
    start();
    await tick(400);
    const first = logEntries().filter((e) => e.details.startsWith('fill search'));
    expect(first).toHaveLength(1);
    expect(first[0].details).toBe('fill search: 4 filled, 0 skipped, 0 failed (on page load)');
    // A second fill: everything already set → one skipped/same line per field.
    await chromeStub.dispatch({ type: 'APPLY_FILL' });
    await tick();
    const groups = new Map<string, string[]>();
    for (const e of logEntries().filter((x) => x.group)) {
      groups.set(e.group!, [...(groups.get(e.group!) ?? []), e.details]);
    }
    const second = [...groups.values()][1];
    expect(second[0]).toBe('fill search: 0 filled, 4 skipped, 0 failed');
    expect(second.slice(1)).toEqual([
      'search.from (From station): skipped — same',
      'search.to (To station): skipped — same',
      'search.class (Class): skipped — same',
      'search.quota (Quota): skipped — same',
    ]);
  });

  it('diagnostics lines never carry form values (passenger names, mobile, email, ID numbers)', async () => {
    mount(searchPage({ stations: { destination: ['BANDRA TERMINUS - BDTS'] } }));
    start(NO_FILL_ON_LOAD);
    await chromeStub.dispatch({ type: 'APPLY_FILL' });
    await tick();
    const all = logEntries()
      .map((e) => e.details)
      .join('\n');
    expect(all).not.toMatch(/NEW DELHI|MUMBAI|BANDRA|traveller1/);
  });

  it('GET_PAGE_STATUS / APPLY_FILL / UNDO_FILL through the single onMessage listener', async () => {
    mount(searchPage());
    start(NO_FILL_ON_LOAD);
    expect(chromeStub.listeners).toHaveLength(1);
    const st = (await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' })) as Reply;
    expect(st).toMatchObject({ ok: true, data: { page: 'search', fillable: true, captchaVisible: false } });
    const r = (await chromeStub.dispatch({ type: 'APPLY_FILL', profileId: 'prof-1' })) as Reply<{
      filled: number;
    }>;
    expect(r.ok && r.data.filled).toBe(4);
    expect(chromeStub.sent).toContainEqual({ type: 'GET_FILL_DATA', page: 'search', profileId: 'prof-1' });
    expect(document.querySelector<HTMLInputElement>('#origin input')!.value).toContain('NDLS');
    const u = (await chromeStub.dispatch({ type: 'UNDO_FILL' })) as Reply<{ filled: number }>;
    expect(u.ok && u.data.filled).toBe(4);
    expect(document.querySelector<HTMLInputElement>('#origin input')!.value).toBe('');
    expect(shim.commitClicks).toEqual([]);
  });

  it('PREVIEW_FILL returns items without writing', async () => {
    mount(searchPage());
    start(NO_FILL_ON_LOAD);
    const r = (await chromeStub.dispatch({ type: 'PREVIEW_FILL' })) as Reply<Array<{ action: string }>>;
    expect(r.ok && r.data.length).toBe(4);
    expect(document.querySelector<HTMLInputElement>('#origin input')!.value).toBe('');
  });

  it('rejects unknown messages and foreign senders; forwards SW errors (e.g. NOT_SET_UP)', async () => {
    mount(paymentPage(), '/nget/payment/bkgPaymentOptions');
    start();
    expect(await chromeStub.dispatch({ type: 'NAVIGATE', url: 'x' })).toEqual({
      ok: false,
      error: 'BAD_REQUEST',
    });
    expect(await chromeStub.dispatch({ type: 'APPLY_FILL' })).toEqual({ ok: false, error: 'NOT_FOUND' });
    const foreign = await Promise.race([
      chromeStub.dispatch({ type: 'GET_PAGE_STATUS' }, 'other-ext'),
      tick(30).then(() => 'none'),
    ]);
    expect(foreign).toBe('none');
  });

  it('APPLY on a non-fillable page is refused; JUMP_TO_PREFERRED_TRAIN scrolls/focuses only', async () => {
    mount(trainListPage(), '/nget/booking/train-list');
    start();
    await tick(300);
    expect(await chromeStub.dispatch({ type: 'APPLY_FILL' })).toMatchObject({
      ok: false,
      error: 'BAD_REQUEST',
    });
    expect(document.querySelectorAll('.irctc-copilot-preferred')).toHaveLength(1);
    const j = await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' });
    expect(j).toEqual({ ok: true, data: { jumped: true } });
    expect(shim.commitClicks).toEqual([]);
  });

  it('fillOnLoad.login without a stored password fills the username and focuses the password field', async () => {
    mount(searchPage({ loginVisible: true }));
    start({ ...DEFAULT_SETTINGS_V2, fillOnLoad: { login: true, search: false, passenger: false } });
    await tick(400);
    expect(document.querySelector<HTMLInputElement>('input[formcontrolname="userid"]')!.value).toBe(
      'traveller1',
    );
    expect(document.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('');
    expect(document.activeElement).toBe(document.querySelector('input[type="password"]'));
    expect(shim.commitClicks).toEqual([]);
  });

  it('captcha: one toast; FOCUS_MY_TAB only when enabled and the document is hidden', async () => {
    mount(searchPage({ loginVisible: true }));
    const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      start();
      await tick(400);
      expect(chromeStub.sent).toContainEqual({ type: 'FOCUS_MY_TAB' });
      expect(document.querySelectorAll('irctc-copilot-root')).toHaveLength(1);
    } finally {
      if (hidden) Object.defineProperty(document, 'hidden', hidden);
      else delete (document as { hidden?: boolean }).hidden;
    }
    app!.teardown();
    mount(searchPage({ loginVisible: true }));
    start({ ...DEFAULT_SETTINGS_V2, captchaAlert: { enabled: false, sound: false } });
    await tick(400);
    expect(chromeStub.sent).not.toContainEqual({ type: 'FOCUS_MY_TAB' });
  });

  it('F9: shortcut fill while NOT_SET_UP / no active profile shows an in-page toast', async () => {
    const roots: ShadowRoot[] = [];
    const orig = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init: ShadowRootInit) {
      const r = orig.call(this, init);
      roots.push(r);
      return r;
    };
    try {
      mount(searchPage());
      start();
      await tick(50);
      const toastText = () => roots.map((r) => r.querySelector('.toast .msg')?.textContent ?? '').join('|');
      for (const [code, text] of [
        ['NOT_SET_UP', 'Set up the co-pilot first.'],
        ['NOT_FOUND', 'Choose an active profile in the co-pilot.'],
      ] as const) {
        chromeStub.setFillData(() => ({ ok: false, error: code }));
        expect(await chromeStub.dispatch({ type: 'APPLY_FILL' })).toEqual({ ok: false, error: code });
        expect(toastText()).toContain(text);
      }
    } finally {
      Element.prototype.attachShadow = orig;
    }
  });

  it('F16: fillable reflects the anchor field; a failed (NOT_SET_UP) train lookup is retried, not cached', async () => {
    mount('<app-root><app-jp-input></app-jp-input></app-root>', '/nget/train-search');
    start();
    await tick(50);
    expect(await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' })).toMatchObject({
      ok: true,
      data: { page: 'search', fillable: false },
    });
    app!.teardown();
    document.body.innerHTML = '';

    mount(trainListPage(), '/nget/booking/train-list');
    chromeStub = createChromeStub({ fillData: () => ({ ok: false, error: 'NOT_SET_UP' }) });
    app = startContentApp({ win: window, doc: document, chrome: chromeStub });
    await tick(300);
    expect(document.querySelectorAll('.irctc-copilot-preferred')).toHaveLength(0);
    expect(await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' })).toMatchObject({
      ok: false,
      error: 'NOT_SET_UP',
    });
    // user unlocks; next popup GET_PAGE_STATUS retries
    chromeStub.setFillData(fillData as never);
    await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' });
    await tick(50);
    expect(document.querySelectorAll('.irctc-copilot-preferred')).toHaveLength(1);
    // a vault change (profile edited) refetches
    chromeStub.setFillData(() => ({
      ok: true,
      data: { page: 'trainList', preferredTrains: [], preferredClass: '3A' },
    }));
    const before = chromeStub.sent.filter((m) => (m as { type: string }).type === 'GET_FILL_DATA').length;
    chromeStub.emitStorage({ vault: { newValue: {} } });
    await tick(50);
    expect(chromeStub.sent.filter((m) => (m as { type: string }).type === 'GET_FILL_DATA').length).toBe(
      before + 1,
    );
  });

  it('pop-ups: closes the informational alert once, never the confirm dialog; logs only a category', async () => {
    mount(popupsPage(), '/nget/profile');
    start(NO_FILL_ON_LOAD);
    await tick(400);
    expect(shim.dialogClicks).toEqual({ info: 1 });
    expect(shim.commitClicks).toEqual([]);
    const logs = chromeStub.sent
      .filter((m) => (m as { type: string }).type === 'LOG_ACTION')
      .map((m) => (m as { entry: { details: string } }).entry.details);
    expect(logs).toEqual(
      expect.arrayContaining([
        'popup dialog: dismissed (informational) — buttons: Close, OK',
        'popup dialog: left to user (decision) — buttons: Yes, No',
      ]),
    );
    expect(logs.join(' ')).not.toMatch(/maintenance|continue with the selected train/i);
  });

  it('pop-ups: setting off ⇒ nothing dismissed; turning it on closes the alert', async () => {
    mount(popupsPage(), '/nget/profile');
    start({ ...NO_FILL_ON_LOAD, dismissInfoPopups: false });
    await tick(400);
    expect(shim.dialogClicks).toEqual({});
    chromeStub.emitStorage({ settings: { newValue: { ...NO_FILL_ON_LOAD, dismissInfoPopups: true } } });
    await tick(100);
    expect(shim.dialogClicks).toEqual({ info: 1 });
  });

  it('teardown removes listener + overlay; invalidated context tears down on next send', async () => {
    mount(searchPage());
    start();
    await tick(50);
    chromeStub.invalidate();
    const r = (await chromeStub.dispatch({ type: 'APPLY_FILL' })) as Reply;
    expect(r).toMatchObject({ ok: false, error: 'INTERNAL' });
    expect(chromeStub.listeners).toHaveLength(0);
    expect(document.querySelector('irctc-copilot-root')).toBeNull();
  });
});

describe('settings reader', () => {
  it('defaults when missing/garbled, merges known booleans only', async () => {
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS_V2);
    expect(
      mergeSettings({ fillOnLoad: { login: 'yes' }, highlightPreferredTrains: false })
        .highlightPreferredTrains,
    ).toBe(false);
    expect(mergeSettings({ fillOnLoad: { login: 'yes' } }).fillOnLoad.login).toBe(
      DEFAULT_SETTINGS_V2.fillOnLoad.login,
    );
    expect(mergeSettings({ dismissInfoPopups: false }).dismissInfoPopups).toBe(false);
    expect(mergeSettings({ dismissInfoPopups: 'no' }).dismissInfoPopups).toBe(true);
    expect(mergeSettings({ languageChoice: 'Hindi' }).languageChoice).toBe('Hindi');
    expect(mergeSettings({ languageChoice: 'x' }).languageChoice).toBe('English');
    expect(mergeSettings({ acceptStationChange: false }).acceptStationChange).toBe(false);
    expect(mergeSettings({ acceptStationChange: 'on' }).acceptStationChange).toBe(true);
    expect(mergeSettings({}).acceptStationChange).toBe(true);
    expect(mergeSettings({ fillOnLoad: { login: false } }).fillOnLoad).toEqual({
      ...DEFAULT_SETTINGS_V2.fillOnLoad,
      login: false,
    });
    expect(
      await readSettings({
        get: async () => {
          throw new Error('x');
        },
      }),
    ).toEqual(DEFAULT_SETTINGS_V2);
  });
});
