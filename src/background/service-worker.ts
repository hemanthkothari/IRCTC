// ============================================================
// Service Worker — Background script with injectable dependencies
// ============================================================

import type {
  ExtensionMessage,
  ExtensionResponse,
  ExtensionSettings,
  BookingProfile,
  EncryptedPayload,
} from '../types/index';

// --- Dependency interfaces for testability ---

export interface CryptoModuleDep {
  deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey>;
  generateSalt(): Uint8Array;
  encrypt(key: CryptoKey, plaintext: string): Promise<EncryptedPayload>;
  decrypt(key: CryptoKey, payload: EncryptedPayload): Promise<string>;
  exportKeyMaterial(key: CryptoKey): Promise<ArrayBuffer>;
  importKeyMaterial(rawKey: ArrayBuffer): Promise<CryptoKey>;
  encryptExport(data: string, exportPassword: string): Promise<unknown>;
  decryptExport(encrypted: unknown, exportPassword: string): Promise<string>;
  encryptAllProfiles(
    key: CryptoKey,
    profiles: Record<string, BookingProfile>,
  ): Promise<Record<string, EncryptedPayload>>;
  decryptAllProfiles(
    key: CryptoKey,
    profiles: Record<string, EncryptedPayload>,
  ): Promise<Record<string, BookingProfile>>;
}

export interface ProfileManagerDep {
  createProfile(profile: BookingProfile): Promise<void>;
  updateProfile(id: string, profile: BookingProfile): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  getProfile(id: string): Promise<BookingProfile>;
  listProfiles(): Promise<unknown[]>;
  setDefaultProfile(id: string): Promise<void>;
  getDefaultProfile(): Promise<BookingProfile | null>;
  exportProfiles(): Promise<string>;
  importProfiles(json: string): Promise<{ imported: number; errors: unknown[] }>;
}

export interface StorageManagerDep {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  getUsage(): Promise<{ usedBytes: number; quotaBytes: number; percentUsed: number }>;
  checkQuota(estimatedBytes: number): Promise<boolean>;
}

export interface DebugLoggerDep {
  log(entry: { actionType: string; targetPage: string; outcome: string; details: string; durationMs?: number }): void;
  getEntries(): unknown[];
  exportAsJSON(): string;
  clear(): void;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
}

export interface SchemaMigratorDep {
  needsMigration(): Promise<boolean>;
  migrate(): Promise<{ success: boolean; migratedCount: number; backupCreated: boolean; errors: string[] }>;
}

export interface SessionStorageDep {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface ServiceWorkerDeps {
  crypto: CryptoModuleDep;
  profileManager: ProfileManagerDep;
  storage: StorageManagerDep;
  debugLogger: DebugLoggerDep;
  schemaMigrator: SchemaMigratorDep;
  sessionStorage: SessionStorageDep;
}

// --- Constants ---

const SESSION_KEY_MATERIAL = 'keyMaterial';
const SESSION_SALT = 'pbkdf2Salt';
const SETTINGS_KEY = 'settings';
const SALT_KEY = 'pbkdf2Salt';
const ENCRYPTED_PROFILES_KEY = 'encryptedProfiles';
const PLAINTEXT_PROFILES_KEY = 'plaintextProfiles';

// --- Default settings ---

export const DEFAULT_SETTINGS: ExtensionSettings = {
  encryptionEnabled: false,
  autoFillSearch: true,
  autoFillPassenger: true,
  autoFillPayment: true,
  notificationsEnabled: true,
  captchaAudioEnabled: true,
  debugLoggingEnabled: false,
  trainHighlighting: true,
  typingSpeedPreset: 'medium',
  interactionDelay: {
    keystrokeMin: 80,
    keystrokeMax: 180,
    fieldMin: 400,
    fieldMax: 800,
  },
  tatkalMode: {
    enabled: false,
    quotaType: 'Tatkal',
    classType: 'AC',
  },
};

// --- Service Worker Handler ---

export interface ServiceWorkerState {
  cryptoKey: CryptoKey | null;
}

export function createServiceWorkerHandler(deps: ServiceWorkerDeps) {
  const state: ServiceWorkerState = {
    cryptoKey: null,
  };

  /**
   * Attempt to restore key material from session storage on wake-up.
   */
  async function restoreKeyFromSession(): Promise<void> {
    try {
      const result = await deps.sessionStorage.get(SESSION_KEY_MATERIAL);
      const rawKeyArray = result[SESSION_KEY_MATERIAL] as number[] | undefined;
      if (rawKeyArray && Array.isArray(rawKeyArray)) {
        const rawKey = new Uint8Array(rawKeyArray).buffer;
        state.cryptoKey = await deps.crypto.importKeyMaterial(rawKey);
      }
    } catch {
      // No key material in session — user must re-enter passphrase
      state.cryptoKey = null;
    }
  }

  /**
   * Run schema migration if needed (called on extension update).
   */
  async function runMigrationIfNeeded(): Promise<void> {
    try {
      const needsMigration = await deps.schemaMigrator.needsMigration();
      if (needsMigration) {
        const result = await deps.schemaMigrator.migrate();
        deps.debugLogger.log({
          actionType: 'migration',
          targetPage: 'background',
          outcome: result.success ? 'success' : 'failure',
          details: `Migrated ${result.migratedCount} versions. Backup: ${result.backupCreated}. Errors: ${result.errors.join(', ') || 'none'}`,
        });
      }
    } catch (err) {
      deps.debugLogger.log({
        actionType: 'migration',
        targetPage: 'background',
        outcome: 'failure',
        details: `Migration check failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // --- Message handlers ---

  async function handleDeriveKey(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { passphrase } = payload as { passphrase: string };
      if (!passphrase) {
        return { success: false, error: 'Passphrase is required' };
      }

      // Get or generate salt
      let saltBase64 = await deps.storage.get<string>(SALT_KEY);
      let salt: Uint8Array;
      if (saltBase64) {
        const binary = atob(saltBase64);
        salt = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          salt[i] = binary.charCodeAt(i);
        }
      } else {
        salt = deps.crypto.generateSalt();
        // Store salt as base64
        let binary = '';
        for (let i = 0; i < salt.byteLength; i++) {
          binary += String.fromCharCode(salt[i]);
        }
        saltBase64 = btoa(binary);
        await deps.storage.set(SALT_KEY, saltBase64);
      }

      // Derive key
      const key = await deps.crypto.deriveKey(passphrase, salt);
      state.cryptoKey = key;

      // Export raw key material to session storage
      const rawKey = await deps.crypto.exportKeyMaterial(key);
      const rawKeyArray = Array.from(new Uint8Array(rawKey));
      await deps.sessionStorage.set({ [SESSION_KEY_MATERIAL]: rawKeyArray });

      deps.debugLogger.log({
        actionType: 'encryption',
        targetPage: 'background',
        outcome: 'success',
        details: 'Key derived and stored in session',
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleLock(): Promise<ExtensionResponse> {
    try {
      state.cryptoKey = null;
      await deps.sessionStorage.remove([SESSION_KEY_MATERIAL]);

      deps.debugLogger.log({
        actionType: 'lock',
        targetPage: 'background',
        outcome: 'success',
        details: 'Session key material cleared',
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleGetProfile(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { id } = payload as { id: string };
      const profile = await deps.profileManager.getProfile(id);
      return { success: true, data: profile };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleListProfiles(): Promise<ExtensionResponse> {
    try {
      const profiles = await deps.profileManager.listProfiles();
      return { success: true, data: profiles };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleSaveProfile(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { profile, isNew } = payload as { profile: BookingProfile; isNew?: boolean };
      if (isNew) {
        await deps.profileManager.createProfile(profile);
      } else {
        await deps.profileManager.updateProfile(profile.id, profile);
      }
      return { success: true };
    } catch (err: unknown) {
      // Include validation details in error message
      if (err && typeof err === 'object' && 'validationErrors' in err) {
        const ve = (err as { validationErrors: Array<{ field: string; message: string }> }).validationErrors;
        const details = ve.map((e) => `${e.field}: ${e.message}`).join('; ');
        return { success: false, error: `Validation failed: ${details}` };
      }
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleDeleteProfile(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { id } = payload as { id: string };
      await deps.profileManager.deleteProfile(id);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleSetDefaultProfile(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { id } = payload as { id: string };
      await deps.profileManager.setDefaultProfile(id);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleGetDefaultProfile(): Promise<ExtensionResponse> {
    try {
      const profile = await deps.profileManager.getDefaultProfile();
      return { success: true, data: profile };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleGetSettings(): Promise<ExtensionResponse<ExtensionSettings>> {
    try {
      const settings = await deps.storage.get<ExtensionSettings>(SETTINGS_KEY);
      return { success: true, data: settings ?? DEFAULT_SETTINGS };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleSaveSettings(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { settings } = payload as { settings: ExtensionSettings };
      const oldSettings = await deps.storage.get<ExtensionSettings>(SETTINGS_KEY);
      const wasEncrypted = oldSettings?.encryptionEnabled ?? false;
      const nowEncrypted = settings.encryptionEnabled;

      // Handle encryption toggle transitions
      if (!wasEncrypted && nowEncrypted) {
        // Toggling encryption ON: encrypt all plaintext profiles
        if (!state.cryptoKey) {
          return { success: false, error: 'Encryption key not available. Derive key first.' };
        }
        const plaintext = await deps.storage.get<Record<string, BookingProfile>>(PLAINTEXT_PROFILES_KEY);
        if (plaintext && Object.keys(plaintext).length > 0) {
          const encrypted = await deps.crypto.encryptAllProfiles(state.cryptoKey, plaintext);
          await deps.storage.set(ENCRYPTED_PROFILES_KEY, encrypted);
          await deps.storage.set(PLAINTEXT_PROFILES_KEY, {});
        }
        deps.debugLogger.log({
          actionType: 'encryption',
          targetPage: 'background',
          outcome: 'success',
          details: 'Encryption toggled ON — profiles encrypted',
        });
      } else if (wasEncrypted && !nowEncrypted) {
        // Toggling encryption OFF: decrypt all encrypted profiles
        if (!state.cryptoKey) {
          return { success: false, error: 'Encryption key not available. Unlock first.' };
        }
        const encrypted = await deps.storage.get<Record<string, EncryptedPayload>>(ENCRYPTED_PROFILES_KEY);
        if (encrypted && Object.keys(encrypted).length > 0) {
          const plaintext = await deps.crypto.decryptAllProfiles(state.cryptoKey, encrypted);
          await deps.storage.set(PLAINTEXT_PROFILES_KEY, plaintext);
          await deps.storage.set(ENCRYPTED_PROFILES_KEY, {});
        }
        // Clear key material since encryption is now off
        state.cryptoKey = null;
        await deps.sessionStorage.remove([SESSION_KEY_MATERIAL]);

        deps.debugLogger.log({
          actionType: 'encryption',
          targetPage: 'background',
          outcome: 'success',
          details: 'Encryption toggled OFF — profiles decrypted',
        });
      }

      await deps.storage.set(SETTINGS_KEY, settings);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleGetDebugLog(): Promise<ExtensionResponse> {
    try {
      const entries = deps.debugLogger.getEntries();
      return { success: true, data: entries };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleExportDebugLog(): Promise<ExtensionResponse<string>> {
    try {
      const json = deps.debugLogger.exportAsJSON();
      return { success: true, data: json };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleLogAction(payload: unknown): Promise<ExtensionResponse> {
    try {
      const entry = payload as {
        actionType: string;
        targetPage: string;
        outcome: string;
        details: string;
        durationMs?: number;
      };
      deps.debugLogger.log(entry);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleCheckStorage(): Promise<ExtensionResponse> {
    try {
      const usage = await deps.storage.getUsage();
      return { success: true, data: usage };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleExportProfiles(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { password } = (payload as { password?: string }) ?? {};
      const json = await deps.profileManager.exportProfiles();

      if (password) {
        const encrypted = await deps.crypto.encryptExport(json, password);
        return { success: true, data: encrypted };
      }

      return { success: true, data: JSON.parse(json) };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleImportProfiles(payload: unknown): Promise<ExtensionResponse> {
    try {
      const { data, password } = payload as { data: unknown; password?: string };
      let json: string;

      if (password) {
        json = await deps.crypto.decryptExport(data, password);
      } else {
        json = typeof data === 'string' ? data : JSON.stringify(data);
      }

      const result = await deps.profileManager.importProfiles(json);
      return { success: true, data: result };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleGetLockStatus(): Promise<ExtensionResponse> {
    return { success: true, data: { isUnlocked: state.cryptoKey !== null } };
  }

  // --- Main message handler ---

  async function handleMessage(message: ExtensionMessage): Promise<ExtensionResponse> {
    switch (message.type) {
      case 'DERIVE_KEY':
        return handleDeriveKey(message.payload);
      case 'LOCK':
        return handleLock();
      case 'GET_PROFILE':
        return handleGetProfile(message.payload);
      case 'LIST_PROFILES':
        return handleListProfiles();
      case 'SAVE_PROFILE':
        return handleSaveProfile(message.payload);
      case 'DELETE_PROFILE':
        return handleDeleteProfile(message.payload);
      case 'SET_DEFAULT_PROFILE':
        return handleSetDefaultProfile(message.payload);
      case 'GET_DEFAULT_PROFILE':
        return handleGetDefaultProfile();
      case 'GET_SETTINGS':
        return handleGetSettings();
      case 'SAVE_SETTINGS':
        return handleSaveSettings(message.payload);
      case 'GET_DEBUG_LOG':
        return handleGetDebugLog();
      case 'EXPORT_DEBUG_LOG':
        return handleExportDebugLog();
      case 'LOG_ACTION':
        return handleLogAction(message.payload);
      case 'CHECK_STORAGE':
        return handleCheckStorage();
      case 'EXPORT_PROFILES':
        return handleExportProfiles(message.payload);
      case 'IMPORT_PROFILES':
        return handleImportProfiles(message.payload);
      case 'GET_LOCK_STATUS':
        return handleGetLockStatus();
      default:
        return { success: false, error: `Unknown message type: ${(message as ExtensionMessage).type}` };
    }
  }

  return {
    handleMessage,
    restoreKeyFromSession,
    runMigrationIfNeeded,
    /** Exposed for testing */
    getState: () => state,
  };
}
