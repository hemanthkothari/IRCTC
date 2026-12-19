// Payment page (live NGET structure): select the saved payment category AND payment option (gateway),
// then focus — never click — "Pay & Book". Asserts one click each, no click on Pay & Book / Back, the
// user's own choice wins, and the unknown-gateway / no-gateway / unverified paths.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import { canSafeClick, safeClick } from '../../src/autofill/safe-click';
import { findGatewayOption } from '../../src/autofill/plans/payment-match';
import {
  categoryName,
  findPayAndBook,
  isOptionSelected,
  paymentOptions,
  selectPaymentOption,
} from '../../src/content/payment-select';
import { NEXT_CLASS } from '../../src/content/ui/overlay';
import { DEFAULT_SETTINGS_V2, type BookingProfileV2, type FillReport } from '../../src/types/model';
import type { FillData, Reply } from '../../src/types/messages';
import { createChromeStub, type ChromeStub } from '../fixtures/chrome-stub';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import { installFakePayment, type FakePayment, type FakePaymentOptions } from '../fixtures/fake-payment';
import { liveBankPaymentPage, mount, type LivePayCategory } from '../fixtures/nget/pages';

const IPAY: LivePayCategory = 'IRCTC iPay (Credit Card/Debit Card/UPI)';
const UPI: LivePayCategory = 'BHIM/ UPI/ USSD';
const PATH = '/nget/payment/bkgPaymentOptions';
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
const SETTINGS = {
  ...DEFAULT_SETTINGS_V2,
  fillOnLoad: { login: false, search: false, passenger: false, payment: false },
};

let shim: Shim | null;
let pay: FakePayment | null;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;
let roots: ShadowRoot[];
let trusted = false;
const origAttach = Element.prototype.attachShadow;
const toastText = () => roots.map((r) => r.querySelector('.toast .msg')?.textContent ?? '').join('|');

function start(
  payment: BookingProfileV2['payment'],
  o: { active?: LivePayCategory | null; fake?: FakePaymentOptions; settings?: typeof SETTINGS } = {},
) {
  mount(liveBankPaymentPage({ active: o.active }), PATH);
  shim = installFakePrimeng(document);
  pay = installFakePayment(document, o.fake);
  const fill = (): Reply<FillData> => ({ ok: true, data: { page: 'payment', payment } });
  chromeStub = createChromeStub({ settings: o.settings ?? SETTINGS, fillData: fill as never });
  app = startContentApp({
    win: window,
    doc: document,
    chrome: chromeStub,
    tracker: { isTrusted: () => trusted },
  });
}

const applyFill = async () => {
  const r = (await chromeStub.dispatch({ type: 'APPLY_FILL' })) as Reply<FillReport>;
  if (!r.ok) throw new Error(`APPLY_FILL failed: ${JSON.stringify(r)}`);
  return r.data;
};
const item = (r: FillReport, key: string) => r.items.find((i) => i.key === key);
const option = (name: string) => paymentOptions(document).find((o) => o.textContent?.trim() === name) ?? null;
const button = (label: string) =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!;
const activeTile = () => document.querySelector('#pay-type .bank-type-active')?.textContent?.trim();

beforeEach(() => {
  shim = null;
  pay = null;
  trusted = false;
  roots = [];
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const r = origAttach.call(this, init);
    roots.push(r);
    return r;
  };
});
afterEach(() => {
  app?.teardown();
  app = null;
  shim?.dispose();
  pay?.dispose();
  Element.prototype.attachShadow = origAttach;
  document.body.innerHTML = '';
});

describe('payment page (live structure): category + payment option, focus Pay & Book', () => {
  it('selects BHIM/UPI and Paytm UPI with one click each; Pay & Book focused, never clicked', async () => {
    start({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' }, { active: IPAY });
    await tick(300);
    const r = await applyFill();
    expect(item(r, 'payment.type')?.status).toBe('filled');
    expect(item(r, 'payment.gateway')).toMatchObject({ status: 'filled' });
    expect(item(r, 'payment.gateway')?.reason).toBeUndefined();
    expect(activeTile()).toBe(UPI);
    expect(pay!.clicks[UPI]).toBe(1);
    expect(pay!.clicks['Paytm UPI']).toBe(1);
    expect(pay!.clicks['Amazon Pay']).toBeUndefined();
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
    expect(pay!.clicks['Back'] ?? 0).toBe(0);
    expect(isOptionSelected(option('Paytm UPI')!)).toBe(true);
    const payAndBook = button('Pay & Book');
    expect(document.activeElement).toBe(payAndBook);
    expect(payAndBook.classList.contains(NEXT_CLASS)).toBe(true);
    expect(toastText()).toContain(
      'Selected BHIM/UPI → Paytm UPI. Press Pay & Book, then approve in your UPI app.',
    );
    expect(shim!.commitClicks).toEqual([]);
  });

  it('an already-active category is not clicked again; synonyms find the option ("PAYTM")', async () => {
    start({ method: 'UPI', gateway: 'PAYTM' });
    await tick(300);
    const r = await applyFill();
    expect(item(r, 'payment.type')).toMatchObject({ status: 'skipped', reason: 'same' });
    expect(pay!.clicks[UPI]).toBeUndefined();
    expect(pay!.clicks['Paytm UPI']).toBe(1);
    expect(document.activeElement).toBe(button('Pay & Book'));
  });

  it('one option click per page visit: a second fill does not click again', async () => {
    start({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Amazon Pay' });
    await tick(300);
    await applyFill();
    const r2 = await applyFill();
    expect(pay!.clicks['Amazon Pay']).toBe(1);
    expect(item(r2, 'payment.gateway')?.status).toBe('skipped');
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
  });

  it('unknown gateway: no option click, toast, focus on the first option', async () => {
    start({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Freecharge' });
    await tick(300);
    const r = await applyFill();
    expect(item(r, 'payment.gateway')).toMatchObject({ status: 'skipped', reason: 'notFound' });
    expect(pay!.clicks['Paytm UPI']).toBeUndefined();
    expect(pay!.clicks['Amazon Pay']).toBeUndefined();
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
    expect(toastText()).toContain(
      "“Freecharge” isn't listed under BHIM/UPI. Pick a payment option, then press Pay & Book.",
    );
    expect(document.activeElement).toBe(option('Paytm UPI'));
  });

  it('no gateway saved: no option click; focus the first option and ask the user to pick', async () => {
    start({ method: 'UPI', paymentType: 'BHIM/UPI/USSD' }, { active: IPAY });
    await tick(300);
    const r = await applyFill();
    expect(pay!.clicks[UPI]).toBe(1);
    expect(item(r, 'payment.gateway')).toMatchObject({
      status: 'skipped',
      reason: 'unsupported',
      detail: 'no saved payment option',
    });
    expect(pay!.clicks['Paytm UPI']).toBeUndefined();
    expect(document.activeElement).toBe(option('Paytm UPI'));
    expect(toastText()).toContain('Pick a payment option, then press Pay & Book.');
  });

  it('no visible selected state after the click: reported as filled but unverified', async () => {
    start({ method: 'UPI', gateway: 'Paytm UPI' }, { fake: { selectedClass: null } });
    await tick(300);
    const r = await applyFill();
    expect(pay!.clicks['Paytm UPI']).toBe(1);
    expect(item(r, 'payment.gateway')).toMatchObject({ status: 'filled', reason: 'unverified' });
    expect(document.activeElement).toBe(button('Pay & Book'));
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
  });

  it('the saved option already selected: no click', async () => {
    start({ method: 'UPI', gateway: 'Paytm UPI' });
    await tick(300);
    option('Paytm UPI')!.closest('.link')!.classList.add('bank-text-active');
    const r = await applyFill();
    expect(item(r, 'payment.gateway')).toMatchObject({ status: 'skipped', reason: 'same' });
    expect(pay!.clicks['Paytm UPI']).toBeUndefined();
  });

  it('the user already picked an option: hands off (no click), Pay & Book focused', async () => {
    start({ method: 'UPI', gateway: 'Paytm UPI' });
    await tick(300);
    trusted = true;
    option('Amazon Pay')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    trusted = false;
    expect(pay!.clicks['Amazon Pay']).toBe(1);
    const r = await applyFill();
    expect(item(r, 'payment.gateway')).toMatchObject({ status: 'skipped', reason: 'userEdited' });
    expect(pay!.clicks['Paytm UPI']).toBeUndefined();
    expect(document.activeElement).toBe(button('Pay & Book'));
  });

  it('Net Banking selects Multiple Payment Service, then the bank by synonym (SBI)', async () => {
    start({ method: 'Net Banking', gateway: 'SBI' });
    await tick(300);
    const r = await applyFill();
    expect(activeTile()).toBe('Multiple Payment Service');
    expect(pay!.clicks['State Bank of India']).toBe(1);
    expect(item(r, 'payment.gateway')?.status).toBe('filled');
    expect(toastText()).toContain(
      'Selected Multiple Payment Service → State Bank of India. Press Pay & Book.',
    );
  });

  it('explicit paymentType IRCTC iPay selects the iPay category', async () => {
    start({ method: 'Credit Card', paymentType: 'IRCTC iPay', gateway: 'IRCTC iPay' });
    await tick(300);
    await applyFill();
    expect(activeTile()).toBe(IPAY);
    expect(pay!.clicks['IRCTC iPay']).toBe(1);
  });
});

describe('payment-option safeClick + helpers', () => {
  beforeEach(async () => {
    mount(liveBankPaymentPage(), PATH);
    pay = installFakePayment(document);
  });

  it('allows an option row in app-bank; refuses Pay & Book, Back, categories and rows outside app-bank', () => {
    const paytm = option('Paytm UPI')!;
    expect(canSafeClick(paytm, 'payment-option')).toBe(true);
    expect(canSafeClick(paytm.closest('.link'), 'payment-option')).toBe(true);
    expect(canSafeClick(button('Pay & Book'), 'payment-option')).toBe(false);
    expect(canSafeClick(button('Back'), 'payment-option')).toBe(false);
    expect(safeClick(button('Pay & Book'), 'payment-option')).toBe(false);
    expect(safeClick(button('Back'), 'payment-option')).toBe(false);
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
    expect(pay!.clicks['Back'] ?? 0).toBe(0);
    expect(canSafeClick(document.querySelector('#pay-type .bank-type'), 'payment-option')).toBe(false);
    const stray = document.createElement('div');
    stray.className = 'bank-text';
    stray.textContent = 'Paytm UPI';
    document.querySelector('app-payment')!.append(stray);
    expect(canSafeClick(stray, 'payment-option')).toBe(false);
    // an option row labelled like a commit control, or holding a button / link, is refused
    paytm.textContent = 'Pay & Book';
    expect(canSafeClick(paytm, 'payment-option')).toBe(false);
    const amazon = option('Amazon Pay')!;
    expect(canSafeClick(amazon, 'payment-option')).toBe(true);
    amazon.append(document.createElement('button'));
    expect(canSafeClick(amazon, 'payment-option')).toBe(false);
  });

  it('the radio purpose still never clicks an option row', () => {
    expect(canSafeClick(option('Paytm UPI'), 'radio')).toBe(false);
  });

  it('finds Pay & Book; short category names', () => {
    expect(findPayAndBook(document)?.textContent).toBe('Pay & Book');
    expect(categoryName(document.querySelector('.bank-type-active'))).toBe('BHIM/UPI');
    expect(categoryName(document.querySelector('#pay-type .bank-type'))).toBe('IRCTC iPay');
  });

  it('selectPaymentOption without an active category or option list gives up within the timeout', async () => {
    document.querySelector('.bank-type-active')!.classList.remove('bank-type-active');
    expect((await selectPaymentOption(document, 'Paytm UPI', { timeoutMs: 100 })).kind).toBe('no-category');
  });
});

describe('gateway name matching', () => {
  const labels = [
    'Paytm UPI',
    'Amazon Pay',
    'PhonePe',
    'Google Pay',
    'BHIM',
    'State Bank of India',
    'HDFC Bank',
  ];
  it.each([
    ['Paytm UPI', 'Paytm UPI'],
    ['paytm', 'Paytm UPI'],
    ['PAYTM', 'Paytm UPI'],
    ['AMAZON', 'Amazon Pay'],
    ['PHONEPE', 'PhonePe'],
    ['GPAY', 'Google Pay'],
    ['BHIM', 'BHIM'],
    ['SBI', 'State Bank of India'],
    ['hdfc', 'HDFC Bank'],
  ])('%s → %s', (saved, want) => {
    expect(labels[findGatewayOption(saved, labels)]).toBe(want);
  });
  it('unknown or empty → -1', () => {
    expect(findGatewayOption('Freecharge', labels)).toBe(-1);
    expect(findGatewayOption('', labels)).toBe(-1);
    expect(findGatewayOption(undefined, labels)).toBe(-1);
  });
});

describe('payment page fills on load (default fillOnLoad.payment = true)', () => {
  it('selects the category and saved option with no Fill click; Pay & Book focused, never clicked', async () => {
    start(
      { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' },
      { active: IPAY, settings: DEFAULT_SETTINGS_V2 },
    );
    await tick(2500);
    expect(activeTile()).toBe(UPI);
    expect(pay!.clicks[UPI]).toBe(1);
    expect(pay!.clicks['Paytm UPI']).toBe(1);
    expect(pay!.clicks['Pay & Book'] ?? 0).toBe(0);
    expect(pay!.clicks['Back'] ?? 0).toBe(0);
    expect(document.activeElement).toBe(button('Pay & Book'));
  });

  it('does nothing on load when fillOnLoad.payment is off', async () => {
    start({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' }, { active: IPAY });
    await tick(1500);
    expect(pay!.clicks[UPI] ?? 0).toBe(0);
    expect(pay!.clicks['Paytm UPI'] ?? 0).toBe(0);
  });
});
