import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SchemaMigrator, migrations } from '../../src/migration/schema-migrator';
import type { MigrationFn } from '../../src/migration/schema-migrator';
import { StorageManager, type ChromeStorageBackend } from '../../src/storage/storage-manager';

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

const sampleV0Data = {
  schemaVersion: 0,
  pbkdf2Salt: null,
  encryptedProfiles: {},
  plaintextProfiles: {
    'p1': {
      id: 'p1',
      name: 'Test Profile',
      isDefault: true,
      createdAt: 1000,
      updatedAt: 2000,
      passengers: [{ name: 'Alice', age: 30, gender: 'Female', berthPreference: 'Lower', foodChoice: 'Veg' }],
      journey: {
        sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
        destinationStation: { name: 'MUMBAI', code: 'CSTM' },
        preferredClass: '3A',
        preferredQuota: 'General',
      },
      preferredTrains: ['12301'],
      contact: { mobile: '9876543210', email: 'test@example.com' },
      payment: { method: 'UPI' },
    },
  },
  defaultProfileId: 'p1',
  settings: { encryptionEnabled: false },
  debugLog: [],
  notificationHistory: [],
};

describe('SchemaMigrator', () => {
  let backend: ReturnType<typeof createInMemoryBackend>;
  let storage: StorageManager;
  let migrator: SchemaMigrator;
  let originalMigrations: Map<number, MigrationFn>;

  beforeEach(() => {
    backend = createInMemoryBackend();
    storage = new StorageManager(backend, 10 * 1024 * 1024);
    migrator = new SchemaMigrator(storage);
    originalMigrations = new Map(migrations);
    migrations.clear();
  });

  afterEach(() => {
    migrations.clear();
    for (const [k, v] of originalMigrations) migrations.set(k, v);
  });

  describe('getCurrentVersion', () => {
    it('should return 1', () => {
      expect(migrator.getCurrentVersion()).toBe(1);
    });
  });

  describe('getStoredVersion', () => {
    it('should return 0 when no version is stored', async () => {
      expect(await migrator.getStoredVersion()).toBe(0);
    });

    it('should return the stored version', async () => {
      await storage.set('schemaVersion', 1);
      expect(await migrator.getStoredVersion()).toBe(1);
    });
  });

  describe('needsMigration', () => {
    it('should return true when stored version is behind', async () => {
      await storage.set('schemaVersion', 0);
      expect(await migrator.needsMigration()).toBe(true);
    });

    it('should return false when stored version matches current', async () => {
      await storage.set('schemaVersion', 1);
      expect(await migrator.needsMigration()).toBe(false);
    });

    it('should return true when no version is stored (defaults to 0)', async () => {
      expect(await migrator.needsMigration()).toBe(true);
    });
  });

  describe('migrate — with sufficient storage creates backup', () => {
    it('should create a backup before migrating', async () => {
      migrations.set(0, (data: unknown) => ({ ...(data as Record<string, unknown>), schemaVersion: 1 }));

      for (const [key, value] of Object.entries(sampleV0Data)) {
        await storage.set(key, value);
      }

      const result = await migrator.migrate();

      expect(result.success).toBe(true);
      expect(result.backupCreated).toBe(true);
      expect(result.migratedCount).toBe(1);
      expect(result.errors).toHaveLength(0);

      // Verify version updated
      expect(await storage.get('schemaVersion')).toBe(1);

      // Verify backup exists
      const backup = await storage.get<Record<string, unknown>>('migration_backup_0');
      expect(backup).toBeDefined();
      expect((backup as Record<string, unknown>).schemaVersion).toBe(0);
    });

    it('should preserve existing profile data after migration', async () => {
      migrations.set(0, (data: unknown) => ({ ...(data as Record<string, unknown>), schemaVersion: 1 }));

      for (const [key, value] of Object.entries(sampleV0Data)) {
        await storage.set(key, value);
      }

      await migrator.migrate();

      const profiles = await storage.get<Record<string, unknown>>('plaintextProfiles');
      expect(profiles).toEqual(sampleV0Data.plaintextProfiles);
    });
  });

  describe('migrate — failure with backup triggers rollback', () => {
    it('should rollback to backup when migration fails', async () => {
      migrations.set(0, () => {
        throw new Error('Migration exploded');
      });

      for (const [key, value] of Object.entries(sampleV0Data)) {
        await storage.set(key, value);
      }

      const result = await migrator.migrate();

      expect(result.success).toBe(false);
      expect(result.backupCreated).toBe(true);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('Migration exploded'))).toBe(true);
      expect(result.errors.some(e => e.includes('rolled back'))).toBe(true);

      // Verify data was restored to v0
      const version = await storage.get<number>('schemaVersion');
      expect(version).toBe(0);

      const profiles = await storage.get<Record<string, unknown>>('plaintextProfiles');
      expect(profiles).toEqual(sampleV0Data.plaintextProfiles);

      // Backup should be cleaned up after rollback
      const backup = await storage.get('migration_backup_0');
      expect(backup).toBeNull();
    });
  });

  describe('migrate — without sufficient storage skips backup with warning', () => {
    it('should skip backup and warn when storage is insufficient', async () => {
      // Use a tiny quota so backup check fails
      const tinyStorage = new StorageManager(backend, 50);
      const tinyMigrator = new SchemaMigrator(tinyStorage);

      migrations.set(0, (data: unknown) => ({ ...(data as Record<string, unknown>), schemaVersion: 1 }));

      for (const [key, value] of Object.entries(sampleV0Data)) {
        await tinyStorage.set(key, value);
      }

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const result = await tinyMigrator.migrate();

      expect(result.success).toBe(true);
      expect(result.backupCreated).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Insufficient storage space')
      );

      // Verify no backup was created
      const backup = await tinyStorage.get('migration_backup_0');
      expect(backup).toBeNull();

      warnSpy.mockRestore();
    });

    it('should not rollback when migration fails without backup', async () => {
      const tinyStorage = new StorageManager(backend, 50);
      const tinyMigrator = new SchemaMigrator(tinyStorage);

      migrations.set(0, () => {
        throw new Error('Migration failed');
      });

      for (const [key, value] of Object.entries(sampleV0Data)) {
        await tinyStorage.set(key, value);
      }

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const result = await tinyMigrator.migrate();

      expect(result.success).toBe(false);
      expect(result.backupCreated).toBe(false);
      expect(result.errors.some(e => e.includes('no backup available'))).toBe(true);

      warnSpy.mockRestore();
    });
  });

  describe('migrate — no migration needed', () => {
    it('should return success with zero migrations when already at current version', async () => {
      await storage.set('schemaVersion', 1);

      const result = await migrator.migrate();

      expect(result.success).toBe(true);
      expect(result.migratedCount).toBe(0);
      expect(result.backupCreated).toBe(false);
    });
  });

  describe('rollback', () => {
    it('should restore data from backup and remove the backup key', async () => {
      await storage.set('migration_backup_0', sampleV0Data);
      await storage.set('schemaVersion', 1);

      await migrator.rollback('migration_backup_0');

      const version = await storage.get<number>('schemaVersion');
      expect(version).toBe(0);

      const backup = await storage.get('migration_backup_0');
      expect(backup).toBeNull();
    });

    it('should throw when backup key does not exist', async () => {
      await expect(migrator.rollback('migration_backup_99')).rejects.toThrow(
        'No backup found'
      );
    });
  });
});
