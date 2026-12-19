import { describe, it, expect, afterEach } from 'vitest';
import {
  buildPageStructure,
  knownValuesFromFillData,
  STRUCTURE_MAX_CHARS,
} from '../../src/content/page-structure';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import type { FillData, Reply } from '../../src/types/messages';
import { DEFAULT_SETTINGS_V2, type DiagnosticsReport } from '../../src/types/model';
import { createChromeStub } from '../fixtures/chrome-stub';
import {
  IRCTC_DEST_STATIONS,
  livePassengerPage,
  livePaymentPage,
  mount,
  passengerPage,
  popupFixture,
  searchPage,
} from '../fixtures/nget/pages';
import { pax } from '../fixtures/passengers';

const PASSENGER: Extract<FillData, { page: 'passenger' }> = {
  page: 'passenger',
  passengers: [
    pax(0, { name: 'Asha Rao', idProof: { type: 'Aadhaar', number: '123412341234' } }),
    pax(1, { name: 'Ravi Kumar' }),
  ],
  contact: { mobile: '9123456780', email: 'asha@example.in' },
  bookingOptions: { autoUpgradation: true, confirmBerthsOnly: true },
  quota: 'Tatkal',
};

/** Type personal data into the page the way a user would have. */
function typeUserData() {
  const name = document.querySelector<HTMLInputElement>('[formcontrolname="passengerName"] input')!;
  name.value = 'Asha Rao';
  name.setAttribute('value', 'Asha Rao');
  document.querySelector<HTMLInputElement>('[formcontrolname="passengerAge"]')!.value = '47';
  const mob = document.querySelector<HTMLInputElement>('#mobileNumber')!;
  mob.value = '9123456780';
  mob.setAttribute('value', '9123456780');
  document.querySelector<HTMLSelectElement>('[formcontrolname="passengerGender"]')!.value = 'F';
  // NGET echoes the name in a static summary and a remove link
  const p = document.createElement('p');
  p.className = 'summary';
  p.textContent = 'Ticket for Ravi Kumar, mobile +91 91234 56780, mail asha@example.in, PNR 4521837690';
  document.querySelector('app-passenger-input form')!.appendChild(p);
}

describe('page structure outline', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('lists formcontrolname / labels / roles and never input values or saved personal data', () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    typeUserData();
    const s = buildPageStructure(document, 'passenger', knownValuesFromFillData(PASSENGER));
    expect(s).toContain('# page: passenger');
    expect(s).toContain('app-passenger-input');
    expect(s).toContain('[formcontrolname="passengerName"]');
    expect(s).toContain('[formcontrolname="mobileNumber"]');
    expect(s).toContain('[formcontrolname="paymentType"]');
    expect(s).toContain('"Book only if confirm berths are allotted."');
    expect(s).toContain('"Pay through BHIM/UPI"');
    expect(s).toContain('[for="autoUpgradation"]');
    expect(s).toContain('span.prenext "+ Add Passenger"');
    expect(s).toMatch(/select\[formcontrolname="passengerGender"\] \(4 options\)/);
    expect(s).toContain('[REDACTED]');
    // no values, no saved names / phone / email / ID / PNR, no option texts
    for (const secret of [
      'Asha',
      'Ravi',
      'Kumar',
      '9123456780',
      '91234',
      '56780',
      'asha@example.in',
      '123412341234',
      '4521837690',
      'Male',
      'Female',
      '47',
    ])
      expect(s, secret).not.toContain(secret);
    expect(s.length).toBeLessThanOrEqual(STRUCTURE_MAX_CHARS);
  });

  it('without known values (vault locked) still redacts emails, phones, digit runs and the header greeting', () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    typeUserData();
    const s = buildPageStructure(document, 'passenger');
    for (const secret of ['9123456780', 'asha@example.in', '4521837690', '56780'])
      expect(s).not.toContain(secret);
    expect(s).not.toMatch(/\d{4,}/);
  });

  it('payment page: outline covers the category tiles and the gateway list', () => {
    mount(livePaymentPage(), '/nget/payment/bkgPaymentOptions');
    const s = buildPageStructure(document, 'payment');
    expect(s).toContain('div#pay-type.col-xs-12');
    expect(s).toContain('"BHIM/ UPI/ USSD"');
    expect(s).toContain('div.bank-text "PhonePe"');
    expect(s).not.toContain('Welcome');
  });

  it('is capped at 30 KB and marks truncation', () => {
    mount(
      passengerPage({ rows: 6, tatkal: true, infantSection: true, emailField: true }),
      '/nget/booking/psgninput',
    );
    const s = buildPageStructure(document, 'passenger', [], 2000);
    expect(s.length).toBeLessThanOrEqual(2000 + 20);
    expect(s.endsWith('… [truncated]')).toBe(true);
  });
});

const NO_FILL = {
  ...DEFAULT_SETTINGS_V2,
  fillOnLoad: { login: false, search: false, passenger: false, payment: false },
};

describe('GET_FIELD_DIAGNOSTICS', () => {
  let app: ContentApp | null = null;
  afterEach(() => {
    app?.teardown();
    app = null;
    document.body.innerHTML = '';
  });

  it('reports labelText strategies and a redacted structure (known values from passenger fill data)', async () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    typeUserData();
    const stub = createChromeStub({
      settings: NO_FILL,
      fillData: (page) =>
        (page === 'passenger'
          ? { ok: true, data: PASSENGER }
          : { ok: false, error: 'NOT_FOUND' }) as Reply<FillData>,
    });
    app = startContentApp({ win: window, doc: document, chrome: stub });
    const r = (await app.handle({ type: 'GET_FIELD_DIAGNOSTICS' })) as Reply<DiagnosticsReport>;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.page).toBe('passenger');
    expect(r.data.fields.find((f) => f.key === 'options.confirmBerthsOnly')).toEqual({
      key: 'options.confirmBerthsOnly',
      found: true,
      strategy: 'labelText',
    });
    expect(r.data.fields.find((f) => f.key === 'passenger[0].food')?.found).toBe(false);
    expect(r.data.structure).toContain('[formcontrolname="passengerName"]');
    expect(r.data.structure).not.toMatch(/Asha|Ravi|Kumar|9123456780|asha@example\.in/);
    // the login fill data (which carries the password) is never requested for diagnostics
    expect(stub.sent).not.toContainEqual(expect.objectContaining({ type: 'GET_FILL_DATA', page: 'login' }));
  });

  it('locked vault: structure still produced with pattern redaction', async () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    typeUserData();
    const stub = createChromeStub({
      settings: NO_FILL,
    });
    app = startContentApp({ win: window, doc: document, chrome: stub });
    const r = (await app.handle({ type: 'GET_FIELD_DIAGNOSTICS' })) as Reply<DiagnosticsReport>;
    expect(r.ok && r.data.structure).toBeTruthy();
    expect(r.ok && r.data.structure).not.toMatch(/9123456780|asha@example\.in/);
  });
});

describe('page structure: overlays appended to <body>', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });
  const overlaysOf = (s: string) => s.slice(s.indexOf('# overlays (appended to body)'));

  it('lists visible body-level dialogs, confirm dialogs and autocomplete panels (5 station items + count)', () => {
    mount(`${searchPage()}${popupFixture('info')}${popupFixture('yesno')}`);
    const panel = document.createElement('div');
    panel.className = 'ui-autocomplete-panel ui-widget';
    panel.innerHTML = `<ul role="listbox">${[
      ...IRCTC_DEST_STATIONS,
      'HEBBAL - HEB (BENGALURU)',
      'LOTTEGOLLAHALLI - LOGH (BENGALURU)',
    ]
      .map((t) => `<li class="ui-autocomplete-list-item" role="option">${t}</li>`)
      .join('')}</ul>`;
    document.body.appendChild(panel);
    const hidden = document.createElement('div');
    hidden.className = 'ui-dropdown-panel';
    hidden.style.display = 'none';
    hidden.innerHTML = '<ul><li class="ui-dropdown-item">GENERAL</li></ul>';
    document.body.appendChild(hidden);
    const s = buildPageStructure(document, 'search');
    const main = s.slice(0, s.indexOf('# overlays'));
    expect(main).not.toContain('Online services'); // the alert is outside the form root
    const o = overlaysOf(s);
    expect(o).toContain('# overlays (appended to body)');
    expect(o).toMatch(/p-dialog.*\(dialog\)/);
    expect(o).toContain('span.p-dialog-title "Alert"');
    expect(o).toMatch(/p-confirmdialog.*\(confirm dialog\)/);
    expect(o).toContain('button.p-confirm-dialog-accept[type="button"] "Yes"');
    expect(o).toContain(
      'div.ui-autocomplete-panel.ui-widget (autocomplete panel, 6 items: "YELAHANKA JN - YNK (BENGALURU)", "YESVANTPUR JN - YPR (BENGALURU)", "KSR BENGALURU - SBC (BENGALURU)", "BANASWADI - BAND (BENGALURU)", "HEBBAL - HEB (BENGALURU)")',
    );
    expect(o).not.toContain('LOTTEGOLLAHALLI'); // only the first 5 item texts
    expect(o).not.toContain('ui-dropdown-panel'); // hidden panels are not listed
  });

  it('fixed-position layers (z-index ≥ 1000, ≥ 100×50) and toasts with text are listed; small ones are not', () => {
    mount(`${searchPage()}
      <div id="ad-layer" class="promo" style="position:fixed;z-index:2000"><a href="https://ads.example.invalid">Offer</a></div>
      <div id="tiny" style="position:fixed;z-index:5000">x</div>
      <div id="low" style="position:fixed;z-index:10">low</div>
      <p-toast><div class="p-toast"><div class="p-toast-message">Mobile 9123456780 updated</div></div></p-toast>
      <p-toast><div class="p-toast"></div></p-toast>`);
    const size = (id: string, w: number, h: number) =>
      (document.getElementById(id)!.getBoundingClientRect = () =>
        ({ width: w, height: h, top: 0, left: 0, bottom: h, right: w, x: 0, y: 0 }) as DOMRect);
    size('ad-layer', 300, 250);
    size('tiny', 20, 20);
    size('low', 300, 250);
    const o = overlaysOf(buildPageStructure(document, 'search'));
    expect(o).toContain('div#ad-layer.promo (fixed layer)');
    expect(o).toContain('a "Offer"');
    expect(o).not.toContain('#tiny');
    expect(o).not.toContain('#low');
    expect(o).toMatch(/p-toast \(toast\)/);
    expect(o).toContain('"Mobile [REDACTED] updated"');
    expect(o.match(/\(toast\)/g)).toHaveLength(1); // the empty toast is skipped
  });

  it('a p-confirmdialog inside the app root is included when it shows content', () => {
    mount(searchPage());
    document
      .querySelector('app-jp-input form')!
      .insertAdjacentHTML('beforeend', popupFixture('yesno').replace('data-fx-dialog="yesno"', ''));
    const o = overlaysOf(buildPageStructure(document, 'search'));
    expect(o).toMatch(/p-confirmdialog.*\(confirm dialog\)/);
  });

  it('on the passenger page, non-station autocomplete items (saved passengers) are redacted', () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    const panel = document.createElement('div');
    panel.className = 'ui-autocomplete-panel';
    panel.innerHTML =
      '<ul><li class="ui-autocomplete-list-item">Meera Iyer</li><li class="ui-autocomplete-list-item">Sunil Das</li></ul>';
    document.body.appendChild(panel);
    const o = overlaysOf(buildPageStructure(document, 'passenger'));
    expect(o).toContain('(autocomplete panel, 2 items: "[REDACTED]", "[REDACTED]")');
    expect(o).not.toMatch(/Meera|Sunil/);
  });

  it('no overlays → no overlays section; our own UI is never listed', () => {
    mount(searchPage());
    const mine = document.createElement('irctc-copilot-root');
    mine.setAttribute('style', 'position:fixed;z-index:2147483647');
    document.body.appendChild(mine);
    expect(buildPageStructure(document, 'search')).not.toContain('# overlays');
  });
});
