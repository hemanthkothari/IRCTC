// Live-like NGET markup (as reported from www.irctc.co.in): label-based fallbacks, robust "+ Add Passenger"
// detection, checkbox variants and payment-mode / category matching by visible text.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { createExecutor, type Executor } from '../../src/autofill/executor';
import { buildPassengerPlan, buildPaymentPlan } from '../../src/autofill/plans';
import { checkboxAdapter, readChecked } from '../../src/autofill/dom/controls/checkbox';
import { canSafeClick, safeClick } from '../../src/autofill/safe-click';
import { findAddLink, findPassengerRows } from '../../src/autofill/selectors/passenger-rows';
import { findCategoryTiles, resolveField } from '../../src/autofill/selectors/registry';
import { createUserEditTracker, type UserEditTracker } from '../../src/autofill/user-edit-tracker';
import type { FillData } from '../../src/types/messages';
import type { BookingProfileV2 } from '../../src/types/model';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import { livePassengerPage, livePaymentPage, mount, passengerPage } from '../fixtures/nget/pages';
import { pax } from '../fixtures/passengers';

let shim: Shim;
let tracker: UserEditTracker;
let ex: Executor;
const highlighted = new Set<Element>();

beforeEach(() => {
  shim = installFakePrimeng(document);
  tracker = createUserEditTracker(document, { isTrusted: () => false });
  highlighted.clear();
  ex = createExecutor({ doc: document, tracker, onFilled: (el) => highlighted.add(el) });
});
afterEach(() => {
  ex.cancel();
  tracker.dispose();
  shim.dispose();
  document.body.innerHTML = '';
});

const passengerData = (
  over: Partial<Extract<FillData, { page: 'passenger' }>> = {},
): Extract<FillData, { page: 'passenger' }> => ({
  page: 'passenger',
  passengers: [pax(0, { name: 'Asha Rao' }), pax(1, { name: 'Ravi Rao', berthPreference: 'Upper' })],
  contact: { mobile: '9123456780', email: 'asha@example.in' },
  bookingOptions: { autoUpgradation: true, confirmBerthsOnly: true },
  quota: 'General',
  ...over,
});

const wrap = (link: string) => `
<app-passenger-input><form>
  <app-passenger><input formcontrolname="passengerName"></app-passenger>
  <div class="add">${link}</div>
  <button type="submit">Continue</button>
</form></app-passenger-input>`;

describe('"+ Add Passenger" detection (markup variants)', () => {
  const variants: Array<[string, string, string]> = [
    ['<a> with an icon span', '<a><span class="fa fa-plus"></span> Add Passenger</a>', 'A'],
    ['bare span.prenext', '<span class="prenext">+ Add Passenger</span>', 'SPAN'],
    ['div[role=button]', '<div role="button">+Add Passenger</div>', 'DIV'],
    ['javascript: link with trailing space', '<a href="javascript:void(0)">+ Add Passenger </a>', 'A'],
    [
      'span inside <a>',
      '<a href="javascript:void(0)"><span class="prenext">+&nbsp;Add Passenger</span></a>',
      'A',
    ],
    ['li', '<ul><li>＋ Add Passenger</li></ul>', 'LI'],
  ];
  for (const [name, html, tag] of variants) {
    it(`finds and may click: ${name}`, () => {
      mount(wrap(html), '/nget/booking/psgninput');
      const link = findAddLink(document, 'passenger');
      expect(link?.tagName).toBe(tag);
      expect(canSafeClick(link, 'add-passenger')).toBe(true);
      expect(findAddLink(document, 'infant')).toBeNull();
    });
  }

  it('is found outside the form root too (page with a passenger form), but never commit-like controls', () => {
    mount(
      `${wrap('')}<div class="outside"><a href="javascript:void(0)">+ Add Passenger</a></div>`,
      '/nget/booking/psgninput',
    );
    const link = findAddLink(document, 'passenger');
    expect(link?.closest('.outside')).not.toBeNull();
    expect(canSafeClick(link, 'add-passenger')).toBe(true);
  });

  it('refuses submit buttons, navigating links, long texts, denylisted texts and label[for]', () => {
    mount(
      wrap(`
      <button type="submit" id="b1">+ Add Passenger</button>
      <a id="b2" href="/nget/elsewhere">+ Add Passenger</a>
      <span id="b3">Add passenger details and continue to the review page please</span>
      <span id="b4">+ Add Passenger &amp; Continue</span>
      <label id="b5" for="x">+ Add Passenger</label><input type="checkbox" id="x">
      <div id="b6">+ Add Passenger <input type="text"></div>`),
      '/nget/booking/psgninput',
    );
    for (const id of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'])
      expect(canSafeClick(document.getElementById(id), 'add-passenger'), id).toBe(false);
    expect(findAddLink(document, 'passenger')?.id).not.toBe('b3');
  });

  it('clicking a javascript: link runs page handlers but never follows the javascript: href', () => {
    mount(wrap('<a href="javascript:void(0)"><span class="prenext">+ Add Passenger</span></a>'));
    const a = document.querySelector('a')!;
    const seen: boolean[] = [];
    a.addEventListener('click', (e) => queueMicrotask(() => seen.push(e.defaultPrevented)));
    let handled = 0;
    a.addEventListener('click', () => handled++);
    expect(safeClick(findAddLink(document, 'passenger'), 'add-passenger')).toBe(true);
    expect(handled).toBe(1);
    // the guard is removed again afterwards
    a.dispatchEvent(new Event('click', { cancelable: true }));
    return Promise.resolve().then(() => expect(seen).toEqual([true, false]));
  });

  it('a container holding both links is neither', () => {
    mount(
      wrap('<div id="both"><a id="p">+ Add Passenger</a> <a id="i">+ Add Infant</a></div>'),
      '/nget/booking/psgninput',
    );
    expect(findAddLink(document, 'passenger')?.id).toBe('p');
    expect(findAddLink(document, 'infant')?.id).toBe('i');
    expect(canSafeClick(document.getElementById('both'), 'add-passenger')).toBe(false);
  });
});

describe('labelText strategy', () => {
  it('confirm berths with no formcontrolname / id is found by its text; food / email absent stay absent', () => {
    mount(livePassengerPage(), '/nget/booking/psgninput');
    const cnf = resolveField('options.confirmBerthsOnly', document);
    expect(cnf?.strategy).toBe('labelText');
    expect(cnf?.host.closest('.cnf-berths')).not.toBeNull();
    expect(resolveField('options.autoUpgradation', document)?.strategy).toBe('formcontrolname');
    const row = findPassengerRows(document)[0];
    expect(resolveField('passenger.food', row)).toBeNull();
    expect(resolveField('contact.email', document)).toBeNull();
  });

  it('text field / select next to a label; never another field’s control', () => {
    mount(
      `<form>
        <div><span>E-mail</span><input type="text" id="em"></div>
        <div><label>Nationality</label><select id="nat"><option>India</option></select></div>
        <div><span>Email ID</span><input type="text" formcontrolname="mobileNumber" id="mob"></div>
        <div class="r"><select id="idt"><option value="">ID Card Type</option><option value="P">Passport</option></select></div>
        <div><span>ID Card Number</span><input type="text" id="idn"></div>
      </form>`,
    );
    const email = resolveField('contact.email', document);
    expect(email?.strategy).toBe('labelText');
    expect(email?.el.id).toBe('em');
    expect(resolveField('passenger.nationality', document)?.el.id).toBe('nat');
    expect(resolveField('passenger.idType', document)).toMatchObject({ strategy: 'labelText' });
    expect(resolveField('passenger.idType', document)?.el.id).toBe('idt');
    expect(resolveField('passenger.idNumber', document)?.el.id).toBe('idn');
    document.getElementById('em')!.closest('div')!.remove();
    // the only remaining "Email" text sits next to the mobile field (claimed by contact.mobile)
    expect(resolveField('contact.email', document)).toBeNull();
  });

  it('ambiguous containers are not guessed', () => {
    mount(
      `<div><div><span>Book only if confirm berths are allotted</span></div>
        <input type="checkbox" id="a"><input type="checkbox" id="b"></div>`,
    );
    expect(resolveField('options.confirmBerthsOnly', document)).toBeNull();
  });
});

describe('checkbox adapter variants', () => {
  it('native checkbox hidden behind its label: clicks the label, verifies', async () => {
    mount(
      `<form><span><input type="checkbox" id="cb" formcontrolname="bookOnlyIfCnf" style="display:none">
        <label for="cb">Book only if confirm berths are allotted.</label></span></form>`,
    );
    const f = resolveField('options.confirmBerthsOnly', document)!;
    expect(readChecked(f)).toBe(false);
    expect(await checkboxAdapter.write(f, { value: true }, {})).toEqual({ ok: true });
    expect((document.getElementById('cb') as HTMLInputElement).checked).toBe(true);
    expect(checkboxAdapter.verify(f, { value: true })).toBe(true);
  });

  it('ARIA [role=checkbox] with aria-checked, found by its label text', async () => {
    mount(
      `<form><div class="opt"><div role="checkbox" aria-checked="false" id="ar" tabindex="0"></div>
        <span>Consider for auto upgradation</span></div></form>`,
    );
    const el = document.getElementById('ar')!;
    el.addEventListener('click', () =>
      el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true')),
    );
    const f = resolveField('options.autoUpgradation', document)!;
    expect(f.strategy).toBe('labelText');
    expect(await checkboxAdapter.write(f, { value: true }, {})).toEqual({ ok: true });
    expect(el.getAttribute('aria-checked')).toBe('true');
    expect(await checkboxAdapter.restore(f, false, {})).toBe(true);
    expect(el.getAttribute('aria-checked')).toBe('false');
  });

  it('p-checkbox: state from box + hidden input; clicks the visible box once', async () => {
    mount(livePassengerPage(), '/nget/booking/psgninput');
    const f = resolveField('options.confirmBerthsOnly', document)!;
    const box = f.host.querySelector('.p-checkbox-box')!;
    let clicks = 0;
    box.addEventListener('click', () => clicks++);
    expect(await checkboxAdapter.write(f, { value: true }, {})).toEqual({ ok: true });
    expect(clicks).toBe(1);
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(f.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
  });
});

describe('executor — live-like passenger page', () => {
  it('adds the 2nd row, fills 2 passengers, sets confirm berths via labelText, picks BHIM/UPI', async () => {
    mount(livePassengerPage({ rows: 1 }), '/nget/booking/psgninput');
    const report = await ex.apply(buildPassengerPlan(passengerData({ paymentMethod: 'UPI' })));
    const rows = findPassengerRows(document);
    expect(rows).toHaveLength(2);
    expect(report.items[0]).toMatchObject({ key: 'passenger.rows', status: 'filled' });
    expect(shim.addRowClicks).toBe(1);
    const names = rows.map((r) => (resolveField('passenger.name', r)!.el as HTMLInputElement).value);
    expect(names).toEqual(['Asha Rao', 'Ravi Rao']);
    expect((resolveField('passenger.berth', rows[1])!.el as HTMLSelectElement).value).toBe('UB');
    const item = (k: string) => report.items.find((i) => i.key === k);
    expect(item('options.confirmBerthsOnly')?.status).toBe('filled');
    expect(item('options.autoUpgradation')?.status).toBe('filled');
    expect(document.querySelector('.cnf-berths .p-checkbox-box')!.getAttribute('aria-checked')).toBe('true');
    expect(item('passenger[0].food')).toMatchObject({ status: 'skipped', reason: 'notFound' });
    expect(item('contact.email')).toMatchObject({ status: 'skipped', reason: 'notFound' });
    expect(item('payment.type')?.status).toBe('filled');
    expect(document.querySelector<HTMLInputElement>('input[name="paymentType"]:checked')?.value).toBe('2');
    expect(report.failed).toBe(0);
    expect(shim.commitClicks).toEqual([]);
  });

  it('non-UPI methods pick the combined "Credit & Debit cards / Net Banking / Wallets" radio, not the UPI_CC text', async () => {
    for (const [method, type] of [
      ['Net Banking', undefined],
      ['Credit Card', undefined],
      ['Wallet', undefined],
      ['UPI', 'Debit/Credit Card'],
    ] as Array<[BookingProfileV2['payment']['method'], BookingProfileV2['payment']['paymentType']]>) {
      mount(livePassengerPage({ rows: 2, payChecked: '2' }), '/nget/booking/psgninput');
      const r = await ex.apply(
        buildPassengerPlan(passengerData({ paymentType: type, paymentMethod: type ? undefined : method })),
      );
      expect(r.items.find((i) => i.key === 'payment.type')?.status, method).toBe('filled');
      expect(document.querySelector<HTMLInputElement>('input[name="paymentType"]:checked')?.value).toBe('3');
    }
    mount(livePassengerPage({ rows: 2, payChecked: '3' }), '/nget/booking/psgninput');
    const r = await ex.apply(buildPassengerPlan(passengerData({ paymentType: 'BHIM/UPI/USSD' })));
    expect(r.items.find((i) => i.key === 'payment.type')?.status).toBe('filled');
    expect(document.querySelector<HTMLInputElement>('input[name="paymentType"]:checked')?.value).toBe('2');
    expect(shim.commitClicks).toEqual([]);
  });

  it('the classic fixture still works with the new paths (no regressions)', async () => {
    mount(passengerPage({ rows: 1, emailField: true }), '/nget/booking/psgninput');
    const r = await ex.apply(buildPassengerPlan(passengerData({ paymentType: 'BHIM/UPI/USSD' })));
    expect(findPassengerRows(document)).toHaveLength(2);
    expect(r.failed).toBe(0);
    expect(resolveField('options.confirmBerthsOnly', document)?.strategy).toBe('formcontrolname');
    expect(shim.commitClicks).toEqual([]);
  });
});

describe('executor — live-like payment page (tiles found by text)', () => {
  const cases: Array<[Partial<BookingProfileV2['payment']>, string]> = [
    [{ method: 'UPI' }, 'BHIM/ UPI/ USSD'],
    [{ method: 'Net Banking' }, 'Net Banking'],
    [{ method: 'Credit Card' }, 'Payment Gateway / Credit Card / Debit Card'],
    [{ method: 'Debit Card' }, 'Payment Gateway / Credit Card / Debit Card'],
    [{ method: 'Wallet' }, 'Wallets / Cash Card'],
    [{ method: 'UPI', paymentType: 'International Cards' }, 'International Cards'],
    [{ method: 'Net Banking', paymentType: 'BHIM/UPI/USSD' }, 'BHIM/ UPI/ USSD'],
    [{ method: '', paymentType: 'Non Banking/Wallets' }, 'Wallets / Cash Card'],
    [{ method: '', paymentType: 'Debit/Credit Card' }, 'Payment Gateway / Credit Card / Debit Card'],
  ];
  for (const [pay, tile] of cases) {
    it(`${pay.paymentType ?? pay.method} → "${tile}"`, async () => {
      mount(livePaymentPage(), '/nget/payment/bkgPaymentOptions');
      const f = resolveField('payment.category', document);
      expect(f?.strategy).toBe('labelText');
      expect(f?.options).toHaveLength(6);
      let gatewayClicks = 0;
      document
        .querySelectorAll('.bank-text')
        .forEach((b) => b.addEventListener('click', () => gatewayClicks++));
      const r = await ex.apply(
        buildPaymentPlan({ page: 'payment', payment: { method: 'UPI', ...pay, gateway: 'PhonePe' } }),
      );
      expect(r.items.map((i) => [i.key, i.status, i.reason])).toEqual([
        ['payment.type', 'filled', undefined],
      ]);
      expect(shim.tileClicks).toEqual([tile]);
      expect(document.querySelector('[data-tile].active')?.textContent?.trim()).toBe(tile);
      expect(gatewayClicks).toBe(0);
      expect(shim.commitClicks).toEqual([]);
    });
  }

  it('reports a clear failure when no tile matches, and never clicks a gateway row', async () => {
    mount(
      `<app-payment-options><div id="pay-type"><div data-tile><span>Net Banking</span></div>
       <div data-tile class="bank-text"><span>BHIM UPI via Paytm</span></div></div></app-payment-options>`,
      '/nget/payment/bkgPaymentOptions',
    );
    const f = resolveField('payment.category', document)!;
    expect(f.options!.map((o) => o.textContent?.trim())).toEqual(['Net Banking']);
    expect(canSafeClick(document.querySelector('.bank-text'), 'radio')).toBe(false);
    const r = await ex.apply(buildPaymentPlan({ page: 'payment', payment: { method: 'UPI' } }));
    expect(r.items[0]).toMatchObject({ key: 'payment.type', status: 'failed', reason: 'noMatch' });
    expect(shim.tileClicks).toEqual([]);
  });

  it('tile groups and buttons are never tiles', () => {
    mount(
      `<app-payment-options><div id="pay-type">
        <div id="grp"><div data-tile>Net Banking</div><div data-tile>Wallets</div></div>
        <button type="button" id="btn">BHIM UPI</button>
        <div id="lnk"><a href="javascript:void(0)">Credit Card</a></div></div></app-payment-options>`,
    );
    const tiles = findCategoryTiles(document.querySelector('#pay-type')!);
    expect(tiles.map((t) => t.textContent)).toEqual(['Net Banking', 'Wallets']);
    for (const id of ['grp', 'btn', 'lnk'])
      expect(canSafeClick(document.getElementById(id), 'radio')).toBe(false);
  });
});
