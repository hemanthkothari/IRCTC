import { describe, expect, it } from 'vitest';
import {
  autoProfileName,
  isAutoName,
  newProfileDraft,
  validateProfile,
} from '../../src/popup/lib/validation';
import type { BookingProfileV2 } from '../../src/types/model';

function withJourney(patch: Partial<BookingProfileV2['journey']>, name = ''): BookingProfileV2 {
  const d = newProfileDraft();
  return { ...d, name, journey: { ...d.journey, ...patch } };
}

const NDLS = { code: 'NDLS', name: 'NEW DELHI' };
const MMCT = { code: 'MMCT', name: 'MUMBAI CENTRAL' };

describe('autoProfileName', () => {
  it('is empty until a station is chosen', () => {
    expect(autoProfileName(newProfileDraft())).toBe('');
  });

  it('uses route and class for General quota', () => {
    const p = withJourney({ sourceStation: NDLS, destinationStation: MMCT, preferredClass: '3A' });
    expect(autoProfileName(p)).toBe('NDLS → MMCT · 3A');
  });

  it('adds the quota when it is not General', () => {
    const p = withJourney({
      sourceStation: NDLS,
      destinationStation: MMCT,
      preferredClass: 'SL',
      preferredQuota: 'Tatkal',
    });
    expect(autoProfileName(p)).toBe('NDLS → MMCT · SL · Tatkal');
  });

  it('shows a placeholder for a missing end of the route', () => {
    expect(autoProfileName(withJourney({ sourceStation: NDLS }))).toBe('NDLS → ? · 3A');
  });

  it('never exceeds the 40-character name limit', () => {
    const p = withJourney({
      sourceStation: { code: 'ABCDE', name: '' },
      destinationStation: { code: 'VWXYZ', name: '' },
      preferredQuota: 'Physically Handicapped',
    });
    expect(autoProfileName(p).length).toBeLessThanOrEqual(40);
  });
});

describe('isAutoName', () => {
  it('treats empty and generated names as automatic', () => {
    const p = withJourney({ sourceStation: NDLS, destinationStation: MMCT });
    expect(isAutoName(p)).toBe(true);
    expect(isAutoName({ ...p, name: 'NDLS → MMCT · 3A' })).toBe(true);
  });

  it('treats a user-typed name as custom', () => {
    const p = withJourney({ sourceStation: NDLS, destinationStation: MMCT }, 'Home to Mumbai');
    expect(isAutoName(p)).toBe(false);
  });

  it('a generated name passes profile validation', () => {
    const p = withJourney({ sourceStation: NDLS, destinationStation: MMCT });
    const named = { ...p, name: autoProfileName(p), passengerIds: ['x'] };
    expect(validateProfile(named).name).toBeUndefined();
  });
});
