import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import {
  BREAKER_TOAST,
  createPopupDismisser,
  DECISION_TOAST,
  languageToast,
  SESSION_TOAST,
  type PopupDismisser,
  type PopupDismisserOptions,
} from '../../src/content/popup-dismisser';
import { canSafeClick, safeClick } from '../../src/autofill/safe-click';
import { classifyPopup, findPopups } from '../../src/autofill/selectors/popups';
import { createOverlay, type Overlay } from '../../src/content/ui/overlay';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import {
  languageDialog,
  mount,
  popupFixture,
  popupsPage,
  searchPage,
  stationChangeDialog,
  stationChangeTrainListPage,
  type PopupFixture,
} from '../fixtures/nget/pages';

const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));
let shim: Shim;
let overlay: Overlay;
let dismisser: PopupDismisser | null = null;
let logs: string[] = [];
let enabled = true;

function start(now?: () => number, extra: Partial<PopupDismisserOptions> = {}) {
  dismisser = createPopupDismisser({
    doc: document,
    overlay,
    enabled: () => enabled,
    log: (d) => logs.push(d),
    now,
    throttleMs: 10,
    ...extra,
  });
  dismisser.check();
  return dismisser;
}
const toastText = () =>
  Array.from(overlay.root?.querySelectorAll('.toast .msg') ?? []).map((m) => m.textContent);
const shown = (id: string) =>
  (document.querySelector(`[data-fx-dialog="${id}"]`) as HTMLElement).style.display !== 'none';

beforeEach(() => {
  shim = installFakePrimeng(document);
  overlay = createOverlay(document);
  logs = [];
  enabled = true;
});
afterEach(() => {
  dismisser?.dispose();
  dismisser = null;
  overlay.destroy();
  shim.dispose();
  document.body.innerHTML = '';
});

describe('pop-up classification', () => {
  it.each<[PopupFixture, string]>([
    ['info', 'informational'],
    ['ad', 'informational'],
    ['chat', 'informational'],
    ['yesno', 'decision'],
    ['proceed', 'decision'],
    ['fare', 'decision'],
    ['logout', 'decision'],
    ['nearby', 'decision'],
    ['session', 'session'],
  ])('%s → %s', (kind, expected) => {
    mount(`${searchPage()}${popupFixture(kind)}`);
    const popups = findPopups(document);
    expect(popups).toHaveLength(1);
    expect(classifyPopup(popups[0]).kind).toBe(expected);
  });

  it('the login dialog (inputs + captcha) is a form, never informational', () => {
    mount(searchPage({ loginVisible: true }));
    const popups = findPopups(document);
    expect(popups).toHaveLength(1);
    expect(classifyPopup(popups[0]).kind).toBe('form');
  });

  it('hidden pop-ups and non-fixed "popup"-named elements are not detected', () => {
    mount(
      `${searchPage()}<div class="popup-note">Note <button type="button">×</button></div>` +
        popupFixture('info').replace('<p-dialog', '<p-dialog style="display:none"'),
    );
    expect(findPopups(document)).toEqual([]);
  });
});

describe('pop-up dismisser', () => {
  it('dismisses an informational OK alert exactly once (no retry), logs only a category', async () => {
    mount(`${searchPage()}${popupFixture('info')}`);
    start();
    expect(shim.dialogClicks).toEqual({ info: 1 });
    expect(shown('info')).toBe(false);
    // shown again by the page (same instance): no second click
    (document.querySelector('[data-fx-dialog="info"]') as HTMLElement).style.display = '';
    await tick();
    expect(shim.dialogClicks).toEqual({ info: 1 });
    expect(dismisser!.dismissed).toBe(1);
    expect(logs).toEqual(['popup dialog: dismissed (informational) — buttons: Close, OK']);
    expect(logs.join(' ')).not.toMatch(/maintenance|online/i);
    expect(shim.commitClicks).toEqual([]);
  });

  it('closes an ad overlay via its × (never the ad link) and a chat widget via aria-label "Close chat"', async () => {
    mount(searchPage());
    let linkClicks = 0;
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a[href^="https"]')) linkClicks++;
    });
    start();
    document.body.insertAdjacentHTML('beforeend', popupFixture('ad'));
    await tick();
    document.body.insertAdjacentHTML('beforeend', popupFixture('chat'));
    await tick();
    expect(shim.dialogClicks).toEqual({ ad: 1, chat: 1 });
    expect(shown('ad')).toBe(false);
    expect(shown('chat')).toBe(false);
    expect(linkClicks).toBe(0);
    expect(logs).toEqual([
      'popup ad: dismissed (informational) — buttons: [icon], ×',
      'popup chat: dismissed (informational) — buttons: Close chat',
    ]);
  });

  it('Yes/No confirm: nothing clicked, one toast, focus moved to its first button', async () => {
    mount(`${searchPage()}${popupFixture('yesno')}`);
    start();
    await tick();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(shown('yesno')).toBe(true);
    expect(toastText()).toEqual([DECISION_TOAST]);
    expect(document.activeElement?.textContent).toBe('Yes');
    // the user closes it: the toast goes away
    (document.querySelector('[data-fx-dialog="yesno"]') as HTMLElement).style.display = 'none';
    await tick();
    expect(toastText()).toEqual([]);
  });

  it('does not steal focus from a control the user focused inside the dialog', () => {
    mount(`${searchPage()}${popupFixture('yesno')}`);
    const no = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'No')!;
    no.focus();
    start();
    expect(document.activeElement).toBe(no);
    expect(toastText()).toEqual([DECISION_TOAST]);
  });

  it.each<PopupFixture>(['proceed', 'fare', 'logout', 'nearby'])(
    '"%s" dialog (decision text, even with only OK) is never clicked',
    async (kind) => {
      mount(`${searchPage()}${popupFixture(kind)}`);
      start();
      await tick();
      expect(shim.dialogClicks).toEqual({});
      expect(toastText()).toEqual([DECISION_TOAST]);
      // safeClick itself refuses every control of a decision dialog
      for (const b of Array.from(document.querySelectorAll<HTMLElement>(`[data-fx-dialog="${kind}"] button`)))
        expect(safeClick(b, 'dismiss-popup'), b.textContent ?? '').toBe(false);
      expect(shim.dialogClicks).toEqual({});
    },
  );

  it('login dialog is left untouched (no click, no toast, captcha untouched)', async () => {
    mount(searchPage({ loginVisible: true }));
    start();
    await tick();
    expect(shim.commitClicks).toEqual([]);
    expect(toastText()).toEqual([]);
    for (const b of Array.from(document.querySelectorAll<HTMLElement>('app-login button')))
      expect(canSafeClick(b, 'dismiss-popup')).toBe(false);
    expect((document.getElementById('captcha') as HTMLInputElement).value).toBe('');
  });

  it('session-expired pop-up is not dismissed; tells the user to log in again', async () => {
    mount(`${searchPage()}${popupFixture('session')}`);
    start();
    await tick();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(shown('session')).toBe(true);
    expect(toastText()).toEqual([SESSION_TOAST]);
  });

  it('circuit breaker: at most 5 dismissals per minute, then a toast and nothing until reset (route change)', async () => {
    let t = 1_000_000;
    mount(searchPage());
    start(() => t);
    for (let i = 1; i <= 7; i++) {
      document.body.insertAdjacentHTML('beforeend', popupFixture('info', `info${i}`));
      await tick(40);
      t += 1000;
    }
    expect(Object.keys(shim.dialogClicks).sort()).toEqual(['info1', 'info2', 'info3', 'info4', 'info5']);
    expect(dismisser!.tripped).toBe(true);
    expect(toastText()).toEqual([BREAKER_TOAST]);
    expect(shown('info6')).toBe(true);
    // route change re-arms it
    dismisser!.reset();
    dismisser!.check();
    expect(shim.dialogClicks.info6).toBe(1);
    expect(shim.dialogClicks.info7).toBe(1);
  });

  it('setting off: nothing dismissed, no toasts; each pop-up is still logged once (settingOff)', async () => {
    enabled = false;
    mount(popupsPage());
    start();
    await tick();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(toastText()).toEqual([]);
    expect(logs).toEqual([
      'popup dialog: not touched (settingOff) — buttons: Close, OK',
      'popup dialog: not touched (settingOff) — buttons: Yes, No',
    ]);
  });

  it('logs every detected pop-up with category, reason and button labels only (no body text)', async () => {
    mount(`${searchPage({ loginVisible: true })}${popupFixture('yesno')}${popupFixture('session')}`);
    start();
    await tick();
    dismisser!.check();
    expect(logs).toEqual(
      expect.arrayContaining([
        'popup dialog: left to user (decision) — buttons: Yes, No',
        'popup dialog: left to user (session) — buttons: Close, OK',
        'popup dialog: not touched (form) — buttons: SIGN IN, Forgot Account Details?',
      ]),
    );
    expect(new Set(logs).size).toBe(logs.length); // each outcome once
    expect(logs.join(' ')).not.toMatch(/continue with the selected train|session has expired|captcha/i);
  });

  it('scans body-level PrimeNG overlays: .ui-confirmdialog (decision) and .ui-dialog with a titlebar ×', async () => {
    mount(searchPage());
    start();
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="ui-dialog ui-confirmdialog ui-widget" data-fx-dialog="uiconfirm">
         <div class="ui-dialog-titlebar"><span class="ui-dialog-title">Confirmation</span></div>
         <div class="ui-dialog-content">Do you want to book a return journey?</div>
         <div class="ui-dialog-footer"><button type="button">Yes</button><button type="button">No</button></div>
       </div>
       <div class="ui-dialog ui-widget" data-fx-dialog="uiinfo">
         <div class="ui-dialog-titlebar"><span class="ui-dialog-title">Information</span>
           <a class="ui-dialog-titlebar-close ui-corner-all" href="javascript:void(0)" role="button" data-closes><span class="pi pi-times"></span></a>
         </div>
         <div class="ui-dialog-content">IRCTC website will be under maintenance tonight.</div>
       </div>`,
    );
    await tick();
    expect(shim.dialogClicks).toEqual({ uiinfo: 1 });
    expect(shown('uiconfirm')).toBe(true);
    expect(logs).toEqual(
      expect.arrayContaining([
        'popup dialog: left to user (decision) — buttons: Yes, No',
        'popup dialog: dismissed (informational) — buttons: [icon]',
      ]),
    );
  });

  it('circuit breaker trips are logged per pop-up as budget', async () => {
    let t = 0;
    mount(searchPage());
    start(() => t);
    for (let i = 0; i < 6; i++) {
      document.body.insertAdjacentHTML('beforeend', popupFixture('info', `b${i}`));
      dismisser!.check();
      t += 10;
    }
    expect(logs.filter((l) => l.includes('(budget)'))).toEqual([
      'popup dialog: not touched (budget) — buttons: Close, OK',
    ]);
  });

  it('informational alert + confirm on one page: alert closed (1 click), confirm untouched (0), toast shown', async () => {
    mount(popupsPage());
    start();
    await tick();
    expect(shim.dialogClicks).toEqual({ info: 1 });
    expect(shown('yesno')).toBe(true);
    expect(toastText()).toEqual([DECISION_TOAST]);
  });
});

describe('language pop-up (settings.languageChoice)', () => {
  const buttons = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-fx-dialog="language"] button'));
  const byText = (t: string) => buttons().find((b) => b.textContent?.trim() === t)!;

  it('the LIVE structure is classified as language with exactly its two buttons', () => {
    mount(`${searchPage()}${languageDialog()}`);
    const info = classifyPopup(findPopups(document)[0]);
    expect(info.kind).toBe('language');
    expect(info.languages?.English.textContent).toBe('English');
    expect(info.languages?.Hindi.textContent).toBe('हिंदी');
  });

  it("'English' (default): presses English once (one form submit), never हिंदी; toast; logs labels only", async () => {
    mount(`${searchPage()}${languageDialog()}`);
    start(undefined, { languageChoice: () => 'English' });
    await tick();
    expect(shim.dialogButtonClicks).toEqual({ 'language:English': 1 });
    expect(shim.dialogSubmits).toEqual({ language: 1 });
    expect(shown('language')).toBe(false);
    expect(toastText()).toEqual([languageToast('English')]);
    expect(toastText()).toEqual(["Chose English on IRCTC's language pop-up."]);
    // shown again (same instance): no second click
    (document.querySelector('[data-fx-dialog="language"]') as HTMLElement).style.display = '';
    await tick();
    dismisser!.check();
    expect(shim.dialogButtonClicks).toEqual({ 'language:English': 1 });
    expect(logs).toEqual(['popup dialog: answered (language) — buttons: हिंदी, English']);
    expect(logs.join(' ')).not.toMatch(/Ravi|Welcome/);
    expect(shim.commitClicks).toEqual([]);
  });

  it("'Hindi': presses हिंदी once, never English", async () => {
    mount(`${searchPage()}${languageDialog()}`);
    start(undefined, { languageChoice: () => 'Hindi' });
    await tick();
    expect(shim.dialogButtonClicks).toEqual({ 'language:हिंदी': 1 });
    expect(toastText()).toEqual([languageToast('Hindi')]);
  });

  it("'off' (Ask me): no click, decision toast, focus on its first button", async () => {
    mount(`${searchPage()}${languageDialog()}`);
    start(undefined, { languageChoice: () => 'off' });
    await tick();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(shown('language')).toBe(true);
    expect(toastText()).toEqual([DECISION_TOAST]);
    expect(document.activeElement?.textContent).toBe('हिंदी');
  });

  it('works even when "close information pop-ups" is off (its own setting)', async () => {
    enabled = false;
    mount(`${searchPage()}${languageDialog()}`);
    start(undefined, { languageChoice: () => 'English' });
    await tick();
    expect(shim.dialogButtonClicks).toEqual({ 'language:English': 1 });
  });

  it('safeClick language-choice: only the two buttons of a visible language pop-up', () => {
    mount(`${searchPage()}${languageDialog()}`);
    expect(canSafeClick(byText('English'), 'language-choice')).toBe(true);
    expect(canSafeClick(byText('हिंदी'), 'language-choice')).toBe(true);
    // never for any other purpose (type=submit)
    expect(canSafeClick(byText('English'), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(byText('English'), 'accept-station-change', { bookNowAgeMs: 1 })).toBe(false);
    // never the search form's submit, never text inside the pop-up
    expect(canSafeClick(document.querySelector('.search_btn'), 'language-choice')).toBe(false);
    expect(canSafeClick(document.querySelector('[data-fx-dialog="language"] p'), 'language-choice')).toBe(
      false,
    );
    // hidden pop-up: refused
    (document.querySelector('[data-fx-dialog="language"]') as HTMLElement).style.display = 'none';
    expect(canSafeClick(byText('English'), 'language-choice')).toBe(false);
  });

  it.each([
    [
      'no language wording',
      (h: string) =>
        h.replace(
          /Please select your preferred language\.|कृपया अपनी पसंदीदा भाषा का चयन करें/g,
          'Please confirm.',
        ),
    ],
    [
      'a third button',
      (h: string) =>
        h.replace(
          '>English</button>',
          '>English</button><button class="btn btn-primary" type="submit" data-closes>Submit</button>',
        ),
    ],
    ['other labels', (h: string) => h.replace('>English</button>', '>OK</button>')],
  ])('a submit dialog with %s is a decision and is never clicked', async (_n, mutate) => {
    mount(`${searchPage()}${mutate(languageDialog())}`);
    start(undefined, { languageChoice: () => 'English' });
    await tick();
    dismisser!.check();
    expect(classifyPopup(findPopups(document)[0]).kind).toBe('decision');
    expect(shim.dialogClicks).toEqual({});
    expect(shim.dialogSubmits).toEqual({});
    expect(toastText()).toEqual([DECISION_TOAST]);
    for (const b of buttons()) expect(canSafeClick(b, 'language-choice'), b.textContent ?? '').toBe(false);
  });
});

describe('station-change confirmation (settings.acceptStationChange)', () => {
  const yes = () =>
    document.querySelector<HTMLElement>('[data-fx-dialog="station"] .ui-confirmdialog-acceptbutton')!;
  const no = () =>
    document.querySelector<HTMLElement>('[data-fx-dialog="station"] .ui-confirmdialog-rejectbutton')!;
  const bookNow = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Book Now' && !b.disabled,
    )!;
  /** The user presses Book Now (trusted via the injected isTrusted); the page then shows the confirm. */
  const userBookNow = async () => {
    bookNow().click();
    await tick(120);
  };

  it('the LIVE structure is classified as stationChange with its station codes', () => {
    mount(`${searchPage()}${stationChangeDialog()}`);
    const info = classifyPopup(findPopups(document)[0]);
    expect(info.kind).toBe('stationChange');
    expect(info.accept).toBe(yes());
    expect(info.stations).toEqual({
      searchedFrom: 'BKN',
      searchedTo: 'SBC',
      bookingFrom: 'BKN',
      bookingTo: 'YPR',
    });
  });

  it('setting off: no click; decision toast and focus as before', async () => {
    mount(stationChangeTrainListPage());
    start(undefined, { acceptStationChange: () => false, isTrusted: () => true });
    await userBookNow();
    dismisser!.check();
    expect(shown('station')).toBe(true);
    expect(shim.dialogClicks).toEqual({});
    expect(toastText()).toEqual([DECISION_TOAST]);
  });

  it('setting on + the user just pressed Book Now: Yes clicked once, No never; toast; log has codes only', async () => {
    mount(stationChangeTrainListPage());
    start(undefined, { acceptStationChange: () => true, isTrusted: () => true });
    await userBookNow();
    expect(shim.dialogButtonClicks).toEqual({ 'station:Yes': 1 });
    expect(shown('station')).toBe(false);
    expect(toastText()).toEqual(['Accepted booking to YPR instead of SBC (setting on).']);
    // the page shows it again (same instance): no second click
    (document.querySelector('[data-fx-dialog="station"]') as HTMLElement).style.display = '';
    await tick();
    dismisser!.check();
    expect(shim.dialogButtonClicks).toEqual({ 'station:Yes': 1 });
    expect(shim.dialogButtonClicks['station:No']).toBeUndefined();
    expect(shim.bookNowClicks).toBe(1); // the user's own press only
    expect(logs).toEqual([
      'popup dialog: answered (stationChange) — BKN→SBC to BKN→YPR — buttons: [icon], Yes, No',
    ]);
    expect(logs.join(' ')).not.toMatch(/BIKANER|continue/i);
  });

  it('setting on but no Book Now press by the user: no click (decision toast)', async () => {
    mount(`${stationChangeTrainListPage()}`);
    start(undefined, { acceptStationChange: () => true, isTrusted: () => true });
    (document.querySelector('[data-fx-dialog="station"]') as HTMLElement).style.display = '';
    await tick();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(toastText()).toEqual([DECISION_TOAST]);
    expect(logs).toEqual(['popup dialog: left to user (noBookNow) — buttons: [icon], Yes, No']);
  });

  it('setting on but the Book Now press was untrusted (synthetic) or more than 60 s ago: no click', async () => {
    mount(stationChangeTrainListPage());
    start(undefined, { acceptStationChange: () => true, isTrusted: () => false });
    await userBookNow();
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    dismisser!.dispose();
    document.body.innerHTML = '';
    let t = 1_000_000;
    mount(stationChangeTrainListPage());
    start(() => t, { acceptStationChange: () => true, isTrusted: () => true });
    bookNow().click(); // the page shows the confirm ~50 ms later; time moves on 61 s first
    t += 61_000;
    await tick(120);
    dismisser!.check();
    expect(shim.dialogClicks).toEqual({});
    expect(toastText()).toEqual([DECISION_TOAST]);
  });

  it.each([
    ['a different confirm message', 'Do you want to book a return journey?'],
    [
      'a fare change',
      'You searched trains from BKN to SBC but booking from BKN to YPR. The fare is ₹1,245. Continue?',
    ],
    [
      'cancellation wording',
      'You searched trains from BKN to SBC but booking from BKN to YPR. Cancel the ticket?',
    ],
  ])('%s with Yes/No: never clicked, even right after Book Now', async (_n, message) => {
    mount(stationChangeTrainListPage().replace(/You searched trains[^<]*/, message));
    start(undefined, { acceptStationChange: () => true, isTrusted: () => true });
    await userBookNow();
    dismisser!.check();
    expect(classifyPopup(findPopups(document)[0]).kind).toBe('decision');
    expect(shim.dialogClicks).toEqual({});
    expect(toastText()).toEqual([DECISION_TOAST]);
    expect(canSafeClick(yes(), 'accept-station-change', { bookNowAgeMs: 10 })).toBe(false);
  });

  it('safeClick accept-station-change: only Yes, only with a recent Book Now, only this dialog', () => {
    mount(`${searchPage()}${stationChangeDialog()}${popupFixture('yesno')}`);
    expect(canSafeClick(yes(), 'accept-station-change', { bookNowAgeMs: 5_000 })).toBe(true);
    expect(canSafeClick(yes(), 'accept-station-change')).toBe(false);
    expect(canSafeClick(yes(), 'accept-station-change', { bookNowAgeMs: 60_001 })).toBe(false);
    expect(canSafeClick(yes(), 'accept-station-change', { bookNowAgeMs: -1 })).toBe(false);
    expect(canSafeClick(no(), 'accept-station-change', { bookNowAgeMs: 5_000 })).toBe(false);
    expect(canSafeClick(yes(), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(yes(), 'language-choice')).toBe(false);
    const otherYes = document.querySelector('[data-fx-dialog="yesno"] .p-confirm-dialog-accept');
    expect(canSafeClick(otherYes, 'accept-station-change', { bookNowAgeMs: 5_000 })).toBe(false);
    // a "Yes" with the accept class outside any dialog
    document.body.insertAdjacentHTML(
      'beforeend',
      '<button type="button" class="ui-confirmdialog-acceptbutton" id="loose">Yes</button>',
    );
    expect(
      canSafeClick(document.getElementById('loose'), 'accept-station-change', { bookNowAgeMs: 5_000 }),
    ).toBe(false);
    // hidden: refused
    (document.querySelector('[data-fx-dialog="station"]') as HTMLElement).style.display = 'none';
    expect(canSafeClick(yes(), 'accept-station-change', { bookNowAgeMs: 5_000 })).toBe(false);
  });
});
