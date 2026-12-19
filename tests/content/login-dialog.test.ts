// The LIVE login pop-up opening later over the train list (no route change): filled once per
// appearance (username + vault password), focus on the captcha (if it renders within 2 s) or SIGN IN —
// never a click on SIGN IN / REGISTER / AGENT LOGIN / FORGOT / × / the OTP checkbox. While it is open the
// train-list step waits; once it closes the step runs once, within the per-visit click budgets.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import { classifyPopup, findPopups } from '../../src/autofill/selectors/popups';
import { createPopupDismisser } from '../../src/content/popup-dismisser';
import { createOverlay } from '../../src/content/ui/overlay';
import type { TrackerOptions } from '../../src/autofill/user-edit-tracker';
import { DEFAULT_SETTINGS_V2 } from '../../src/types/model';
import type { FillData, PageStatus, Reply } from '../../src/types/messages';
import { createChromeStub, type ChromeStub } from '../fixtures/chrome-stub';
import { installFakePrimeng, type Shim, type ShimOptions } from '../fixtures/fake-primeng';
import {
  LIVE_LOGIN_CAPTCHA,
  liveLoginDialog,
  mount,
  renderLaterTemplates,
  setLiveLoginVisible,
  trainListPage,
  type TrainListOpts,
} from '../fixtures/nget/pages';

const PW = 'Pa55!word#irctc';
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
let shim: Shim;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;
/** Every click inside the login dialog, and every form submit. */
let dialogClicks: string[];
let submits: number;
let roots: ShadowRoot[];
const origAttach = Element.prototype.attachShadow;
const onClick = (e: Event) => {
  const t = e.target as Element;
  if (t.closest('app-login')) dialogClicks.push(t.outerHTML.slice(0, 60));
};
const onSubmit = (e: Event) => {
  submits++;
  e.preventDefault();
};

type FillFn = (page: string) => Reply<FillData>;
const defaultFill: FillFn = (page) => {
  if (page === 'login') return { ok: true, data: { page: 'login', username: 'traveller1', password: PW } };
  if (page === 'trainList')
    return { ok: true, data: { page: 'trainList', preferredTrains: ['12954'], preferredClass: '3A' } };
  return { ok: false, error: 'NOT_FOUND' };
};

function start(
  o: {
    page?: TrainListOpts;
    fill?: FillFn;
    tracker?: TrackerOptions;
    shim?: ShimOptions;
    settings?: unknown;
  } = {},
) {
  mount(trainListPage({ liveLogin: {}, ...o.page }), '/nget/booking/train-list');
  shim = installFakePrimeng(document, o.shim ?? {});
  chromeStub = createChromeStub({
    settings: o.settings ?? DEFAULT_SETTINGS_V2,
    fillData: (o.fill ?? defaultFill) as never,
  });
  app = startContentApp({ win: window, doc: document, chrome: chromeStub, tracker: o.tracker });
}

const user = () => document.querySelector<HTMLInputElement>('app-login input[formcontrolname="userid"]')!;
const pass = () => document.querySelector<HTMLInputElement>('app-login input[formcontrolname="password"]')!;
const signIn = () =>
  Array.from(document.querySelectorAll('app-login button')).find((b) => b.textContent === 'SIGN IN')!;
const loginFetches = () =>
  chromeStub.sent.filter(
    (m) =>
      (m as { type: string; page?: string }).type === 'GET_FILL_DATA' &&
      (m as { page: string }).page === 'login',
  ).length;
const toastText = () => roots.map((r) => r.querySelector('.toast .msg')?.textContent ?? '').join('|');
const row = (num: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('app-train-avl-enq')).find((r) =>
    r.textContent!.includes(`(${num})`),
  )!;
const bookNow = (num: string) =>
  Array.from(row(num).querySelectorAll('button')).find((b) => b.textContent === 'Book Now') ?? null;
async function status(): Promise<PageStatus> {
  const r = (await chromeStub.dispatch({ type: 'GET_PAGE_STATUS' })) as Reply<PageStatus>;
  if (!r.ok) throw new Error('no status');
  return r.data;
}

beforeEach(() => {
  dialogClicks = [];
  submits = 0;
  roots = [];
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const r = origAttach.call(this, init);
    roots.push(r);
    return r;
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('submit', onSubmit, true);
});
afterEach(() => {
  app?.teardown();
  app = null;
  shim?.dispose();
  Element.prototype.attachShadow = origAttach;
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('submit', onSubmit, true);
  document.body.innerHTML = '';
});

describe('login pop-up opening over the train list (LIVE structure)', () => {
  it('the live dialog is a form pop-up: the pop-up dismisser never touches it (not even the ×)', async () => {
    mount(trainListPage({ liveLogin: { visible: true } }), '/nget/booking/train-list');
    const popups = findPopups(document);
    expect(popups).toHaveLength(1);
    expect(popups[0].tagName.toLowerCase()).toBe('app-login');
    expect(classifyPopup(popups[0]).kind).toBe('form');
    // Also the inner p-dialog / .ui-dialog on their own.
    for (const el of Array.from(document.querySelectorAll('app-login p-dialog, app-login .ui-dialog')))
      expect(classifyPopup(el).kind).toBe('form');
    const overlay = createOverlay(document);
    const d = createPopupDismisser({ doc: document, overlay, enabled: () => true, throttleMs: 10 });
    d.check();
    await tick(100);
    expect(d.dismissed).toBe(0);
    expect(dialogClicks).toEqual([]);
    d.dispose();
    overlay.destroy();
  });

  it('dialog appears 1 s after load: username + password filled once, focus on SIGN IN, nothing clicked', async () => {
    start();
    await tick(300);
    expect(loginFetches()).toBe(0); // hidden dialog: nothing to do
    expect((await status()).page).toBe('trainList');
    await tick(700);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect((await status()).page).toBe('login');
    expect(user().value).toBe('traveller1');
    expect(pass().value).toBe(PW);
    expect(loginFetches()).toBe(1);
    expect(document.activeElement).toBe(signIn());
    // Still SIGN IN after the 2 s captcha wait (no captcha rendered).
    await tick(2100);
    expect(document.activeElement).toBe(signIn());
    // Unrelated DOM churn: no re-fill.
    for (let i = 0; i < 5; i++) {
      document.body.appendChild(document.createElement('div'));
      document.querySelector('.train-list')!.classList.toggle('x');
      await tick(100);
    }
    expect(loginFetches()).toBe(1);
    expect(dialogClicks).toEqual([]);
    expect(submits).toBe(0);
    expect(shim.commitClicks).toEqual([]);
    expect(document.querySelector<HTMLInputElement>('#otpLogin')!.checked).toBe(false);
    expect(toastText()).not.toContain(PW);
  });

  it('captcha rendering 500 ms after the dialog: focus moves to the (empty) captcha input', async () => {
    start();
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(document.activeElement).toBe(signIn());
    const box = document.createElement('div');
    box.innerHTML = LIVE_LOGIN_CAPTCHA;
    signIn().before(box.firstElementChild!);
    await tick(300);
    const captcha = document.querySelector<HTMLInputElement>('app-login #captcha')!;
    expect(document.activeElement).toBe(captcha);
    expect(captcha.value).toBe('');
    expect(user().value).toBe('traveller1');
    expect(dialogClicks).toEqual([]);
    expect(submits).toBe(0);
  });

  it('captcha already in the dialog: focus goes straight to the captcha', async () => {
    start({ page: { liveLogin: { captcha: true } } });
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(pass().value).toBe(PW);
    expect(document.activeElement).toBe(document.querySelector('app-login #captcha'));
  });

  it('re-fills after the dialog is closed and opened again (IRCTC cleared the form)', async () => {
    start();
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(loginFetches()).toBe(1);
    setLiveLoginVisible(document, false);
    user().value = '';
    pass().value = '';
    await tick(400);
    expect(loginFetches()).toBe(1);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(loginFetches()).toBe(2);
    expect(user().value).toBe('traveller1');
    expect(pass().value).toBe(PW);
    expect(document.activeElement).toBe(signIn());
    expect(dialogClicks).toEqual([]);
  });

  it('reopened with the same values: nothing is re-typed (skipped as same)', async () => {
    start();
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    setLiveLoginVisible(document, false);
    await tick(300);
    let inputs = 0;
    const count = () => inputs++;
    user().addEventListener('input', count);
    pass().addEventListener('input', count);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(loginFetches()).toBe(2);
    expect(inputs).toBe(0);
    expect(user().value).toBe('traveller1');
  });

  it("the user's own username is never overwritten when the dialog opens again", async () => {
    let trusted = false;
    start({ tracker: { isTrusted: () => trusted } });
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    // The user types another account name (trusted input).
    trusted = true;
    user().value = 'my_other_id';
    user().dispatchEvent(new Event('input', { bubbles: true }));
    trusted = false;
    setLiveLoginVisible(document, false);
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(loginFetches()).toBe(2);
    expect(user().value).toBe('my_other_id');
    expect(pass().value).toBe(PW);
  });

  it('fillOnLoad.login off: the dialog is left alone', async () => {
    start({
      settings: { ...DEFAULT_SETTINGS_V2, fillOnLoad: { login: false, search: true, passenger: true } },
    });
    await tick(300);
    setLiveLoginVisible(document, true);
    await tick(400);
    expect(loginFetches()).toBe(0);
    expect(user().value).toBe('');
  });

  it('not set up / no active profile: the existing in-page toasts', async () => {
    for (const [code, text] of [
      ['NOT_SET_UP', 'Set up the co-pilot first.'],
      ['NOT_FOUND', 'Choose an active profile in the co-pilot.'],
    ] as const) {
      start({ fill: () => ({ ok: false, error: code }) });
      await tick(300);
      setLiveLoginVisible(document, true);
      await tick(400);
      expect(toastText()).toContain(text);
      expect(user().value).toBe('');
      app!.teardown();
      app = null;
      shim.dispose();
      roots = [];
    }
  });

  it('train list waits while the dialog is open, then runs once (one tile + one date click), Book Now focused', async () => {
    // Rows render after the dialog opened (1 s), so the train step would run behind the modal.
    start({ page: { rowsAfterMs: 0 } });
    await tick(1000);
    setLiveLoginVisible(document, true);
    await tick(300);
    expect(user().value).toBe('traveller1');
    renderLaterTemplates(document);
    await tick(800);
    expect((await status()).page).toBe('login');
    expect(document.querySelectorAll('.irctc-copilot-preferred')).toHaveLength(1); // highlight is fine
    expect(shim.classTileClicks).toEqual([]);
    expect(shim.dateCellClicks).toBe(0);
    expect(document.activeElement).toBe(signIn()); // focus not stolen by the train step
    // The user signs in: IRCTC hides the dialog (same route).
    setLiveLoginVisible(document, false);
    await tick(800);
    expect((await status()).page).toBe('trainList');
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(shim.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(document.activeElement).toBe(bookNow('12954'));
    expect(shim.bookNowClicks).toBe(0);
    // More churn and the dialog opening + closing again: budgets hold.
    setLiveLoginVisible(document, true);
    await tick(400);
    setLiveLoginVisible(document, false);
    await tick(800);
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(shim.dateCellClicks).toBe(1);
    expect(shim.bookNowClicks).toBe(0);
    expect(dialogClicks).toEqual([]);
    expect(submits).toBe(0);
  });

  it('dialog opening while availability loads: the date click waits for it, then happens once', async () => {
    start({ shim: { availabilityDelayMs: 400 } });
    await tick(350); // class tile clicked on load; availability still loading
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    setLiveLoginVisible(document, true);
    await tick(800);
    expect(shim.dateCellClicks).toBe(0);
    setLiveLoginVisible(document, false);
    await tick(800);
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(shim.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(document.activeElement).toBe(bookNow('12954'));
    expect(shim.bookNowClicks).toBe(0);
  });

  it('train preferences failed while locked: retried after the dialog closes', async () => {
    let locked = true;
    start({
      page: { rowsAfterMs: 0 },
      fill: (p) => (locked ? { ok: false, error: 'NOT_SET_UP' } : defaultFill(p)),
    });
    renderLaterTemplates(document);
    await tick(400);
    expect(shim.classTileClicks).toEqual([]);
    setLiveLoginVisible(document, true);
    await tick(400);
    locked = false; // the user unlocked the co-pilot and signed in
    setLiveLoginVisible(document, false);
    await tick(800);
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(shim.dateCellClicks).toBe(1);
  });

  it('a stray login dialog markup without a visible username is not a login page', async () => {
    mount(trainListPage() + liveLoginDialog({ visible: false }), '/nget/booking/train-list');
    shim = installFakePrimeng(document);
    chromeStub = createChromeStub({ settings: DEFAULT_SETTINGS_V2, fillData: defaultFill as never });
    app = startContentApp({ win: window, doc: document, chrome: chromeStub });
    await tick(400);
    expect(loginFetches()).toBe(0);
  });
});
