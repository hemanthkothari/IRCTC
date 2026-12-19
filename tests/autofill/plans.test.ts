import { describe, it, expect } from 'vitest';
import { buildPlan, buildPassengerPlan, buildSearchPlan, buildPaymentPlan } from '../../src/autofill/plans';
import type { FillData } from '../../src/types/messages';
import { JOURNEY as journey, pax } from '../fixtures/passengers';

describe('plans (pure)', () => {
  it('login plan fills username and the vault password; preview masks the password', () => {
    const plan = buildPlan({ page: 'login', username: 'traveller1', password: 'S3cret!pw' })!;
    expect(plan.steps.map((s) => s.key)).toEqual(['login.username', 'login.password']);
    expect(plan.steps[0].display).not.toContain('traveller1');
    expect(plan.steps[1]).toMatchObject({ field: 'login.password', value: 'S3cret!pw', display: '••••••••' });
    expect(JSON.stringify(plan.steps.map((s) => s.display))).not.toContain('S3cret');
    // no stored password ⇒ username only (the user types the password)
    const noPw = buildPlan({ page: 'login', username: 'traveller1', password: null })!;
    expect(noPw.steps.map((s) => s.key)).toEqual(['login.username']);
  });

  it('search plan includes date only when saved and not in the past', () => {
    const today = new Date(2026, 11, 19);
    expect(
      buildSearchPlan({ page: 'search', journey, preferredTrains: [] }, { today }).steps.map((s) => s.key),
    ).toEqual(['search.from', 'search.to', 'search.class', 'search.quota']);
    const withDate = buildSearchPlan(
      { page: 'search', journey: { ...journey, departureDate: '24/12/2026' }, preferredTrains: [] },
      { today },
    );
    expect(withDate.steps.at(-1)).toMatchObject({ key: 'search.date', value: '24/12/2026' });
    const past = buildSearchPlan(
      { page: 'search', journey: { ...journey, departureDate: '01/12/2026' }, preferredTrains: [] },
      { today },
    );
    expect(past.steps.some((s) => s.key === 'search.date')).toBe(false);
    expect(withDate.steps.find((s) => s.key === 'search.quota')!.candidates).toContain('TATKAL');
  });

  it('passenger plan: caps at 6, masks IDs and mobile, contact fillIfEmpty', () => {
    const data: Extract<FillData, { page: 'passenger' }> = {
      page: 'passenger',
      passengers: Array.from({ length: 8 }, (_, i) =>
        pax(i, { idProof: { type: 'Aadhaar', number: '123412341234' } }),
      ),
      contact: { mobile: '9876543210', email: 'a@b.in' },
      bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
      quota: 'Tatkal',
    };
    const plan = buildPassengerPlan(data);
    expect(plan.prerequisites).toEqual([{ kind: 'ensurePassengerRows', count: 6 }]);
    expect(plan.steps.filter((s) => s.field === 'passenger.name')).toHaveLength(6);
    expect(plan.steps.find((s) => s.key === 'passenger[0].idNumber')!.display).toBe('••••••••1234');
    expect(plan.steps.find((s) => s.key === 'contact.mobile')).toMatchObject({
      policy: 'fillIfEmpty',
      display: '••••••••10',
    });
  });

  it('infants go to the infant section when present, else a normal row with No Berth Required', () => {
    const data: Extract<FillData, { page: 'passenger' }> = {
      page: 'passenger',
      passengers: [pax(0), pax(1, { age: 2, berthPreference: 'Upper' })],
      contact: { mobile: '', email: '' },
      bookingOptions: { autoUpgradation: false, confirmBerthsOnly: false },
      quota: 'General',
    };
    const withSection = buildPassengerPlan(data, { hasInfantSection: true });
    expect(withSection.prerequisites).toEqual([
      { kind: 'ensurePassengerRows', count: 1 },
      { kind: 'ensureInfantRows', count: 1 },
    ]);
    expect(withSection.steps.filter((s) => s.rowKind === 'infant').map((s) => s.key)).toEqual([
      'infant[0].name',
      'infant[0].age',
      'infant[0].gender',
    ]);
    const without = buildPassengerPlan(data, { hasInfantSection: false });
    expect(without.steps.find((s) => s.key === 'passenger[1].berth')).toMatchObject({
      value: 'No Berth Required',
      optional: true,
    });
  });

  it('payment plan selects a category; the payment option is left to the payment step', () => {
    const plan = buildPaymentPlan({
      page: 'payment',
      payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'PhonePe' },
    });
    expect(plan.steps.map((s) => s.field)).toEqual(['payment.category']);
    expect(plan.highlightAfter).toBeUndefined();
    for (const [paymentType, re] of [
      ['IRCTC iPay', /irctc/i],
      ['Multiple Payment Service', /multiple/i],
    ] as const) {
      const p = buildPaymentPlan({ page: 'payment', payment: { method: '', paymentType } });
      expect(p.steps[0].patterns?.some((x) => re.test(x.source))).toBe(true);
    }
  });

  it('trainList has no fill plan', () => {
    expect(buildPlan({ page: 'trainList', preferredTrains: ['12952'], preferredClass: '3A' })).toBeNull();
  });
});
