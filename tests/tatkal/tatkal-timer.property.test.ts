// Feature: irctc-booking-extension, Property 8: Tatkal timer correctly computes time remaining

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  getOpeningTime,
  getTimeRemaining,
  isWindowOpen,
  getCurrentIST,
  IST_OFFSET_MS,
} from '../../src/tatkal/tatkal-timer';

// --- Helpers ---

/** Build a UTC Date for a given IST hour/minute on a specific day */
function makeUTCForIST(year: number, month: number, day: number, hourIST: number, minuteIST: number, secondIST: number = 0): Date {
  // Build IST time as UTC components, then subtract IST offset to get real UTC
  const istAsUTC = Date.UTC(year, month, day, hourIST, minuteIST, secondIST, 0);
  return new Date(istAsUTC - IST_OFFSET_MS);
}

// --- Arbitrary generators ---

const arbClassType = fc.constantFrom('AC' as const, 'NonAC' as const);
const arbQuotaType = fc.constantFrom('Tatkal' as const, 'PremiumTatkal' as const);

/** Generate a UTC timestamp that is before the opening time on a given day */
const arbBeforeOpening = (classType: 'AC' | 'NonAC') => {
  const openingHourIST = classType === 'AC' ? 10 : 11;
  return fc.record({
    year: fc.integer({ min: 2024, max: 2030 }),
    month: fc.integer({ min: 0, max: 11 }),
    day: fc.integer({ min: 1, max: 28 }),
    hourIST: fc.integer({ min: 0, max: openingHourIST - 1 }),
    minuteIST: fc.integer({ min: 0, max: 59 }),
  }).map(({ year, month, day, hourIST, minuteIST }) =>
    makeUTCForIST(year, month, day, hourIST, minuteIST)
  );
};

/** Generate a UTC timestamp that is at or after the opening time on a given day */
const arbAtOrAfterOpening = (classType: 'AC' | 'NonAC') => {
  const openingHourIST = classType === 'AC' ? 10 : 11;
  return fc.record({
    year: fc.integer({ min: 2024, max: 2030 }),
    month: fc.integer({ min: 0, max: 11 }),
    day: fc.integer({ min: 1, max: 28 }),
    hourIST: fc.integer({ min: openingHourIST, max: 23 }),
    minuteIST: fc.integer({ min: 0, max: 59 }),
  }).map(({ year, month, day, hourIST, minuteIST }) =>
    makeUTCForIST(year, month, day, hourIST, minuteIST)
  );
};

// ============================================================
// Property 8: Tatkal timer correctly computes time remaining
// **Validates: Requirements 7.5**
// ============================================================

describe('Property 8: Tatkal timer correctly computes time remaining', () => {
  it('getTimeRemaining is positive for timestamps before opening time (AC)', () => {
    fc.assert(
      fc.property(arbBeforeOpening('AC'), arbQuotaType, (now, quotaType) => {
        const remaining = getTimeRemaining('AC', quotaType, now);
        expect(remaining).toBeGreaterThan(0);
      }),
      { numRuns: 200 }
    );
  });

  it('getTimeRemaining is positive for timestamps before opening time (NonAC)', () => {
    fc.assert(
      fc.property(arbBeforeOpening('NonAC'), arbQuotaType, (now, quotaType) => {
        const remaining = getTimeRemaining('NonAC', quotaType, now);
        expect(remaining).toBeGreaterThan(0);
      }),
      { numRuns: 200 }
    );
  });

  it('getTimeRemaining ≤ 0 and isWindowOpen=true at/after opening time (AC)', () => {
    fc.assert(
      fc.property(arbAtOrAfterOpening('AC'), arbQuotaType, (now, quotaType) => {
        const remaining = getTimeRemaining('AC', quotaType, now);
        expect(remaining).toBeLessThanOrEqual(0);
        expect(isWindowOpen('AC', quotaType, now)).toBe(true);
      }),
      { numRuns: 200 }
    );
  });

  it('getTimeRemaining ≤ 0 and isWindowOpen=true at/after opening time (NonAC)', () => {
    fc.assert(
      fc.property(arbAtOrAfterOpening('NonAC'), arbQuotaType, (now, quotaType) => {
        const remaining = getTimeRemaining('NonAC', quotaType, now);
        expect(remaining).toBeLessThanOrEqual(0);
        expect(isWindowOpen('NonAC', quotaType, now)).toBe(true);
      }),
      { numRuns: 200 }
    );
  });

  it('getCurrentIST returns IST time (UTC + 5:30)', () => {
    const utcNow = new Date('2024-06-15T04:30:00.000Z'); // 10:00 AM IST
    const ist = getCurrentIST(utcNow);
    expect(ist.getUTCHours()).toBe(10);
    expect(ist.getUTCMinutes()).toBe(0);
  });

  it('opening time for AC is 10:00 AM IST, NonAC is 11:00 AM IST', () => {
    const utcNow = new Date('2024-06-15T00:00:00.000Z');

    const acOpening = getOpeningTime('AC', 'Tatkal', utcNow);
    // 10:00 AM IST = 04:30 UTC
    expect(acOpening.getUTCHours()).toBe(4);
    expect(acOpening.getUTCMinutes()).toBe(30);

    const nonAcOpening = getOpeningTime('NonAC', 'Tatkal', utcNow);
    // 11:00 AM IST = 05:30 UTC
    expect(nonAcOpening.getUTCHours()).toBe(5);
    expect(nonAcOpening.getUTCMinutes()).toBe(30);
  });

  it('Tatkal and PremiumTatkal share the same opening times', () => {
    const utcNow = new Date('2024-06-15T00:00:00.000Z');

    const tatkalAC = getOpeningTime('AC', 'Tatkal', utcNow);
    const premiumAC = getOpeningTime('AC', 'PremiumTatkal', utcNow);
    expect(tatkalAC.getTime()).toBe(premiumAC.getTime());

    const tatkalNonAC = getOpeningTime('NonAC', 'Tatkal', utcNow);
    const premiumNonAC = getOpeningTime('NonAC', 'PremiumTatkal', utcNow);
    expect(tatkalNonAC.getTime()).toBe(premiumNonAC.getTime());
  });
});
