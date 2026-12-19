import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createServiceWorkerHandler,
  type ServiceWorkerDeps,
  type CryptoModuleDep,
  type ProfileManagerDep,
  type StorageManagerDep,
  type DebugLoggerDep,
  type SchemaMigratorDep,
  type SessionStorageDep,
  DEFAULT_SETTINGS,
} from '../../src/background/service-worker';
import type { ExtensionMessage, BookingProfile, ExtensionSettings } from '../../src/types/index';

// --- Mock factories ---

function createMockCrypto(): CryptoModuleDep {
  const fakeKey = {} as CryptoKey;
  return {
    deriveKey: vi.fn().mockResolvedValue(fakeKey),
    generateSalt: vi.fn().mockReturnValue(new Uint8Array([1, 2, 3, 4])),
    encrypt: vi.fn().mockResolvedValue({ iv: 'iv', ciphertext: 'ct', tag: 'tag' }),
    decrypt: vi.fn().mockResolvedValue('decrypted'),
    exportKeyMaterial: vi.fn().mockResolvedValue(new Uint8Array([10, 20, 30]).buffer),
    importKeyMaterial: vi.fn().mockResolvedValue(fakeKey),
    encryptExport: vi.fn().mockResolvedValue({ encrypted: true }),
    decryptExport: vi.fn().mockResolvedValue('{"profile1":{}}'),
    encryptAllProfiles: vi.fn().mockResolvedValue({ p1: { iv: 'iv', ciphertext: 'ct', tag: 'tag' } }),
    decryptAllProfiles: vi.fn().mockResolvedValue({ p1: { id: 'p1', name: 'Test' } }),
  };
}

function createMockProfileManager(): ProfileManagerDep {
  return {
    createProfile: vi.fn().mockResolvedValue(undefined),
    updateProfile: vi.fn().mockResolvedValue(undefined),
    deleteProfile: vi.fn().mockResolvedValue(undefined),
    getProfile: vi.fn().mockResolvedValue({ id: 'p1', name: 'Test Profile' }),
    listProfiles: vi.fn().mockResolvedValue([]),
    setDefaultProfile: vi.fn().mockResolvedValue(undefined),
    getDefaultProfile: vi.fn().mockResolvedValue(null),
    exportProfiles: vi.fn().mockResolvedValue('{"p1":{}}'),
    importProfiles: vi.fn().mockResolvedValue({ imported: 1, errors: [] }),
  };
}

function createMockStorage(): StorageManagerDep {
  const store: Record<string, unknown> = {};
  return {
    get: vi.fn(async <T>(key: string): Promise<T | null> => (store[key] as T) ?? null),
    set: vi.fn(async (key: string, value: unknown) => { store[key] = value; }),
    getUsage: vi.fn().mockResolvedValue({ usedBytes: 1024, quotaBytes: 10485760, percentUsed: 0.01 }),
    checkQuota: vi.fn().mockResolvedValue(true),
  };
}

function createMockDebugLogger(): DebugLoggerDep {
  return {
    log: vi.fn(),
    getEntries: vi.fn().mockReturnValue([{ id: '1', timestamp: 1000, actionType: 'autofill', targetPage: 'search', outcome: 'success', details: 'test' }]),
    exportAsJSON: vi.fn().mockReturnValue('[{"id":"1"}]'),
    clear: vi.fn(),
    isEnabled: vi.fn().mockReturnValue(true),
    setEnabled: vi.fn(),
  };
}

function createMockSchemaMigrator(): SchemaMigratorDep {
  return {
    needsMigration: vi.fn().mockResolvedValue(false),
    migrate: vi.fn().mockResolvedValue({ success: true, migratedCount: 1, backupCreated: true, errors: [] }),
  };
}

function createMockSessionStorage(): SessionStorageDep {
  const store: Record<string, unknown> = {};
  return {
    get: vi.fn(async (key: string) => ({ [key]: store[key] })),
    set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(store, items); }),
    remove: vi.fn(async (keys: string | string[]) => {
      const arr = Array.isArray(keys) ? keys : [keys];
      arr.forEach(k => delete store[k]);
    }),
  };
}

function createDeps(overrides?: Partial<ServiceWorkerDeps>): ServiceWorkerDeps {
  return {
    crypto: createMockCrypto(),
    profileManager: createMockProfileManager(),
    storage: createMockStorage(),
    debugLogger: createMockDebugLogger(),
    schemaMigrator: createMockSchemaMigrator(),
    sessionStorage: createMockSessionStorage(),
    ...overrides,
  };
}

// --- Tests ---

describe('Service Worker Handler', () => {
  describe('Message routing', () => {
    it('routes DERIVE_KEY to key derivation handler', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const msg: ExtensionMessage = { type: 'DERIVE_KEY', payload: { passphrase: 'test123' } };

      const result = await handler.handleMessage(msg);

      expect(result.success).toBe(true);
      expect(deps.crypto.deriveKey).toHaveBeenCalled();
    });

    it('routes LOCK to lock handler', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'LOCK' });

      expect(result.success).toBe(true);
      expect(deps.sessionStorage.remove).toHaveBeenCalledWith(['keyMaterial']);
    });

    it('routes GET_PROFILE to profile manager', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_PROFILE', payload: { id: 'p1' } });

      expect(result.success).toBe(true);
      expect(deps.profileManager.getProfile).toHaveBeenCalledWith('p1');
    });

    it('routes SAVE_PROFILE (new) to profileManager.createProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const profile = { id: 'p1', name: 'New' } as BookingProfile;

      const result = await handler.handleMessage({
        type: 'SAVE_PROFILE',
        payload: { profile, isNew: true },
      });

      expect(result.success).toBe(true);
      expect(deps.profileManager.createProfile).toHaveBeenCalledWith(profile);
    });

    it('routes SAVE_PROFILE (update) to profileManager.updateProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const profile = { id: 'p1', name: 'Updated' } as BookingProfile;

      const result = await handler.handleMessage({
        type: 'SAVE_PROFILE',
        payload: { profile, isNew: false },
      });

      expect(result.success).toBe(true);
      expect(deps.profileManager.updateProfile).toHaveBeenCalledWith('p1', profile);
    });

    it('routes DELETE_PROFILE to profileManager.deleteProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'DELETE_PROFILE', payload: { id: 'p1' } });

      expect(result.success).toBe(true);
      expect(deps.profileManager.deleteProfile).toHaveBeenCalledWith('p1');
    });

    it('routes SET_DEFAULT_PROFILE to profileManager.setDefaultProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'SET_DEFAULT_PROFILE', payload: { id: 'p1' } });

      expect(result.success).toBe(true);
      expect(deps.profileManager.setDefaultProfile).toHaveBeenCalledWith('p1');
    });

    it('routes GET_SETTINGS to storage get', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_SETTINGS' });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(DEFAULT_SETTINGS);
    });

    it('routes SAVE_SETTINGS to storage set', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const settings = { ...DEFAULT_SETTINGS, debugLoggingEnabled: true };

      const result = await handler.handleMessage({ type: 'SAVE_SETTINGS', payload: { settings } });

      expect(result.success).toBe(true);
      expect(deps.storage.set).toHaveBeenCalledWith('settings', settings);
    });

    it('routes GET_DEBUG_LOG to debugLogger.getEntries', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_DEBUG_LOG' });

      expect(result.success).toBe(true);
      expect(deps.debugLogger.getEntries).toHaveBeenCalled();
      expect(Array.isArray(result.data)).toBe(true);
    });

    it('routes EXPORT_DEBUG_LOG to debugLogger.exportAsJSON', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'EXPORT_DEBUG_LOG' });

      expect(result.success).toBe(true);
      expect(deps.debugLogger.exportAsJSON).toHaveBeenCalled();
    });

    it('routes LOG_ACTION to debugLogger.log', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const entry = { actionType: 'autofill', targetPage: 'search', outcome: 'success', details: 'filled' };

      const result = await handler.handleMessage({ type: 'LOG_ACTION', payload: entry });

      expect(result.success).toBe(true);
      expect(deps.debugLogger.log).toHaveBeenCalledWith(entry);
    });

    it('routes CHECK_STORAGE to storage.getUsage', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'CHECK_STORAGE' });

      expect(result.success).toBe(true);
      expect(deps.storage.getUsage).toHaveBeenCalled();
    });

    it('routes EXPORT_PROFILES to profileManager.exportProfiles', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'EXPORT_PROFILES', payload: {} });

      expect(result.success).toBe(true);
      expect(deps.profileManager.exportProfiles).toHaveBeenCalled();
    });

    it('routes IMPORT_PROFILES to profileManager.importProfiles', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({
        type: 'IMPORT_PROFILES',
        payload: { data: '{"p1":{}}' },
      });

      expect(result.success).toBe(true);
      expect(deps.profileManager.importProfiles).toHaveBeenCalled();
    });

    it('routes GET_LOCK_STATUS and returns unlock state', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_LOCK_STATUS' });

      expect(result.success).toBe(true);
      expect((result.data as { isUnlocked: boolean }).isUnlocked).toBe(false);
    });

    it('returns error for unknown message type', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'UNKNOWN_TYPE' as any });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Unknown message type');
    });
  });

  describe('DERIVE_KEY', () => {
    it('stores raw key material in session storage', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      expect(deps.crypto.deriveKey).toHaveBeenCalled();
      expect(deps.crypto.exportKeyMaterial).toHaveBeenCalled();
      expect(deps.sessionStorage.set).toHaveBeenCalledWith(
        expect.objectContaining({ keyMaterial: expect.any(Array) }),
      );
    });

    it('generates and stores salt when none exists', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      expect(deps.crypto.generateSalt).toHaveBeenCalled();
      expect(deps.storage.set).toHaveBeenCalledWith('pbkdf2Salt', expect.any(String));
    });

    it('reuses existing salt from storage', async () => {
      const deps = createDeps();
      // Pre-populate salt in storage
      const existingSalt = btoa(String.fromCharCode(5, 6, 7, 8));
      (deps.storage.get as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) => {
        if (key === 'pbkdf2Salt') return existingSalt;
        return null;
      });
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      expect(deps.crypto.generateSalt).not.toHaveBeenCalled();
      expect(deps.crypto.deriveKey).toHaveBeenCalledWith('mypass', expect.any(Uint8Array));
    });

    it('returns error when passphrase is missing', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'DERIVE_KEY', payload: {} });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Passphrase is required');
    });

    it('sets cryptoKey in state after derivation', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      expect(handler.getState().cryptoKey).not.toBeNull();
    });
  });

  describe('Wake-up key restoration', () => {
    it('re-imports key material from session storage', async () => {
      const deps = createDeps();
      const rawKeyArray = [10, 20, 30];
      (deps.sessionStorage.get as ReturnType<typeof vi.fn>).mockResolvedValue({
        keyMaterial: rawKeyArray,
      });
      const handler = createServiceWorkerHandler(deps);

      await handler.restoreKeyFromSession();

      expect(deps.crypto.importKeyMaterial).toHaveBeenCalled();
      expect(handler.getState().cryptoKey).not.toBeNull();
    });

    it('leaves cryptoKey null when no session key exists', async () => {
      const deps = createDeps();
      (deps.sessionStorage.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
      const handler = createServiceWorkerHandler(deps);

      await handler.restoreKeyFromSession();

      expect(handler.getState().cryptoKey).toBeNull();
    });

    it('handles session storage errors gracefully', async () => {
      const deps = createDeps();
      (deps.sessionStorage.get as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('session error'));
      const handler = createServiceWorkerHandler(deps);

      await handler.restoreKeyFromSession();

      expect(handler.getState().cryptoKey).toBeNull();
    });
  });

  describe('LOCK message', () => {
    it('clears session key material', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      // First derive a key
      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });
      expect(handler.getState().cryptoKey).not.toBeNull();

      // Then lock
      const result = await handler.handleMessage({ type: 'LOCK' });

      expect(result.success).toBe(true);
      expect(handler.getState().cryptoKey).toBeNull();
      expect(deps.sessionStorage.remove).toHaveBeenCalledWith(['keyMaterial']);
    });

    it('logs the lock action', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'LOCK' });

      expect(deps.debugLogger.log).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'lock',
          outcome: 'success',
        }),
      );
    });
  });

  describe('Encryption toggle transitions', () => {
    it('encrypts all profiles when toggling encryption ON', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      // Derive key first
      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      // Set up storage: old settings with encryption off, plaintext profiles exist
      const oldSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: false };
      const plaintextProfiles = { p1: { id: 'p1', name: 'Test' } as BookingProfile };
      (deps.storage.get as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) => {
        if (key === 'settings') return oldSettings;
        if (key === 'plaintextProfiles') return plaintextProfiles;
        return null;
      });

      const newSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: true };
      const result = await handler.handleMessage({
        type: 'SAVE_SETTINGS',
        payload: { settings: newSettings },
      });

      expect(result.success).toBe(true);
      expect(deps.crypto.encryptAllProfiles).toHaveBeenCalledWith(
        expect.anything(),
        plaintextProfiles,
      );
      // Encrypted profiles stored, plaintext cleared
      expect(deps.storage.set).toHaveBeenCalledWith('encryptedProfiles', expect.any(Object));
      expect(deps.storage.set).toHaveBeenCalledWith('plaintextProfiles', {});
    });

    it('decrypts all profiles when toggling encryption OFF', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      // Derive key first
      await handler.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'mypass' } });

      // Set up storage: old settings with encryption on, encrypted profiles exist
      const oldSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: true };
      const encryptedProfiles = { p1: { iv: 'iv', ciphertext: 'ct', tag: 'tag' } };
      (deps.storage.get as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) => {
        if (key === 'settings') return oldSettings;
        if (key === 'encryptedProfiles') return encryptedProfiles;
        return null;
      });

      const newSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: false };
      const result = await handler.handleMessage({
        type: 'SAVE_SETTINGS',
        payload: { settings: newSettings },
      });

      expect(result.success).toBe(true);
      expect(deps.crypto.decryptAllProfiles).toHaveBeenCalledWith(
        expect.anything(),
        encryptedProfiles,
      );
      expect(deps.storage.set).toHaveBeenCalledWith('plaintextProfiles', expect.any(Object));
      expect(deps.storage.set).toHaveBeenCalledWith('encryptedProfiles', {});
    });

    it('fails encryption toggle ON when no key is available', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      // No key derived — state.cryptoKey is null
      const oldSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: false };
      (deps.storage.get as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) => {
        if (key === 'settings') return oldSettings;
        return null;
      });

      const newSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: true };
      const result = await handler.handleMessage({
        type: 'SAVE_SETTINGS',
        payload: { settings: newSettings },
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Encryption key not available');
    });
  });

  describe('Profile CRUD delegation', () => {
    it('GET_PROFILE returns profile data from profileManager', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_PROFILE', payload: { id: 'p1' } });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ id: 'p1', name: 'Test Profile' });
    });

    it('SAVE_PROFILE with isNew=true calls createProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const profile = { id: 'new1', name: 'New Profile' } as BookingProfile;

      await handler.handleMessage({ type: 'SAVE_PROFILE', payload: { profile, isNew: true } });

      expect(deps.profileManager.createProfile).toHaveBeenCalledWith(profile);
      expect(deps.profileManager.updateProfile).not.toHaveBeenCalled();
    });

    it('SAVE_PROFILE without isNew calls updateProfile', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);
      const profile = { id: 'p1', name: 'Updated' } as BookingProfile;

      await handler.handleMessage({ type: 'SAVE_PROFILE', payload: { profile } });

      expect(deps.profileManager.updateProfile).toHaveBeenCalledWith('p1', profile);
      expect(deps.profileManager.createProfile).not.toHaveBeenCalled();
    });

    it('DELETE_PROFILE delegates to profileManager', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'DELETE_PROFILE', payload: { id: 'p1' } });

      expect(deps.profileManager.deleteProfile).toHaveBeenCalledWith('p1');
    });

    it('SET_DEFAULT_PROFILE delegates to profileManager', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      await handler.handleMessage({ type: 'SET_DEFAULT_PROFILE', payload: { id: 'p1' } });

      expect(deps.profileManager.setDefaultProfile).toHaveBeenCalledWith('p1');
    });

    it('returns error when profileManager throws', async () => {
      const deps = createDeps();
      (deps.profileManager.getProfile as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Profile not found'),
      );
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({ type: 'GET_PROFILE', payload: { id: 'missing' } });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Profile not found');
    });
  });

  describe('Export/Import with encryption', () => {
    it('EXPORT_PROFILES with password encrypts the export', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({
        type: 'EXPORT_PROFILES',
        payload: { password: 'exportpass' },
      });

      expect(result.success).toBe(true);
      expect(deps.profileManager.exportProfiles).toHaveBeenCalled();
      expect(deps.crypto.encryptExport).toHaveBeenCalledWith('{"p1":{}}', 'exportpass');
    });

    it('EXPORT_PROFILES without password returns plaintext', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({
        type: 'EXPORT_PROFILES',
        payload: {},
      });

      expect(result.success).toBe(true);
      expect(deps.crypto.encryptExport).not.toHaveBeenCalled();
    });

    it('IMPORT_PROFILES with password decrypts before importing', async () => {
      const deps = createDeps();
      const handler = createServiceWorkerHandler(deps);

      const result = await handler.handleMessage({
        type: 'IMPORT_PROFILES',
        payload: { data: { encrypted: true }, password: 'exportpass' },
      });

      expect(result.success).toBe(true);
      expect(deps.crypto.decryptExport).toHaveBeenCalledWith({ encrypted: true }, 'exportpass');
      expect(deps.profileManager.importProfiles).toHaveBeenCalled();
    });
  });

  describe('Schema migration', () => {
    it('runs migration when needed', async () => {
      const deps = createDeps();
      (deps.schemaMigrator.needsMigration as ReturnType<typeof vi.fn>).mockResolvedValue(true);
      const handler = createServiceWorkerHandler(deps);

      await handler.runMigrationIfNeeded();

      expect(deps.schemaMigrator.migrate).toHaveBeenCalled();
      expect(deps.debugLogger.log).toHaveBeenCalledWith(
        expect.objectContaining({ actionType: 'migration', outcome: 'success' }),
      );
    });

    it('skips migration when not needed', async () => {
      const deps = createDeps();
      (deps.schemaMigrator.needsMigration as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      const handler = createServiceWorkerHandler(deps);

      await handler.runMigrationIfNeeded();

      expect(deps.schemaMigrator.migrate).not.toHaveBeenCalled();
    });
  });
});
