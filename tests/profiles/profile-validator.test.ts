import { describe, it, expect } from 'vitest';
import {
  validateProfile,
  validatePassenger,
  validateStation,
  validateIDProof,
} from '../../src/profiles/profile-validator';
import type { BookingProfile, Passenger, Station, IDProof } from '../../src/types/index';

// --- Helpers ---

function makeValidPassenger(overrides: Partial<Passenger> = {}): Passenger {
  return {
    name: 'John Doe',
    age: 30,
    gender: 'Male',
    berthPreference: 'Lower',
    foodChoice: 'Veg',
    ...overrides,
  };
}

function makeValidProfile(overrides: Partial<BookingProfile> = {}): BookingProfile {
  return {
    id: 'test-id',
    name: 'My Profile',
    isDefault: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [makeValidPassenger()],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: [],
    contact: { mobile: '9876543210', email: 'test@example.com' },
    payment: { method: 'UPI' },
    ...overrides,
  };
}

// --- validateProfile ---

describe('validateProfile', () => {
  it('returns valid for a complete profile', () => {
    const result = validateProfile(makeValidProfile());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects profile with empty name', () => {
    const result = validateProfile(makeValidProfile({ name: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'name')).toBe(true);
  });

  it('rejects profile with whitespace-only name', () => {
    const result = validateProfile(makeValidProfile({ name: '   ' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'name')).toBe(true);
  });

  it('rejects profile with no passengers', () => {
    const result = validateProfile(makeValidProfile({ passengers: [] }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'passengers')).toBe(true);
  });

  it('rejects profile with more than 6 passengers', () => {
    const passengers = Array.from({ length: 7 }, () => makeValidPassenger());
    const result = validateProfile(makeValidProfile({ passengers }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Maximum 6'))).toBe(true);
  });

  it('accepts profile with exactly 6 passengers', () => {
    const passengers = Array.from({ length: 6 }, () => makeValidPassenger());
    const result = validateProfile(makeValidProfile({ passengers }));
    expect(result.valid).toBe(true);
  });

  it('propagates passenger validation errors', () => {
    const result = validateProfile(
      makeValidProfile({ passengers: [makeValidPassenger({ name: '' })] })
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.passengerIndex === 0 && e.field === 'name')).toBe(true);
  });

  it('accepts profile with empty source station (stations are optional)', () => {
    const profile = makeValidProfile();
    profile.journey.sourceStation = { name: '', code: 'NDLS' };
    const result = validateProfile(profile);
    expect(result.valid).toBe(true);
  });

  it('accepts profile with empty destination station (stations are optional)', () => {
    const profile = makeValidProfile();
    profile.journey.destinationStation = { name: 'MUMBAI', code: '' };
    const result = validateProfile(profile);
    expect(result.valid).toBe(true);
  });
});

// --- validatePassenger ---

describe('validatePassenger', () => {
  it('returns no errors for a valid passenger', () => {
    const errors = validatePassenger(makeValidPassenger(), 0);
    expect(errors).toHaveLength(0);
  });

  it('requires passenger name', () => {
    const errors = validatePassenger(makeValidPassenger({ name: '' }), 0);
    expect(errors.some(e => e.field === 'name')).toBe(true);
  });

  it('requires passenger gender', () => {
    const errors = validatePassenger(makeValidPassenger({ gender: '' as any }), 0);
    expect(errors.some(e => e.field === 'gender')).toBe(true);
  });

  it('rejects age below 0', () => {
    const errors = validatePassenger(makeValidPassenger({ age: -1 }), 0);
    expect(errors.some(e => e.field === 'age')).toBe(true);
  });

  it('rejects age above 125', () => {
    const errors = validatePassenger(makeValidPassenger({ age: 126 }), 0);
    expect(errors.some(e => e.field === 'age')).toBe(true);
  });

  it('rejects age 0 (minimum is 1)', () => {
    const errors = validatePassenger(
      makeValidPassenger({ age: 0, berthPreference: 'No Berth Required' }),
      0
    );
    expect(errors.some(e => e.field === 'age')).toBe(true);
  });

  it('rejects age 125 (maximum is 95)', () => {
    const errors = validatePassenger(makeValidPassenger({ age: 125 }), 0);
    expect(errors.some(e => e.field === 'age')).toBe(true);
  });

  it('rejects child under 5 without "No Berth Required"', () => {
    const errors = validatePassenger(
      makeValidPassenger({ age: 3, berthPreference: 'Lower' }),
      0
    );
    expect(errors.some(e => e.field === 'berthPreference')).toBe(true);
  });

  it('accepts child under 5 with "No Berth Required"', () => {
    const errors = validatePassenger(
      makeValidPassenger({ age: 3, berthPreference: 'No Berth Required' }),
      0
    );
    expect(errors).toHaveLength(0);
  });

  it('accepts any berth preference for age >= 5', () => {
    const errors = validatePassenger(
      makeValidPassenger({ age: 5, berthPreference: 'Upper' }),
      0
    );
    expect(errors).toHaveLength(0);
  });

  it('includes passengerIndex in errors', () => {
    const errors = validatePassenger(makeValidPassenger({ name: '' }), 2);
    expect(errors[0].passengerIndex).toBe(2);
  });
});

// --- validateStation ---

describe('validateStation', () => {
  it('returns no errors for a valid station', () => {
    const errors = validateStation({ name: 'NEW DELHI', code: 'NDLS' });
    expect(errors).toHaveLength(0);
  });

  it('requires station name', () => {
    const errors = validateStation({ name: '', code: 'NDLS' });
    expect(errors.some(e => e.field === 'name')).toBe(true);
  });

  it('requires station code', () => {
    const errors = validateStation({ name: 'NEW DELHI', code: '' });
    expect(errors.some(e => e.field === 'code')).toBe(true);
  });

  it('rejects whitespace-only name', () => {
    const errors = validateStation({ name: '   ', code: 'NDLS' });
    expect(errors.some(e => e.field === 'name')).toBe(true);
  });

  it('rejects whitespace-only code', () => {
    const errors = validateStation({ name: 'NEW DELHI', code: '   ' });
    expect(errors.some(e => e.field === 'code')).toBe(true);
  });
});

// --- validateIDProof ---

describe('validateIDProof', () => {
  it('returns no errors when tatkalMode is false and no ID proof', () => {
    const errors = validateIDProof(undefined, false);
    expect(errors).toHaveLength(0);
  });

  it('returns no errors when tatkalMode is false even with ID proof', () => {
    const errors = validateIDProof({ type: 'Aadhaar', number: '1234' }, false);
    expect(errors).toHaveLength(0);
  });

  it('requires ID proof when tatkalMode is true', () => {
    const errors = validateIDProof(undefined, true);
    expect(errors.some(e => e.field === 'idProof')).toBe(true);
  });

  it('requires ID type when tatkalMode is true', () => {
    const errors = validateIDProof({ type: '' as any, number: '1234' }, true);
    expect(errors.some(e => e.field === 'idProof.type')).toBe(true);
  });

  it('requires ID number when tatkalMode is true', () => {
    const errors = validateIDProof({ type: 'Aadhaar', number: '' }, true);
    expect(errors.some(e => e.field === 'idProof.number')).toBe(true);
  });

  it('accepts complete ID proof in tatkal mode', () => {
    const errors = validateIDProof({ type: 'Passport', number: 'AB1234567' }, true);
    expect(errors).toHaveLength(0);
  });
});
