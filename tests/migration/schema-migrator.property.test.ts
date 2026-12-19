import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { SchemaMigrator, migrations } from '../../src/migration/schema-migrator';
import type { MigrationFn } from '../../src/migration/schema-migrator';
import { StorageManager, type ChromeStorageBackend } from '../../src/storage/storage-manager';

/**
 * **Validates: Requirements 16.2, 16.6**
 *
 * Property 11: Schema migration preserves data validity
 *
 * For any valid StoredData at schema version N, applying the migration
 * function for version N → N+1 should produce valid StoredData at
 * version N+1. All existing profile fields should be preserved, and
 * any new required fields should be populated with defined default values.
 */

// --- Helpers ---

function createInMemoryBackend(): ChromeStorageBackend & { _store: Record<string, unknown> } {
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
    async set(items: Record<string, unknown>) { Object.assign(store, items); },
    async remove(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      for (const k of keyArr) delete store[k];
    },
    async clear() { for (const k of Object.keys(store)) delete store[k]; },
    async getBytesInUse() { return new TextEncoder().encode(JSON.stringify(store)).byteLength; },
  };
}

/** Arbitrary for a minimal valid StoredData at version 0 (pre-migration). */
const storedDataV0Arb = fc.record({
  schemaVersion: fc.constant(0),
  pbkdf2Salt: fc.oneof(fc.constant(null), fc.base64String({ minLength: 16, maxLength: 32 })),
  encryptedProfiles: fc.constant({}),
  plaintextProfiles: fc.dictionary(
    fc.uuid(),
    fc.record({
      id: fc.uuid(),
      name: fc.string({ minLength: 1, maxLength: 50 }),
      isDefault: fc.boolean(),
      createdAt: fc.nat(),
      updatedAt: fc.nat(),
      passengers: fc.array(
        fc.record({
          name: fc.string({ minLength: 1, maxLength: 30 }),
          age: fc.integer({ min: 0, max: 125 }),
          gender: fc.constantFrom('Male', 'Female', 'Transgender'),
          berthPreference: fc.constantFrom('Lower', 'Middle', 'Upper', 'No Preference'),
          foodChoice: fc.constantFrom('Veg', 'Non-Veg', 'No Food'),
        }),
        { minLength: 1, maxLength: 6 }
      ),
      journey: fc.record({
        sourceStation: fc.record({ name: fc.string({ minLength: 1 }), code: fc.string({ minLength: 1, maxLength: 5 }) }),
        destinationStation: fc.record({ name: fc.string({ minLength: 1 }), code: fc.string({ minLength: 1, maxLength: 5 }) }),
        preferredClass: fc.constantFrom('1A', '2A', '3A', 'SL', 'CC'),
        preferredQuota: fc.constantFrom('General', 'Tatkal'),
      }),
      preferredTrains: fc.array(fc.stringMatching(/^\d{5}$/), { maxLength: 5 }),
      contact: fc.record({ mobile: fc.string({ minLength: 10, maxLength: 10 }), email: fc.string({ minLength: 5 }) }),
      payment: fc.record({ method: fc.constantFrom('UPI', 'Net Banking', 'Credit Card') }),
    }),
    { minKeys: 0, maxKeys: 3 }
  ),
  defaultProfileId: fc.oneof(fc.constant(null), fc.uuid()),
  settings: fc.record({
    encryptionEnabled: fc.boolean(),
    autoFillSearch: fc.boolean(),
    autoFillPassenger: fc.boolean(),
    autoFillPayment: fc.boolean(),
    notificationsEnabled: fc.boolean(),
    captchaAudioEnabled: fc.boolean(),
    debugLoggingEnabled: fc.boolean(),
    trainHighlighting: fc.boolean(),
    typingSpeedPreset: fc.constantFrom('slow' as const, 'medium' as const, 'fast' as const),
    interactionDelay: fc.record({
      keystrokeMin: fc.integer({ min: 0, max: 300 }),
      keystrokeMax: fc.integer({ min: 0, max: 500 }),
      fieldMin: fc.integer({ min: 0, max: 1200 }),
      fieldMax: fc.integer({ min: 0, max: 2000 }),
    }),
    tatkalMode: fc.record({
      enabled: fc.boolean(),
      quotaType: fc.constantFrom('Tatkal' as const, 'Premium Tatkal' as const),
      classType: fc.constantFrom('AC' as const, 'NonAC' as const),
    }),
  }),
  debugLog: fc.constant([]),
  notificationHistory: fc.constant([]),
});

describe('Property 11: Schema migration preserves data validity', () => {
  it('migration from version 0 to 1 preserves all existing fields', async () => {
    // Register a test migration from v0 → v1 that adds a hypothetical field with a default
    const originalMigrations = new Map(migrations);

    const testMigration: MigrationFn = (data: unknown) => {
      const d = data as Record<string, unknown>;
      // Migration should preserve all existing data and bump version
      return { ...d, schemaVersion: 1 };
    };
    migrations.set(0, testMigration);

    try {
      await fc.assert(
        fc.asyncProperty(storedDataV0Arb, async (storedData) => {
          const backend = createInMemoryBackend();
          const storage = new StorageManager(backend, 10 * 1024 * 1024);

          // Seed storage with v0 data
          for (const [key, value] of Object.entries(storedData)) {
            await storage.set(key, value);
          }

          const migrator = new SchemaMigrator(storage);

          // Should need migration
          expect(await migrator.needsMigration()).toBe(true);

          const result = await migrator.migrate();
          expect(result.success).toBe(true);
          expect(result.migratedCount).toBe(1);

          // Verify version was updated
          const newVersion = await storage.get<number>('schemaVersion');
          expect(newVersion).toBe(1);

          // Verify existing profile data is preserved
          const profiles = await storage.get<Record<string, unknown>>('plaintextProfiles');
          expect(profiles).toEqual(storedData.plaintextProfiles);

          // Verify settings preserved
          const settings = await storage.get<unknown>('settings');
          expect(settings).toEqual(storedData.settings);

          // Verify defaultProfileId preserved
          const defaultId = await storage.get<string | null>('defaultProfileId');
          expect(defaultId).toEqual(storedData.defaultProfileId);
        }),
        { numRuns: 100 }
      );
    } finally {
      // Restore original migrations
      migrations.clear();
      for (const [k, v] of originalMigrations) migrations.set(k, v);
    }
  });

  it('migration populates new required fields with defaults', async () => {
    const originalMigrations = new Map(migrations);

    // Register a migration that adds a new required field with a default value
    const testMigration: MigrationFn = (data: unknown) => {
      const d = data as Record<string, unknown>;
      const settings = (d.settings ?? {}) as Record<string, unknown>;
      return {
        ...d,
        schemaVersion: 1,
        settings: {
          ...settings,
          newRequiredField: settings.newRequiredField ?? 'default_value',
        },
      };
    };
    migrations.set(0, testMigration);

    try {
      await fc.assert(
        fc.asyncProperty(storedDataV0Arb, async (storedData) => {
          const backend = createInMemoryBackend();
          const storage = new StorageManager(backend, 10 * 1024 * 1024);

          for (const [key, value] of Object.entries(storedData)) {
            await storage.set(key, value);
          }

          const migrator = new SchemaMigrator(storage);
          const result = await migrator.migrate();
          expect(result.success).toBe(true);

          // Verify new field has default value
          const settings = await storage.get<Record<string, unknown>>('settings');
          expect(settings).toBeDefined();
          expect((settings as Record<string, unknown>).newRequiredField).toBe('default_value');

          // Verify existing settings fields are preserved
          expect((settings as Record<string, unknown>).encryptionEnabled).toBe(
            storedData.settings.encryptionEnabled
          );
        }),
        { numRuns: 100 }
      );
    } finally {
      migrations.clear();
      for (const [k, v] of originalMigrations) migrations.set(k, v);
    }
  });
});
