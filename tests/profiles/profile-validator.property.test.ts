import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  validateProfile,
  validatePassenger,
  validateIDProof,
} from '../../src/profiles/profile-validator';
import type {
  BookingProfile,
  Passenger,
  BerthPreference,
  IDProof,
} from '../../src/types/index';

// --- Reusable Arbitraries (same pattern as crypto.property.test.ts) ---

const genderArb = fc.constantFrom('Male' as const, 'Female' as const, 'Transgender' as const);

const berthPreferenceArb: fc.Arbitrary<BerthPreference> = fc.constantFrom(
  'Lower', 'Middle', 'Upper',
  'Side Lower', 'Side Upper',
  'Window Side', 'Cabin', 'Coupe',
  'No Preference', 'No Berth Required',
);

const nonNoBerthPreferenceArb: fc.Arbitrary<BerthPreference> = fc.constantFrom(
  'Lower', 'Middle', 'Upper',
  'Side Lower', 'Side Upper',
  'Window Side', 'Cabin', 'Coupe',
  'No Preference',
);

const foodChoiceArb = fc.constantFrom(
  'Veg' as const, 'Non-Veg' as const, 'Veg with Egg' as const, 'Jain' as const, 'No Food' as const,
);

const idProofTypeArb = fc.constantFrom(
  'Aadhaar' as const, 'Passport' as const, 'Voter ID' as const,
  'PAN Card' as const, 'Driving License' as const, 'Student ID' as const,
);

const idProofArb: fc.Arbitrary<IDProof> = fc.record({
  type: idProofTypeArb,
  number: fc.string({ minLength: 1, maxLength: 20 }).filter(s => s.trim().length > 0),
});

const validPassengerArb: fc.Arbitrary<Passenger> = fc.record({
  name: fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
  age: fc.integer({ min: 5, max: 95 }),
  gender: genderArb,
  berthPreference: berthPreferenceArb,
  foodChoice: foodChoiceArb,
  idProof: fc.option(idProofArb, { nil: undefined }),
});

const stationArb = fc.record({
  name: fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
  code: fc.string({ minLength: 1, maxLength: 6 }).filter(s => s.trim().length > 0),
});

const trainClassArb = fc.constantFrom(
  '1A' as const, '2A' as const, '3A' as const, '3E' as const,
  'SL' as const, 'CC' as const, 'EC' as const, 'EV' as const,
  '2S' as const, 'FC' as const,
);

const quotaArb = fc.constantFrom(
  'General' as const, 'Tatkal' as const, 'Premium Tatkal' as const,
  'Ladies' as const, 'Lower Berth' as const, 'Senior Citizen' as const,
  'Physically Handicapped' as const, 'Defence' as const,
  'Foreign Tourist' as const, 'Duty Pass' as const,
);

const paymentMethodArb = fc.constantFrom(
  'UPI' as const, 'Net Banking' as const, 'Credit Card' as const,
  'Debit Card' as const, 'Wallet' as const,
);

/** Builds a complete valid BookingProfile arbitrary */
const validBookingProfileArb: fc.Arbitrary<BookingProfile> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
  isDefault: fc.boolean(),
  createdAt: fc.integer({ min: 0 }),
  updatedAt: fc.integer({ min: 0 }),
  passengers: fc.array(validPassengerArb, { minLength: 1, maxLength: 6 }),
  journey: fc.record({
    sourceStation: stationArb,
    destinationStation: stationArb,
    preferredClass: trainClassArb,
    preferredQuota: quotaArb,
  }),
  preferredTrains: fc.array(fc.string({ minLength: 1, maxLength: 10 }), { maxLength: 5 }),
  contact: fc.record({
    mobile: fc.string({ minLength: 10, maxLength: 15 }),
    email: fc.string({ minLength: 5, maxLength: 50 }),
  }),
  payment: fc.record({ method: paymentMethodArb }),
  irctcUsername: fc.option(fc.string({ minLength: 1, maxLength: 30 }), { nil: undefined }),
});

// ============================================================
// Property 2: Profile validation rejects incomplete profiles
// ============================================================

/**
 * **Validates: Requirements 1.3, 1.4, 1.5**
 *
 * Property 2: Profile validation rejects incomplete profiles
 *
 * Profiles missing a name or with no passengers must be rejected
 * (valid=false with at least one error). Complete valid profiles
 * must pass validation with no errors.
 */
describe('Property 2: Profile validation rejects incomplete profiles', () => {
  it('rejects profiles with missing name (empty or whitespace)', () => {
    fc.assert(
      fc.property(
        validBookingProfileArb,
        fc.constantFrom('', '   ', '\t', '\n'),
        (profile, badName) => {
          const incomplete = { ...profile, name: badName };
          const result = validateProfile(incomplete);
          expect(result.valid).toBe(false);
          expect(result.errors.length).toBeGreaterThan(0);
          expect(result.errors.some(e => e.field === 'name')).toBe(true);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('rejects profiles with empty passengers array', () => {
    fc.assert(
      fc.property(
        validBookingProfileArb,
        (profile) => {
          const incomplete = { ...profile, passengers: [] };
          const result = validateProfile(incomplete);
          expect(result.valid).toBe(false);
          expect(result.errors.length).toBeGreaterThan(0);
          expect(result.errors.some(e => e.field === 'passengers')).toBe(true);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('accepts complete valid profiles with no required-field errors', () => {
    fc.assert(
      fc.property(
        validBookingProfileArb,
        (profile) => {
          const result = validateProfile(profile);
          expect(result.valid).toBe(true);
          expect(result.errors).toHaveLength(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 3: Child passenger berth enforcement
// ============================================================

/**
 * **Validates: Requirements 1.10, 5.3**
 *
 * Property 3: Child passenger berth enforcement
 *
 * Passengers with age < 5 and a berth preference other than
 * "No Berth Required" must be rejected. Passengers with age >= 5
 * must be accepted with any berth preference.
 */
describe('Property 3: Child passenger berth enforcement', () => {
  it('rejects passengers under 5 with berth preference other than "No Berth Required"', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
        fc.integer({ min: 1, max: 4 }),
        genderArb,
        nonNoBerthPreferenceArb,
        foodChoiceArb,
        fc.nat({ max: 10 }),
        (name, age, gender, berth, food, index) => {
          const passenger: Passenger = {
            name,
            age,
            gender,
            berthPreference: berth,
            foodChoice: food,
          };
          const errors = validatePassenger(passenger, index);
          expect(errors.some(e => e.field === 'berthPreference')).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('accepts passengers aged >= 5 with any berth preference', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
        fc.integer({ min: 5, max: 95 }),
        genderArb,
        berthPreferenceArb,
        foodChoiceArb,
        fc.nat({ max: 10 }),
        (name, age, gender, berth, food, index) => {
          const passenger: Passenger = {
            name,
            age,
            gender,
            berthPreference: berth,
            foodChoice: food,
          };
          const errors = validatePassenger(passenger, index);
          expect(errors.some(e => e.field === 'berthPreference')).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 4: Tatkal mode requires ID proof for all passengers
// ============================================================

/**
 * **Validates: Requirements 7.9, 7.10**
 *
 * Property 4: Tatkal mode requires ID proof for all passengers
 *
 * When tatkalMode is true, passengers without idProof must produce
 * a warning/error. Passengers with complete idProof (type + number)
 * must produce no warnings in tatkal mode.
 */
describe('Property 4: Tatkal mode requires ID proof for all passengers', () => {
  it('produces errors when idProof is missing in tatkal mode', () => {
    fc.assert(
      fc.property(
        fc.constant(undefined),
        (_noIdProof) => {
          const errors = validateIDProof(undefined, true);
          expect(errors.length).toBeGreaterThan(0);
          expect(errors.some(e => e.field === 'idProof')).toBe(true);
        },
      ),
      { numRuns: 10 },
    );
  });

  it('produces errors when idProof has empty number in tatkal mode', () => {
    fc.assert(
      fc.property(
        idProofTypeArb,
        fc.constantFrom('', '   ', '\t'),
        (idType, emptyNumber) => {
          const errors = validateIDProof({ type: idType, number: emptyNumber }, true);
          expect(errors.length).toBeGreaterThan(0);
          expect(errors.some(e => e.field === 'idProof.number')).toBe(true);
        },
      ),
      { numRuns: 30 },
    );
  });

  it('produces no errors when idProof is complete in tatkal mode', () => {
    fc.assert(
      fc.property(
        idProofArb,
        (idProof) => {
          const errors = validateIDProof(idProof, true);
          expect(errors).toHaveLength(0);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('produces no errors when tatkal mode is disabled regardless of idProof', () => {
    fc.assert(
      fc.property(
        fc.option(idProofArb, { nil: undefined }),
        (idProof) => {
          const errors = validateIDProof(idProof, false);
          expect(errors).toHaveLength(0);
        },
      ),
      { numRuns: 50 },
    );
  });
});
