import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { dropdownAdapter } from '../../src/autofill/dom/controls';
import { createExecutor, type Executor } from '../../src/autofill/executor';
import { buildPassengerPlan, buildPaymentPlan, buildSearchPlan } from '../../src/autofill/plans';
import {
  findInfantRows,
  findPassengerRows,
  hasInfantSection,
} from '../../src/autofill/selectors/passenger-rows';
import { createUserEditTracker, type UserEditTracker } from '../../src/autofill/user-edit-tracker';
import { resolveField } from '../../src/autofill/selectors/registry';
import type { FillData } from '../../src/types/messages';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import {
  IRCTC_DEST_STATIONS,
  IRCTC_ORIGIN_STATIONS,
  mount,
  passengerPage,
  paymentPage,
  searchPage,
} from '../fixtures/nget/pages';
import { JOURNEY, pax } from '../fixtures/passengers';

let shim: Shim;
let tracker: UserEditTracker;
let ex: Executor;
const highlighted = new Set<Element>();

/** Simulated user edit: jsdom can't create trusted events, so the tracker trusts a marker property. */
function userTypes(el: HTMLInputElement, value: string) {
  el.value = value;
  const e = new Event('input', { bubbles: true });
  (e as Event & { __user?: boolean }).__user = true;
  el.dispatchEvent(e);
}

beforeEach(() => {
  shim = installFakePrimeng(document);
  tracker = createUserEditTracker(document, {
    isTrusted: (e) => (e as Event & { __user?: boolean }).__user === true,
  });
  highlighted.clear();
  ex = createExecutor({
    doc: document,
    tracker,
    onFilled: (el) => highlighted.add(el),
    onUnfilled: (el) => highlighted.delete(el),
  });
});
afterEach(() => {
  ex.cancel();
  tracker.dispose();
  shim.dispose();
  document.body.innerHTML = '';
});

const today = new Date(2026, 11, 19);
const searchData = (over = {}): Extract<FillData, { page: 'search' }> => ({
  page: 'search',
  journey: { ...JOURNEY, departureDate: '24/12/2026', ...over },
  preferredTrains: [],
});
const val = (key: string, root: Document | Element = document) =>
  (resolveField(key, root)!.el as HTMLInputElement).value;

describe('executor — search page end-to-end', () => {
  it('fills from/to/class/quota/date, verifies, never clicks commit controls', async () => {
    mount(searchPage());
    const report = await ex.apply(buildSearchPlan(searchData(), { today }));
    expect(report.items.map((i) => [i.key, i.status])).toEqual([
      ['search.from', 'filled'],
      ['search.to', 'filled'],
      ['search.class', 'filled'],
      ['search.quota', 'filled'],
      ['search.date', 'filled'],
    ]);
    expect(val('search.from')).toContain('NDLS');
    expect(val('search.to')).toContain('MMCT');
    expect(document.querySelector('#journeyClass .p-dropdown-label')!.textContent).toBe('AC 3 Tier (3A)');
    expect(document.querySelector('#journeyQuota .p-dropdown-label')!.textContent).toBe('TATKAL');
    expect(val('search.date')).toBe('24/12/2026');
    expect(report.undoAvailable).toBe(true);
    expect(highlighted.size).toBe(5);
    expect(shim.commitClicks).toEqual([]);
  });

  it('preview reports same/fill without writing', async () => {
    mount(searchPage());
    const plan = buildSearchPlan(searchData(), { today });
    const before = val('search.from');
    const items = ex.preview(plan);
    expect(items.every((i) => i.action === 'fill')).toBe(true);
    expect(val('search.from')).toBe(before);
    await ex.apply(plan);
    expect(ex.preview(plan).map((i) => i.skipReason)).toEqual(['same', 'same', 'same', 'same', 'same']);
  });

  it('a second APPLY aborts the first (no interleaving)', async () => {
    mount(searchPage());
    const a = ex.apply(buildSearchPlan(searchData(), { today }));
    const b = ex.apply(
      buildSearchPlan(
        searchData({
          sourceStation: { name: 'DELHI', code: 'DLI' },
          destinationStation: { name: 'BANDRA TERMINUS', code: 'BDTS' },
        }),
        { today },
      ),
    );
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.items.some((i) => i.reason === 'aborted')).toBe(true);
    expect(rb.items.filter((i) => i.status === 'filled').map((i) => i.key)).toContain('search.to');
    expect(val('search.from')).toBe('DELHI - DLI');
    expect(val('search.to')).toBe('BANDRA TERMINUS - BDTS');
    expect(ex.busy).toBe(false);
  });

  it('CANCEL stops a running fill', async () => {
    mount(searchPage());
    const p = ex.apply(buildSearchPlan(searchData(), { today }));
    ex.cancel();
    const r = await p;
    expect(r.items.every((i) => i.status === 'skipped' && i.reason === 'aborted')).toBe(true);
  });

  it('undo restores previous values for fields the user has not edited since', async () => {
    mount(searchPage());
    const from = resolveField('search.from', document)!.el as HTMLInputElement;
    await ex.apply(buildSearchPlan(searchData(), { today }));
    userTypes(resolveField('search.date', document)!.el as HTMLInputElement, '25/12/2026');
    const r = await ex.undo();
    expect(from.value).toBe('');
    expect(document.querySelector('#journeyQuota .p-dropdown-label')!.textContent).toBe('GENERAL');
    expect(document.querySelector('#journeyClass .p-dropdown-label')!.textContent).toBe('All Classes');
    expect(val('search.date')).toBe('25/12/2026'); // user's edit kept
    expect(r.items.find((i) => i.key === 'search.date')).toMatchObject({
      status: 'skipped',
      reason: 'userEdited',
    });
    expect(highlighted.size).toBe(1);
    expect(ex.undoAvailable).toBe(false);
  });
});

describe('executor — passenger page', () => {
  const sixData = (): Extract<FillData, { page: 'passenger' }> => ({
    page: 'passenger',
    passengers: [
      pax(0, { name: 'Asha Rao', idProof: { type: 'Aadhaar', number: '123412341234' } }),
      pax(1, { name: 'Ravi Rao', berthPreference: 'Upper', foodChoice: 'Non-Veg' }),
      pax(2, { name: 'Mira Rao', berthPreference: 'No Preference', foodChoice: 'Jain' }),
      pax(3, { name: 'Kid Rao', age: 3, gender: 'Female' }),
      pax(4, { name: 'Dev Rao', berthPreference: 'Side Lower' }),
      pax(5, { name: 'Uma Rao', gender: 'Transgender' }),
    ],
    contact: { mobile: '9123456780', email: 'asha@example.in' },
    bookingOptions: { autoUpgradation: true, confirmBerthsOnly: true },
    paymentType: 'BHIM/UPI/USSD',
    quota: 'Tatkal',
  });

  it('6 passengers: adds rows via "+ Add Passenger", fills each row in place, infant berth, ID proof, fillIfEmpty contact', async () => {
    mount(
      passengerPage({ rows: 1, tatkal: true, mobileValue: '9999999999', emailField: true }),
      '/nget/booking/psgninput',
    );
    const report = await ex.apply(
      buildPassengerPlan(sixData(), { hasInfantSection: hasInfantSection(document) }),
    );
    const rows = findPassengerRows(document);
    expect(rows).toHaveLength(6);
    expect(report.items[0]).toMatchObject({ key: 'passenger.rows', status: 'filled' });
    const names = rows.map((r) => (resolveField('passenger.name', r)!.el as HTMLInputElement).value);
    expect(names).toEqual(['Asha Rao', 'Ravi Rao', 'Mira Rao', 'Kid Rao', 'Dev Rao', 'Uma Rao']);
    const sel = (key: string, i: number) => (resolveField(key, rows[i])!.el as HTMLSelectElement).value;
    expect(sel('passenger.gender', 5)).toBe('T');
    expect(sel('passenger.berth', 1)).toBe('UB');
    expect(sel('passenger.berth', 2)).toBe(''); // No Preference ⇒ untouched
    expect(sel('passenger.berth', 3)).toBe('NB'); // age 3, no infant section ⇒ No Berth Required
    expect(sel('passenger.food', 1)).toBe('N');
    expect(sel('passenger.food', 2)).toBe('J');
    expect(sel('passenger.idType', 0)).toBe('AADHAAR_ID');
    expect((resolveField('passenger.idNumber', rows[0])!.el as HTMLInputElement).value).toBe('123412341234');
    expect(report.items.find((i) => i.key === 'contact.mobile')).toMatchObject({
      status: 'skipped',
      reason: 'nonEmpty',
    });
    expect(val('contact.mobile')).toBe('9999999999');
    expect(val('contact.email')).toBe('asha@example.in');
    expect(report.items.find((i) => i.key === 'payment.type')?.status).toBe('filled');
    expect((document.querySelector('input[name="paymentType"][value="2"]') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(shim.commitClicks).toEqual([]);
  });

  it('booking-option checkboxes end up exactly as requested (not inverted), including when pre-checked', async () => {
    mount(passengerPage(), '/nget/booking/psgninput');
    (document.getElementById('confirmberths') as HTMLInputElement).checked = true;
    const data = { ...sixData(), passengers: [pax(0)] };
    await ex.apply(buildPassengerPlan(data));
    expect((document.getElementById('autoUpgradation') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('confirmberths') as HTMLInputElement).checked).toBe(true);
    await ex.apply(
      buildPassengerPlan({ ...data, bookingOptions: { autoUpgradation: false, confirmBerthsOnly: false } }),
    );
    expect((document.getElementById('autoUpgradation') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('confirmberths') as HTMLInputElement).checked).toBe(false);
  });

  it('never overwrites a field the user edited', async () => {
    mount(passengerPage({ rows: 2 }), '/nget/booking/psgninput');
    const rows = findPassengerRows(document);
    const name1 = resolveField('passenger.name', rows[1])!.el as HTMLInputElement;
    userTypes(name1, 'Typed By User');
    const report = await ex.apply(buildPassengerPlan({ ...sixData(), passengers: [pax(0), pax(1)] }));
    expect(name1.value).toBe('Typed By User');
    expect(report.items.find((i) => i.key === 'passenger[1].name')).toMatchObject({
      status: 'skipped',
      reason: 'userEdited',
    });
    expect(
      ex
        .preview(buildPassengerPlan({ ...sixData(), passengers: [pax(0), pax(1)] }))
        .find((i) => i.key === 'passenger[1].name')?.skipReason,
    ).toBe('userEdited');
  });

  it('infants go into the separate infant section via "+ Add Infant"', async () => {
    mount(passengerPage({ infantSection: true, noBerthOption: false }), '/nget/booking/psgninput');
    const data = {
      ...sixData(),
      passengers: [pax(0, { name: 'Asha Rao' }), pax(1, { name: 'Baby Rao', age: 1, gender: 'Female' })],
    };
    const report = await ex.apply(buildPassengerPlan(data, { hasInfantSection: hasInfantSection(document) }));
    expect(findPassengerRows(document)).toHaveLength(1);
    const infants = findInfantRows(document);
    expect(infants).toHaveLength(1);
    expect((resolveField('infant.name', infants[0])!.el as HTMLInputElement).value).toBe('Baby Rao');
    expect((resolveField('infant.age', infants[0])!.el as HTMLSelectElement).value).toBe('1');
    expect((resolveField('infant.gender', infants[0])!.el as HTMLSelectElement).value).toBe('F');
    expect(report.items.find((i) => i.key === 'infant.rows')?.status).toBe('filled');
    expect(shim.commitClicks).toEqual([]);
  });

  it('preview masks ID numbers and mobile', () => {
    mount(passengerPage({ rows: 1, tatkal: true }), '/nget/booking/psgninput');
    const items = ex.preview(buildPassengerPlan(sixData()));
    expect(items.find((i) => i.key === 'passenger[0].idNumber')?.display).toBe('••••••••1234');
    expect(items.find((i) => i.key === 'contact.mobile')?.display).toBe('••••••••80');
    expect(JSON.stringify(items)).not.toContain('123412341234');
    expect(JSON.stringify(items)).not.toContain('9123456780');
  });
});

describe('executor — payment page', () => {
  it("selects the category only (the payment option is the payment step's job, never the executor's)", async () => {
    mount(paymentPage(), '/nget/payment/bkgPaymentOptions');
    let clicks = 0;
    document.querySelectorAll('.bank-text').forEach((b) => b.addEventListener('click', () => clicks++));
    const r = await ex.apply(
      buildPaymentPlan({
        page: 'payment',
        payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'PhonePe' },
      }),
    );
    expect(r.items.map((i) => [i.key, i.status, i.reason])).toEqual([['payment.type', 'filled', undefined]]);
    expect([...highlighted].some((el) => el.textContent === 'PhonePe')).toBe(false);
    expect(clicks).toBe(0);
    expect(shim.commitClicks).toEqual([]);
  });
});

describe('executor — structured reasons', () => {
  it('live IRCTC search page (body panels, no aria-controls, origin panel lingering): To is filled', async () => {
    mount(
      searchPage({
        liveAutocomplete: true,
        stations: { origin: IRCTC_ORIGIN_STATIONS, destination: IRCTC_DEST_STATIONS },
      }),
    );
    const r = await ex.apply(
      buildSearchPlan(
        searchData({
          sourceStation: { name: 'KSR BENGALURU', code: 'SBC' },
          destinationStation: { name: 'YESVANTPUR JN', code: 'YPR' },
        }),
        { today },
      ),
    );
    expect(r.items.find((i) => i.key === 'search.to')).toEqual({
      key: 'search.to',
      label: 'To station',
      status: 'filled',
    });
    expect(val('search.from')).toBe('KSR BENGALURU - SBC (BENGALURU)');
    expect(val('search.to')).toBe('YESVANTPUR JN - YPR (BENGALURU)');
    expect(r.failed).toBe(0);
  });

  it('noMatch with a suggestion count when the station is not offered', async () => {
    mount(searchPage({ stations: { destination: ['BANDRA TERMINUS - BDTS'] } }));
    const r = await ex.apply(buildSearchPlan(searchData(), { today }));
    expect(r.items.find((i) => i.key === 'search.to')).toMatchObject({
      status: 'failed',
      reason: 'noMatch',
      detail: 'wanted MMCT, 1 suggestions',
    });
  });

  it('verifyFailed carries a PII-free explanation (station code only)', async () => {
    mount(searchPage());
    // The page rewrites the picked value (e.g. a different station) right after our click.
    document.addEventListener('click', (e) => {
      const li = (e.target as Element).closest('li');
      if (li?.textContent?.includes('MMCT'))
        (resolveField('search.to', document)!.el as HTMLInputElement).value = 'BANDRA TERMINUS - BDTS';
    });
    const r = await ex.apply(buildSearchPlan(searchData(), { today }), ['search.to']);
    expect(r.items).toEqual([
      {
        key: 'search.to',
        label: 'To station',
        status: 'verifyFailed',
        reason: 'verifyFailed',
        detail: 'wanted MMCT, input shows "BDTS"',
      },
    ]);
  });

  it('a missing required field is failed / notFound; an adapter that throws is failed / unsupported', async () => {
    mount(searchPage());
    document.querySelector('p-autocomplete[formcontrolname="destination"]')!.remove();
    const spy = vi.spyOn(dropdownAdapter, 'write').mockRejectedValueOnce(new Error('boom'));
    const r = await ex.apply(buildSearchPlan(searchData(), { today }), ['search.to', 'search.class']);
    spy.mockRestore();
    expect(r.items.find((i) => i.key === 'search.to')).toMatchObject({
      status: 'failed',
      reason: 'notFound',
    });
    expect(r.items.find((i) => i.key === 'search.class')).toMatchObject({
      status: 'failed',
      reason: 'unsupported',
      detail: 'script error',
    });
  });

  it('rows that never appear: timeout with a row count', async () => {
    mount(passengerPage({ rows: 1 }), '/nget/booking/psgninput');
    document.querySelectorAll('a, span, div, button').forEach((el) => {
      if (/add passenger/i.test(el.textContent ?? '') && el.children.length === 0) el.remove();
    });
    const data: Extract<FillData, { page: 'passenger' }> = {
      page: 'passenger',
      passengers: [pax(0), pax(1)],
      contact: { mobile: '9123456780', email: 'a@b.in' },
      bookingOptions: { autoUpgradation: false, confirmBerthsOnly: false },
      quota: 'General',
    };
    const r = await ex.apply(buildPassengerPlan(data, { hasInfantSection: false }));
    expect(r.items[0]).toMatchObject({
      key: 'passenger.rows',
      status: 'failed',
      reason: 'timeout',
      detail: 'only 1 of 2 rows',
    });
  });
});
