import type { MigrationResult } from '../types/index';
import type { StorageManager } from '../storage/storage-manager';

/** A function that transforms data from one schema version to the next. */
export type MigrationFn = (data: unknown) => unknown;

/** Registry of migrations: version → migration function (migrates from version to version+1). */
export const migrations: Map<number, MigrationFn> = new Map();

/** The current schema version the extension code expects. */
const CURRENT_VERSION = 1;

/** Storage key for the schema version number. */
const SCHEMA_VERSION_KEY = 'schemaVersion';

/** Prefix for migration backup keys. */
const BACKUP_KEY_PREFIX = 'migration_backup_';

/** Estimated overhead bytes for a backup (conservative estimate for key + metadata). */
const BACKUP_OVERHEAD_BYTES = 256;

export class SchemaMigrator {
  private storage: StorageManager;

  constructor(storage: StorageManager) {
    this.storage = storage;
  }

  /** Returns the schema version the current code expects. */
  getCurrentVersion(): number {
    return CURRENT_VERSION;
  }

  /** Returns the schema version stored in storage, defaulting to 0 if absent. */
  async getStoredVersion(): Promise<number> {
    const version = await this.storage.get<number>(SCHEMA_VERSION_KEY);
    return version ?? 0;
  }

  /** Returns true if the stored version is behind the current version. */
  async needsMigration(): Promise<boolean> {
    const stored = await this.getStoredVersion();
    return stored < this.getCurrentVersion();
  }

  /**
   * Runs all pending migrations sequentially from stored version to current version.
   * Creates a pre-migration backup when storage space allows.
   * Rolls back on failure if a backup was created.
   */
  async migrate(): Promise<MigrationResult> {
    const storedVersion = await this.getStoredVersion();
    const currentVersion = this.getCurrentVersion();

    if (storedVersion >= currentVersion) {
      return { success: true, migratedCount: 0, backupCreated: false, errors: [] };
    }

    // Collect all data for backup / migration
    const allData = await this.collectAllData();
    const backupKey = `${BACKUP_KEY_PREFIX}${storedVersion}`;
    let backupCreated = false;

    // Attempt pre-migration backup
    try {
      const dataJson = JSON.stringify(allData);
      const estimatedBytes = new TextEncoder().encode(dataJson).byteLength + BACKUP_OVERHEAD_BYTES;
      const hasSpace = await this.storage.checkQuota(estimatedBytes);

      if (hasSpace) {
        await this.storage.set(backupKey, allData);
        backupCreated = true;
      } else {
        console.warn(
          'Insufficient storage space for pre-migration backup. ' +
          'Migration will proceed without backup. Please export your data first.'
        );
      }
    } catch {
      console.warn('Failed to create pre-migration backup. Proceeding without backup.');
    }

    // Run migrations sequentially
    const errors: string[] = [];
    let migratedCount = 0;
    let data: unknown = allData;

    try {
      for (let v = storedVersion; v < currentVersion; v++) {
        const migrationFn = migrations.get(v);
        if (migrationFn) {
          data = migrationFn(data);
          migratedCount++;
        }
      }

      // Persist migrated data
      await this.persistMigratedData(data);
      await this.storage.set(SCHEMA_VERSION_KEY, currentVersion);

      return { success: true, migratedCount, backupCreated, errors };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      errors.push(errorMsg);

      // Rollback if backup exists
      if (backupCreated) {
        try {
          await this.rollback(backupKey);
          errors.push('Migration failed; rolled back to pre-migration backup.');
        } catch (rollbackErr) {
          const rbMsg = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
          errors.push(`Rollback also failed: ${rbMsg}`);
        }
      } else {
        errors.push('Migration failed; no backup available for rollback.');
      }

      return { success: false, migratedCount, backupCreated, errors };
    }
  }

  /** Restores data from a backup key and removes the backup afterwards. */
  async rollback(backupKey: string): Promise<void> {
    const backup = await this.storage.get<Record<string, unknown>>(backupKey);
    if (!backup) {
      throw new Error(`No backup found at key "${backupKey}"`);
    }

    await this.persistMigratedData(backup);
    await this.storage.remove(backupKey);
  }

  // --- Private helpers ---

  /** Collects all stored data into a single object for backup / migration input. */
  private async collectAllData(): Promise<Record<string, unknown>> {
    const keys = [
      'schemaVersion',
      'pbkdf2Salt',
      'encryptedProfiles',
      'plaintextProfiles',
      'defaultProfileId',
      'settings',
      'debugLog',
      'notificationHistory',
      'activeTabLock',
    ];

    const result: Record<string, unknown> = {};
    for (const key of keys) {
      const value = await this.storage.get(key);
      if (value !== null) {
        result[key] = value;
      }
    }
    return result;
  }

  /** Persists a migrated data object back to storage key-by-key. */
  private async persistMigratedData(data: unknown): Promise<void> {
    if (typeof data !== 'object' || data === null) return;
    const record = data as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      await this.storage.set(key, value);
    }
  }
}
