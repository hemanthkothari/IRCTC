import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import { ProfileManager } from '../../src/profiles/profile-manager';
import { StorageManager, type ChromeStorageBackend } from '../../src/storage/storage-manager';
import type {
  BookingProfile,
  BerthPreference,
  IDProof,
  Passenger,
} from '../../src/types/index';

// --- In-memory mock backend (same pattern as storage-manager.test.ts) ---

function createMockBackend(): ChromeStorageBackend & { _store: Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    _store: store,
    async get(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      const result: Record<string, unknown> = {};
      for (const k of keyArr) {
        if (k in store) result[k] = store[k];
      }
      return result;
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
    async remove(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      for (const k of keyArr) delete store[k];
    },
    async clear() {
      for (const k of Object.keys(store)) delete store[k];
    },
    async getBytesInUse(_keys?: string | string[] | null) {
      return new TextEncoder().encode(JSON.stringify(store)).byteLength;
    },
  };
}

// --- Reuse arbitraries from profile-validator.property.test.ts ---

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

const idProofArb: fc.Arbitrary<IDProof> = fc.record({
  type: idProofTypeArb,
  number: fc.string({ minLength: 1, maxLength: 20 }),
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

const validBookingProfileArb: fc.Arbitrary<BookingProfile> = fc.record({
  id: fc.uuid(),
  name: fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
  isDefault: fc.boolean(),
  autoFillEnabled: fc.constant(true),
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
  bookingOptions: fc.record({
    autoUpgradation: fc.constant(true),
    confirmBerthsOnly: fc.constant(false),
  }),
  irctcUsername: fc.option(fc.string({ minLength: 1, maxLength: 30 }), { nil: undefined }),
});


// ============================================================
// Property 5: Profile export/import round-trip preserves data
//             and excludes credentials
// ============================================================

/**
 * **Validates: Requirements 9.6, 9.7**
 *
 * Property 5: Profile export/import round-trip preserves data and excludes credentials
 *
 * For any BookingProfile, exporting to JSON and importing back should produce
 * a profile equal to the original in all fields except irctcUsername, which
 * should be absent from the exported data.
 */
describe('Property 5: Profile export/import round-trip preserves data and excludes credentials', () => {
  let manager: ProfileManager;
  let backend: ReturnType<typeof createMockBackend>;

  beforeEach(() => {
    backend = createMockBackend();
    const storage = new StorageManager(backend);
    manager = new ProfileManager(storage);
  });

  it('exported JSON does not contain irctcUsername', async () => {
    await fc.assert(
      fc.asyncProperty(
        validBookingProfileArb,
        async (profile) => {
          // Clear storage for each run
          await backend.clear();

          // Create the profile
          await manager.createProfile(profile);

          // Export
          const exported = await manager.exportProfiles();
          const parsed = JSON.parse(exported);

          // Verify irctcUsername is absent from exported data
          const exportedProfile = parsed[profile.id];
          expect(exportedProfile).toBeDefined();
          expect(exportedProfile).not.toHaveProperty('irctcUsername');
        },
      ),
      { numRuns: 30 },
    );
  });

  it('import after export preserves all fields except irctcUsername', async () => {
    await fc.assert(
      fc.asyncProperty(
        validBookingProfileArb,
        async (profile) => {
          // Clear storage for each run
          await backend.clear();

          // Create the profile
          await manager.createProfile(profile);

          // Export
          const exported = await manager.exportProfiles();

          // Clear storage and import
          await backend.clear();
          const result = await manager.importProfiles(exported);
          expect(result.imported).toBe(1);
          expect(result.errors).toHaveLength(0);

          // Retrieve imported profile
          const imported = await manager.getProfile(profile.id);

          // All fields except irctcUsername should match
          expect(imported.id).toBe(profile.id);
          expect(imported.name).toBe(profile.name);
          expect(imported.passengers).toEqual(profile.passengers);
          expect(imported.journey).toEqual(profile.journey);
          expect(imported.preferredTrains).toEqual(profile.preferredTrains);
          expect(imported.contact).toEqual(profile.contact);
          expect(imported.payment).toEqual(profile.payment);

          // irctcUsername should be absent (undefined) after round-trip
          expect(imported.irctcUsername).toBeUndefined();
        },
      ),
      { numRuns: 30 },
    );
  });
});
