// Focus helpers (no clicks): after a fill the keyboard focus moves to IRCTC's next control; the login
// page gets username + vault password; the train list focuses the preferred class tile.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import { findNextStep, NEXT_HINT } from '../../src/content/next-step';
import { NEXT_CLASS } from '../../src/content/ui/overlay';
import { DEFAULT_SETTINGS_V2, type FillPreviewItem, type FillReport } from '../../src/types/model';
import type { FillData, PageStatus, Reply } from '../../src/types/messages';
import { createChromeStub, type ChromeStub } from '../fixtures/chrome-stub';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import { mount, passengerPage, searchPage, trainListPage } from '../fixtures/nget/pages';
import { JOURNEY, pax } from '../fixtures/passengers';

const PW = 'Pa55!word#irctc';
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
let shim: Shim;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;
/** Every click anywhere on the page (any element), plus form submits. */
let clicks: string[];
const onClick = (e: Event) => clicks.push((e.target as Element).outerHTML.slice(0, 60));
const onSubmit = (e: Event) => {
  clicks.push('[submit]');
  e.preventDefault();
};

const fillData = (page: string): Reply<FillData> => {
  switch (page) {
    case 'login':
      return { ok: true, data: { page: 'login', username: 'traveller1', password: PW } };
    case 'search':
      return {
        ok: true,
        data: { page: 'search', journey: { ...JOURNEY, preferredQuota: 'General' }, preferredTrains: [] },
      };
    case 'passenger':
      return {
        ok: true,
        data: {
          page: 'passenger',
          passengers: [pax(1, { name: 'Asha Rao' })],
          contact: { mobile: '9123456780', email: '' },
          bookingOptions: { autoUpgradation: false, confirmBerthsOnly: false },
          quota: 'General',
        },
      };
    case 'trainList':
      return { ok: true, data: { page: 'trainList', preferredTrains: ['12954'], preferredClass: '3A' } };
    default:
      return { ok: false, error: 'NOT_FOUND' };
  }
};

const ONLY = (p: 'login' | 'search' | 'passenger' | null) => ({
  ...DEFAULT_SETTINGS_V2,
  showFillPreview: false,
  fillOnLoad: { login: p === 'login', search: p === 'search', passenger: p === 'passenger' },
});

function start(settings: unknown) {
  chromeStub = createChromeStub({ settings, fillData: fillData as never });
  app = startContentApp({ win: window, doc: document, chrome: chromeStub });
  return app;
}

const $ = <T extends Element = HTMLInputElement>(sel: string) => document.querySelector<T>(sel)!;

beforeEach(() => {
  shim = installFakePrimeng(document);
  clicks = [];
  document.addEventListener('click', onClick, true);
  document.addEventListener('submit', onSubmit, true);
});
afterEach(() => {
  app?.teardown();
  app = null;
  shim.dispose();
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('submit', onSubmit, true);
  document.body.innerHTML = '';
});

describe('login: vault password fill', () => {
  it('fill-on-load fills username AND password, focuses the empty captcha, never clicks Sign In', async () => {
    mount(searchPage({ loginVisible: true }));
    start(ONLY('login'));
    await tick(400);
    expect($('input[formcontrolname="userid"]').value).toBe('traveller1');
    expect($('input[formcontrolname="password"]').value).toBe(PW);
    expect($('#captcha').value).toBe('');
    expect(document.activeElement).toBe($('#captcha'));
    expect($('#captcha').classList.contains(NEXT_CLASS)).toBe(true);
    expect(clicks).toEqual([]);
    expect(shim.commitClicks).toEqual([]);
  });

  it('APPLY: report/PageStatus never contain the password; captcha already typed ⇒ Sign In is focused', async () => {
    mount(searchPage({ loginVisible: true }));
    start(ONLY(null));
    $('#captcha').value = 'AB12C'; // the user typed it
    const r = (await chromeStub.dispatch({ type: 'APPLY_FILL' })) as Reply<FillReport>;
    expect(r.ok && r.data.filled).toBe(2);
    expect(JSON.stringify(r)).not.toContain(PW);
    const signIn = Array.from(document.querySelectorAll('button')).find((b) =>
      /sign in/i.test(b.textContent!),
    )!;
    expect(document.activeElement).toBe(signIn);
    expect(signIn.classList.contains(NEXT_CLASS)).toBe(true);
    const st = (await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' })) as Reply<PageStatus>;
    expect(st.ok && st.data.lastFill?.filled).toBe(2);
    expect(JSON.stringify(st)).not.toContain(PW);
    // every PAGE_STATUS / LOG_ACTION sent to the SW is password-free
    const outbound = chromeStub.sent.filter((m) => (m as { type: string }).type !== 'GET_FILL_DATA');
    expect(JSON.stringify(outbound)).not.toContain(PW);
    expect(clicks).toEqual([]);
  });

  it('preview masks the password; undo restores both fields', async () => {
    mount(searchPage({ loginVisible: true }));
    start(ONLY(null));
    const p = (await chromeStub.dispatch({ type: 'PREVIEW_FILL' })) as Reply<FillPreviewItem[]>;
    expect(p.ok && p.data.map((i) => [i.key, i.display])).toEqual([
      ['login.username', 'tr••••••••'],
      ['login.password', '••••••••'],
    ]);
    expect(JSON.stringify(p)).not.toContain(PW);
    expect($('input[formcontrolname="password"]').value).toBe('');
    await chromeStub.dispatch({ type: 'APPLY_FILL' });
    expect($('input[formcontrolname="password"]').value).toBe(PW);
    const u = (await chromeStub.dispatch({ type: 'UNDO_FILL' })) as Reply<FillReport>;
    expect(u.ok && u.data.filled).toBe(2);
    expect($('input[formcontrolname="userid"]').value).toBe('');
    expect($('input[formcontrolname="password"]').value).toBe('');
    expect(document.querySelectorAll(`.${NEXT_CLASS}`)).toHaveLength(0);
    expect(clicks).toEqual([]);
  });

  it('user-typed password is never overwritten', async () => {
    mount(searchPage({ loginVisible: true }));
    chromeStub = createChromeStub({ settings: ONLY(null), fillData: fillData as never });
    app = startContentApp({
      win: window,
      doc: document,
      chrome: chromeStub,
      tracker: { isTrusted: () => true },
    });
    await tick(100); // initial route check (resets the tracker) has run
    const pw = $('input[formcontrolname="password"]');
    pw.value = 'mine';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    const r = (await chromeStub.dispatch({ type: 'APPLY_FILL' })) as Reply<FillReport>;
    expect(r.ok && r.data.items.find((i) => i.key === 'login.password')).toMatchObject({
      status: 'skipped',
      reason: 'userEdited',
    });
    expect(pw.value).toBe('mine');
  });
});

describe('next-step focus after a fill (focus only, no clicks)', () => {
  it('search: focus moves to the Search button; result panel hint "Press Enter to continue"', async () => {
    mount(searchPage());
    start(ONLY('search'));
    await tick(400);
    const search = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Search')!;
    expect($('#origin input').value).toContain('NDLS');
    expect(document.activeElement).toBe(search);
    expect(search.classList.contains(NEXT_CLASS)).toBe(true);
    expect(findNextStep(document, 'search')?.hint).toBe(NEXT_HINT.button);
    expect(clicks.filter((c) => /Search|Find Trains|submit/.test(c))).toEqual([]);
    expect(shim.commitClicks).toEqual([]);
  });

  it('passenger: no captcha ⇒ Continue is focused; empty captcha present ⇒ the captcha input', async () => {
    mount(passengerPage({ rows: 1 }), '/nget/booking/psgninput');
    start(ONLY('passenger'));
    await tick(500);
    const cont = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Continue')!;
    expect(document.activeElement).toBe(cont);
    // a captcha on the page takes priority while it is empty
    const cap = document.createElement('input');
    cap.id = 'captcha';
    cap.setAttribute('formcontrolname', 'captcha');
    $('app-passenger-input form').appendChild(cap);
    await chromeStub.dispatch({ type: 'APPLY_FILL' });
    expect(document.activeElement).toBe(cap);
    expect(findNextStep(document, 'passenger')?.hint).toBe('Type the captcha, then press Enter');
    expect(clicks.filter((c) => /Continue|submit/.test(c))).toEqual([]);
    expect(shim.commitClicks).toEqual([]);
  });

  it('payment page: focus is left as is', () => {
    expect(findNextStep(document, 'payment')).toBeNull();
  });
});

describe('train list: preferred train focus', () => {
  it('on load: selects 3A and the journey date on the preferred row (one click each), then focuses Book Now', async () => {
    mount(trainListPage(), '/nget/booking/train-list');
    start(ONLY(null));
    await tick(400);
    const row = document.querySelector('.irctc-copilot-preferred')!;
    const cell = row.querySelector<HTMLElement>('.avl-date[data-date="20 Dec"]')!;
    const book = Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'Book Now')!;
    expect(row.textContent).toContain('12954');
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(shim.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(book.disabled).toBe(false);
    expect(document.activeElement).toBe(book);
    expect(cell.classList.contains(NEXT_CLASS)).toBe(true);
    expect(book.classList.contains(NEXT_CLASS)).toBe(true);
    expect(clicks).toHaveLength(2); // the class tile and the journey-date cell only
    expect(shim.bookNowClicks).toBe(0);
    expect(shim.commitClicks).toEqual([]);
  });

  it('highlighting off: JUMP_TO_PREFERRED_TRAIN only focuses the class tile (no click)', async () => {
    mount(trainListPage(), '/nget/booking/train-list');
    start({ ...ONLY(null), highlightPreferredTrains: false });
    await tick(400);
    const other = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Modify Search',
    )!;
    other.focus();
    expect(await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' })).toEqual({
      ok: true,
      data: { jumped: true },
    });
    expect(document.activeElement?.textContent).toContain('(3A)');
    await tick(200);
    expect(clicks).toEqual([]);
    expect(shim.classTileClicks).toEqual([]);
  });
});
