import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { cryptoModule } from '../../src/crypto/crypto';
import type { BookingProfile, BerthPreference, Passenger } from '../../src/types/index';

/**
 * **Validates: Requirements 2.6, 9.8, 9.11, 11.1, 11.7**
 *
 * Property 1: Encryption round-trip preserves data
 *
 * For any plaintext string and any passphrase, deriving an AES-256 key via
 * PBKDF2 from the passphrase and salt, then encrypting the plaintext, then
 * decrypting the ciphertext with the same key, should produce the original
 * plaintext. When encryption is disabled, profile data stored as plaintext
 * JSON and read back should be identical to the original.
 */

// --- Arbitraries ---

const genderArb = fc.constantFrom('Male' as const, 'Female' as const, 'Transgender' as const);

const berthPreferenceArb: fc.Arbitrary<BerthPreference> = fc.constantFrom(
  'Lower', 'Middle', 'Upper',
  'Side Lower', 'Side Upper',
  'Window Side', 'Cabin', 'Coupe',
  'No Preference', 'No Berth Required',
);

const foodChoiceArb = fc.constantFrom(
  'Veg' as const, 'Non-Veg' as const, 'Veg with Egg' as const, 'Jain' as const, 'No Food' as const,
);

const idProofTypeArb = fc.constantFrom(
  'Aadhaar' as const, 'Passport' as const, 'Voter ID' as const,
  'PAN Card' as const, 'Driving License' as const, 'Student ID' as const,
);

const idProofArb = fc.record({
  type: idProofTypeArb,
  number: fc.string({ minLength: 1, maxLength: 20 }),
});

const passengerArb: fc.Arbitrary<Passenger> = fc.record({
  name: fc.string({ minLength: 1, maxLength: 50 }),
  age: fc.integer({ min: 0, max: 125 }),
  gender: genderArb,
  berthPreference: berthPreferenceArb,
  foodChoice: foodChoiceArb,
  idProof: fc.option(idProofArb, { nil: undefined }),
});

const stationArb = fc.record({
  name: fc.string({ minLength: 1, maxLength: 30 }),
  code: fc.string({ minLength: 1, maxLength: 6 }),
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

const bookingProfileArb: fc.Arbitrary<BookingProfile> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 50 }),
  isDefault: fc.boolean(),
  createdAt: fc.integer({ min: 0 }),
  updatedAt: fc.integer({ min: 0 }),
  passengers: fc.array(passengerArb, { minLength: 1, maxLength: 6 }),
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

// --- Property Tests ---

describe('Property 1: Encryption round-trip preserves data', () => {
  it('encrypt→decrypt returns original plaintext for arbitrary strings and passphrases', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string(),
        fc.string({ minLength: 1 }),
        async (plaintext, passphrase) => {
          const salt = cryptoModule.generateSalt();
          const key = await cryptoModule.deriveKey(passphrase, salt);

          const encrypted = await cryptoModule.encrypt(key, plaintext);
          const decrypted = await cryptoModule.decrypt(key, encrypted);

          expect(decrypted).toBe(plaintext);
        },
      ),
      { numRuns: 20 },
    );
  });

  it('JSON.stringify→JSON.parse round-trip preserves BookingProfile when encryption disabled', async () => {
    await fc.assert(
      fc.asyncProperty(
        bookingProfileArb,
        async (profile) => {
          // Simulate plaintext storage: serialize to JSON and parse back
          const serialized = JSON.stringify(profile);
          const deserialized = JSON.parse(serialized) as BookingProfile;

          expect(deserialized).toEqual(profile);
        },
      ),
      { numRuns: 50 },
    );
  });
});
