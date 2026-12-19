// ============================================================
// Integration Tests
// Requirements: 3.1, 5.1, 6.2, 11.1, 16.2, 18.1
// ============================================================

import { describe, it, expect, vi, beforeEach } from 'vitest';

// --- Module imports ---
import { createContentMain } from '../../src/content/content-main';
import type { ContentMainDeps } from '../../src/content/content-main';
import {
  createServiceWorkerHandler,
  type ServiceWorkerDeps,
  DEFAULT_SETTINGS,
} from '../../src/background/service-worker';
import { createDebugLogger } from '../../src/logging/debug-logger';
import { SchemaMigrator, migrations } from '../../src/migration/schema-migrator';
import { StorageManager, type ChromeStorageBackend } from '../../src/storage/storage-manager';
import { createTabLockManager, type LockStorageBackend, type LockChannel } from '../../src/content/tab-lock';
import type {
  BookingProfile,
  AutoFillSettings,
  ExtensionSettings,
  FillResult,
} from '../../src/types/index';

// --- Helpers ---

function createMockProfile(): BookingProfile {
  return {
    id: 'profile-1',
    name: 'Test Profile',
    isDefault: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [
      {
        name: 'John Doe',
        age: 30,
        gender: 'Male',
        berthPreference: 'Lower',
        foodChoice: 'Veg',
      },
    ],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: ['12952'],
    contact: { mobile: '9876543210', email: 'test@example.com' },
    payment: { method: 'UPI' },
  };
}

function successResult(): FillResult {
  return { success: true, filledFields: ['field1'], skippedFields: [], durationMs: 100, warnings: [] };
}

function createInMemoryStorageBackend(): ChromeStorageBackend & { _store: Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    _store: store,
    get: vi.fn(async (keys: string | string[]) => {
      const keyArr = Array.isArray(keys) ? keys : [keys];
      const result: Record<string, unknown> = {};
      for (const k of keyArr) {
        if (store[k] !== undefined) result[k] = store[k];
      }
      return result;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const keyArr = Array.isArray(keys) ? keys : [keys];
      for (const k of keyArr) delete store[k];
    }),
    clear: vi.fn(async () => {
      for (const k of Object.keys(store)) delete store[k];
    }),
    getBytesInUse: vi.fn(async () => {
      return JSON.stringify(store).length;
    }),
  };
}

function createMockLockStorage(): LockStorageBackend & { _store: Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    _store: store,
    get: vi.fn(async (key: string) => (store[key] as any) ?? null),
    set: vi.fn(async (key: string, value: any) => { store[key] = value; }),
    remove: vi.fn(async (key: string) => { delete store[key]; }),
  };
}

function createMockChannel(): LockChannel & { messages: unknown[] } {
  const messages: unknown[] = [];
  return {
    messages,
    postMessage: vi.fn((msg) => messages.push(msg)),
    onmessage: null,
    close: vi.fn(),
  };
}

// ============================================================
// Test 1: Full auto-fill flow with mocked IRCTC DOM
// Requirements: 3.1, 5.1, 6.2
// ============================================================

describe('Integration: Full auto-fill flow', () => {
  let deps: ContentMainDeps;
  let profile: BookingProfile;

  beforeEach(() => {
    profile = createMockProfile();

    deps = {
      pageDetector: {
        isNGETUI: vi.fn().mockReturnValue(true),
        detectLanguage: vi.fn().mockReturnValue('en'),
        getPageType: vi.fn().mockReturnValue('search'),
        observeCaptcha: vi.fn().mockReturnValue({ disconnect: vi.fn() }),
      },
      tabLock: {
        acquireLock: vi.fn().mockResolvedValue(true),
        releaseLock: vi.fn(),
        isLockHeld: vi.fn().mockReturnValue(true),
        transferLock: vi.fn().mockResolvedValue(undefined),
        onLockLost: vi.fn(),
        onLockAvailable: vi.fn(),
        destroy: vi.fn(),
      },
      autoFill: {
        fillLoginUsername: vi.fn().mockResolvedValue(successResult()),
        fillSearchForm: vi.fn().mockResolvedValue(successResult()),
        fillPassengerForm: vi.fn().mockResolvedValue(successResult()),
        selectPaymentMethod: vi.fn().mockResolvedValue(successResult()),
      },
      notifications: {
        showBanner: vi.fn(),
        showCaptchaAlert: vi.fn(),
        dismissBanner: vi.fn(),
      },
      retryHandler: {
        executeWithRetry: vi.fn().mockResolvedValue({ success: true, attempts: 1 }),
        isTransientError: vi.fn().mockReturnValue(false),
        resetRetryState: vi.fn(),
      },
      logger: {
        log: vi.fn(),
      },
      trainHighlighter: {
        highlightPreferredTrains: vi.fn(),
      },
      messaging: {
        sendMessage: vi.fn().mockImplementation(async (msg: { type: string }) => {
          if (msg.type === 'GET_SETTINGS') {
            return { success: true, data: { ...DEFAULT_SETTINGS, trainHighlighting: true } };
          }
          if (msg.type === 'GET_DEFAULT_PROFILE') {
            return { success: true, data: profile };
          }
          return { success: true };
        }),
        onMessage: vi.fn(),
      },
      document,
    };
  });

  it('search page: detects page, acquires lock, fetches profile, starts smart handler', async () => {
    const contentMain = createContentMain(deps);
    await contentMain.initialize();

    expect(deps.pageDetector.isNGETUI).toHaveBeenCalled();
    expect(deps.tabLock.acquireLock).toHaveBeenCalled();
    expect(deps.messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_SETTINGS' });
    expect(deps.messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_DEFAULT_PROFILE' });
    // Smart handler is started internally — verify via logger
    expect(deps.logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ details: expect.stringContaining('Page type detected') }),
    );
  });

  it('passenger page: initializes and starts smart handler', async () => {
    (deps.pageDetector.getPageType as ReturnType<typeof vi.fn>).mockReturnValue('passenger');
    const contentMain = createContentMain(deps);
    await contentMain.initialize();

    expect(deps.messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_DEFAULT_PROFILE' });
  });

  it('payment page: initializes and starts smart handler', async () => {
    (deps.pageDetector.getPageType as ReturnType<typeof vi.fn>).mockReturnValue('payment');
    const contentMain = createContentMain(deps);
    await contentMain.initialize();

    expect(deps.messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_DEFAULT_PROFILE' });
  });

  it('login page: initializes and starts smart handler', async () => {
    profile.irctcUsername = 'testuser';
    (deps.pageDetector.getPageType as ReturnType<typeof vi.fn>).mockReturnValue('login');
    const contentMain = createContentMain(deps);
    await contentMain.initialize();

    expect(deps.messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_DEFAULT_PROFILE' });
  });

  it('destroy releases lock and disconnects observers', async () => {
    const contentMain = createContentMain(deps);
    await contentMain.initialize();
    contentMain.destroy();

    expect(deps.tabLock.releaseLock).toHaveBeenCalled();
  });
});

// ============================================================
// Test 2: Encryption key lifecycle
// Requirements: 11.1
// ============================================================

describe('Integration: Encryption key lifecycle', () => {
  it('derive → encrypt → decrypt round-trip across service worker', async () => {
    const sessionStore: Record<string, unknown> = {};
    const dataStore: Record<string, unknown> = {};

    // Use a real-ish crypto mock that tracks calls
    const fakeKey = { type: 'secret' } as unknown as CryptoKey;
    const fakeEncrypted = { iv: 'test-iv', ciphertext: 'test-ct', tag: 'test-tag' };

    const deps: ServiceWorkerDeps = {
      crypto: {
        deriveKey: vi.fn().mockResolvedValue(fakeKey),
        generateSalt: vi.fn().mockReturnValue(new Uint8Array([1, 2, 3, 4])),
        encrypt: vi.fn().mockResolvedValue(fakeEncrypted),
        decrypt: vi.fn().mockResolvedValue('{"id":"p1","name":"Test"}'),
        exportKeyMaterial: vi.fn().mockResolvedValue(new Uint8Array([10, 20]).buffer),
        importKeyMaterial: vi.fn().mockResolvedValue(fakeKey),
        encryptExport: vi.fn(),
        decryptExport: vi.fn(),
        encryptAllProfiles: vi.fn().mockResolvedValue({ p1: fakeEncrypted }),
        decryptAllProfiles: vi.fn().mockResolvedValue({ p1: { id: 'p1', name: 'Test' } }),
      },
      profileManager: {
        createProfile: vi.fn(),
        updateProfile: vi.fn(),
        deleteProfile: vi.fn(),
        getProfile: vi.fn().mockResolvedValue({ id: 'p1', name: 'Test' }),
        listProfiles: vi.fn().mockResolvedValue([]),
        setDefaultProfile: vi.fn(),
        getDefaultProfile: vi.fn().mockResolvedValue(null),
        exportProfiles: vi.fn().mockResolvedValue('{}'),
        importProfiles: vi.fn().mockResolvedValue({ imported: 0, errors: [] }),
      },
      storage: {
        get: vi.fn(async (key: string) => (dataStore[key] as any) ?? null),
        set: vi.fn(async (key: string, value: unknown) => { dataStore[key] = value; }),
        getUsage: vi.fn().mockResolvedValue({ usedBytes: 0, quotaBytes: 10485760, percentUsed: 0 }),
        checkQuota: vi.fn().mockResolvedValue(true),
      },
      debugLogger: {
        log: vi.fn(),
        getEntries: vi.fn().mockReturnValue([]),
        exportAsJSON: vi.fn().mockReturnValue('[]'),
        clear: vi.fn(),
        isEnabled: vi.fn().mockReturnValue(false),
        setEnabled: vi.fn(),
      },
      schemaMigrator: {
        needsMigration: vi.fn().mockResolvedValue(false),
        migrate: vi.fn(),
      },
      sessionStorage: {
        get: vi.fn(async (key: string) => ({ [key]: sessionStore[key] })),
        set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(sessionStore, items); }),
        remove: vi.fn(async (keys: string | string[]) => {
          const arr = Array.isArray(keys) ? keys : [keys];
          arr.forEach(k => delete sessionStore[k]);
        }),
      },
    };

    const handler = createServiceWorkerHandler(deps);

    // Step 1: Derive key
    const deriveResult = await handler.handleMessage({
      type: 'DERIVE_KEY',
      payload: { passphrase: 'testpass' },
    });
    expect(deriveResult.success).toBe(true);
    expect(handler.getState().cryptoKey).not.toBeNull();

    // Step 2: Key material persisted in session
    expect(sessionStore['keyMaterial']).toBeDefined();

    // Step 3: Simulate service worker restart — restore from session
    const handler2 = createServiceWorkerHandler(deps);
    await handler2.restoreKeyFromSession();
    expect(handler2.getState().cryptoKey).not.toBeNull();
    expect(deps.crypto.importKeyMaterial).toHaveBeenCalled();

    // Step 4: Toggle encryption on — encrypts profiles
    dataStore['settings'] = { ...DEFAULT_SETTINGS, encryptionEnabled: false };
    dataStore['plaintextProfiles'] = { p1: { id: 'p1', name: 'Test' } };

    // Re-derive key for handler2
    await handler2.handleMessage({ type: 'DERIVE_KEY', payload: { passphrase: 'testpass' } });

    const toggleResult = await handler2.handleMessage({
      type: 'SAVE_SETTINGS',
      payload: { settings: { ...DEFAULT_SETTINGS, encryptionEnabled: true } },
    });
    expect(toggleResult.success).toBe(true);
    expect(deps.crypto.encryptAllProfiles).toHaveBeenCalled();

    // Step 5: Lock clears key
    const lockResult = await handler2.handleMessage({ type: 'LOCK' });
    expect(lockResult.success).toBe(true);
    expect(handler2.getState().cryptoKey).toBeNull();
  });
});

// ============================================================
// Test 3: Schema migration end-to-end with backup and rollback
// Requirements: 16.2
// ============================================================

describe('Integration: Schema migration with backup and rollback', () => {
  it('migrates data, creates backup, and can rollback on failure', async () => {
    const backend = createInMemoryStorageBackend();
    const storage = new StorageManager(backend);

    // Seed stored data at version 0
    await storage.set('schemaVersion', 0);
    await storage.set('plaintextProfiles', { p1: { id: 'p1', name: 'Old Profile' } });

    // Register a migration from v0 → v1 that adds a field
    migrations.clear();
    migrations.set(0, (data: unknown) => {
      const d = data as Record<string, unknown>;
      d['migratedField'] = 'added-by-migration';
      return d;
    });

    const migrator = new SchemaMigrator(storage);

    expect(await migrator.needsMigration()).toBe(true);

    const result = await migrator.migrate();
    expect(result.success).toBe(true);
    expect(result.migratedCount).toBe(1);
    expect(result.backupCreated).toBe(true);

    // Verify migrated data
    const migratedField = await storage.get<string>('migratedField');
    expect(migratedField).toBe('added-by-migration');

    // Verify version updated
    const version = await storage.get<number>('schemaVersion');
    expect(version).toBe(1);

    // Clean up
    migrations.clear();
  });

  it('rolls back on migration failure when backup exists', async () => {
    const backend = createInMemoryStorageBackend();
    const storage = new StorageManager(backend);

    await storage.set('schemaVersion', 0);
    await storage.set('plaintextProfiles', { p1: { id: 'p1', name: 'Original' } });

    // Register a failing migration
    migrations.clear();
    migrations.set(0, () => {
      throw new Error('Migration exploded');
    });

    const migrator = new SchemaMigrator(storage);
    const result = await migrator.migrate();

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.some(e => e.includes('Migration exploded'))).toBe(true);

    // Data should be restored from backup
    const profiles = await storage.get<Record<string, unknown>>('plaintextProfiles');
    expect(profiles).toEqual({ p1: { id: 'p1', name: 'Original' } });

    migrations.clear();
  });
});

// ============================================================
// Test 4: Tab lock acquisition and transfer between simulated tabs
// Requirements: 18.1
// ============================================================

describe('Integration: Tab lock acquisition and transfer', () => {
  it('only one tab holds the lock at a time', async () => {
    const lockStorage = createMockLockStorage();

    const tab1 = createTabLockManager(1, lockStorage);
    const tab2 = createTabLockManager(2, lockStorage);

    // Tab 1 acquires lock
    const acquired1 = await tab1.acquireLock();
    expect(acquired1).toBe(true);
    expect(tab1.isLockHeld()).toBe(true);

    // Tab 2 cannot acquire while tab 1 holds it
    const acquired2 = await tab2.acquireLock();
    expect(acquired2).toBe(false);
    expect(tab2.isLockHeld()).toBe(false);

    // Tab 1 releases
    tab1.releaseLock();
    expect(tab1.isLockHeld()).toBe(false);

    // Now tab 2 can acquire
    const acquired2Again = await tab2.acquireLock();
    expect(acquired2Again).toBe(true);
    expect(tab2.isLockHeld()).toBe(true);

    tab2.destroy();
    tab1.destroy();
  });

  it('transfer lock from one tab to another', async () => {
    const lockStorage = createMockLockStorage();

    const tab1 = createTabLockManager(1, lockStorage);
    const tab2 = createTabLockManager(2, lockStorage);

    await tab1.acquireLock();
    expect(tab1.isLockHeld()).toBe(true);

    // Transfer from tab1 to tab2
    await tab1.transferLock(2);
    expect(tab1.isLockHeld()).toBe(false);

    // Tab 2 can now acquire
    const acquired = await tab2.acquireLock();
    expect(acquired).toBe(true);

    tab1.destroy();
    tab2.destroy();
  });

  it('stale lock can be acquired by another tab', async () => {
    const lockStorage = createMockLockStorage();

    // Simulate a stale lock (timestamp > 5s ago)
    lockStorage._store['activeTabLock'] = {
      tabId: 99,
      timestamp: Date.now() - 10000, // 10 seconds ago
    };

    const tab = createTabLockManager(1, lockStorage);
    const acquired = await tab.acquireLock();
    expect(acquired).toBe(true);

    tab.destroy();
  });
});

// ============================================================
// Test 5: Debug log write → export flow
// Requirements: 15.1, 15.3
// ============================================================

describe('Integration: Debug log write → export flow', () => {
  it('logs entries and exports them as valid JSON', () => {
    const logger = createDebugLogger([], true);

    logger.log({
      actionType: 'autofill',
      targetPage: 'search',
      outcome: 'success',
      details: 'Filled search form',
      durationMs: 250,
    });

    logger.log({
      actionType: 'dom_detection',
      targetPage: 'passenger',
      outcome: 'success',
      details: 'Detected passenger form fields',
    });

    logger.log({
      actionType: 'error',
      targetPage: 'payment',
      outcome: 'failure',
      details: 'Payment method not found',
    });

    const entries = logger.getEntries();
    expect(entries).toHaveLength(3);
    expect(entries[0].actionType).toBe('autofill');
    expect(entries[1].actionType).toBe('dom_detection');
    expect(entries[2].actionType).toBe('error');

    // Export as JSON
    const json = logger.exportAsJSON();
    const parsed = JSON.parse(json);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toHaveProperty('id');
    expect(parsed[0]).toHaveProperty('timestamp');
    expect(parsed[0].actionType).toBe('autofill');
    expect(parsed[0].durationMs).toBe(250);
  });

  it('disabled logger does not record entries', () => {
    const logger = createDebugLogger([], false);

    logger.log({
      actionType: 'autofill',
      targetPage: 'search',
      outcome: 'success',
      details: 'Should not be logged',
    });

    expect(logger.getEntries()).toHaveLength(0);
    expect(logger.exportAsJSON()).toBe('[]');
  });

  it('clear removes all entries', () => {
    const logger = createDebugLogger([], true);

    logger.log({ actionType: 'autofill', targetPage: 'search', outcome: 'success', details: 'test' });
    logger.log({ actionType: 'error', targetPage: 'login', outcome: 'failure', details: 'test2' });
    expect(logger.getEntries()).toHaveLength(2);

    logger.clear();
    expect(logger.getEntries()).toHaveLength(0);
  });
});

// ============================================================
// Test 6: Service worker ↔ content script messaging round-trip
// Requirements: 2.8
// ============================================================

describe('Integration: Service worker ↔ content script messaging', () => {
  it('content script sends GET_SETTINGS and receives settings from service worker handler', async () => {
    // Set up a real service worker handler
    const dataStore: Record<string, unknown> = {};
    const sessionStore: Record<string, unknown> = {};

    const swDeps: ServiceWorkerDeps = {
      crypto: {
        deriveKey: vi.fn(),
        generateSalt: vi.fn(),
        encrypt: vi.fn(),
        decrypt: vi.fn(),
        exportKeyMaterial: vi.fn(),
        importKeyMaterial: vi.fn(),
        encryptExport: vi.fn(),
        decryptExport: vi.fn(),
        encryptAllProfiles: vi.fn(),
        decryptAllProfiles: vi.fn(),
      },
      profileManager: {
        createProfile: vi.fn(),
        updateProfile: vi.fn(),
        deleteProfile: vi.fn(),
        getProfile: vi.fn(),
        listProfiles: vi.fn().mockResolvedValue([]),
        setDefaultProfile: vi.fn(),
        getDefaultProfile: vi.fn().mockResolvedValue(null),
        exportProfiles: vi.fn(),
        importProfiles: vi.fn(),
      },
      storage: {
        get: vi.fn(async (key: string) => (dataStore[key] as any) ?? null),
        set: vi.fn(async (key: string, value: unknown) => { dataStore[key] = value; }),
        getUsage: vi.fn().mockResolvedValue({ usedBytes: 512, quotaBytes: 10485760, percentUsed: 0.005 }),
        checkQuota: vi.fn().mockResolvedValue(true),
      },
      debugLogger: {
        log: vi.fn(),
        getEntries: vi.fn().mockReturnValue([]),
        exportAsJSON: vi.fn().mockReturnValue('[]'),
        clear: vi.fn(),
        isEnabled: vi.fn().mockReturnValue(false),
        setEnabled: vi.fn(),
      },
      schemaMigrator: {
        needsMigration: vi.fn().mockResolvedValue(false),
        migrate: vi.fn(),
      },
      sessionStorage: {
        get: vi.fn(async (key: string) => ({ [key]: sessionStore[key] })),
        set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(sessionStore, items); }),
        remove: vi.fn(async (keys: string | string[]) => {
          const arr = Array.isArray(keys) ? keys : [keys];
          arr.forEach(k => delete sessionStore[k]);
        }),
      },
    };

    const swHandler = createServiceWorkerHandler(swDeps);

    // Simulate content script messaging by routing through the handler
    const contentMessaging = {
      sendMessage: async (msg: { type: string; payload?: unknown }) => {
        return swHandler.handleMessage(msg as any);
      },
      onMessage: vi.fn(),
    };

    // Content script requests settings
    const settingsResponse = await contentMessaging.sendMessage({ type: 'GET_SETTINGS' });
    expect(settingsResponse.success).toBe(true);
    expect(settingsResponse.data).toEqual(DEFAULT_SETTINGS);

    // Content script requests storage check
    const storageResponse = await contentMessaging.sendMessage({ type: 'CHECK_STORAGE' });
    expect(storageResponse.success).toBe(true);
    expect((storageResponse.data as any).usedBytes).toBe(512);

    // Content script logs an action
    const logResponse = await contentMessaging.sendMessage({
      type: 'LOG_ACTION',
      payload: { actionType: 'autofill', targetPage: 'search', outcome: 'success', details: 'test' },
    });
    expect(logResponse.success).toBe(true);
    expect(swDeps.debugLogger.log).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'autofill', targetPage: 'search' }),
    );
  });

  it('content script can save and retrieve settings via service worker', async () => {
    const dataStore: Record<string, unknown> = {};

    const swDeps: ServiceWorkerDeps = {
      crypto: {
        deriveKey: vi.fn(), generateSalt: vi.fn(), encrypt: vi.fn(), decrypt: vi.fn(),
        exportKeyMaterial: vi.fn(), importKeyMaterial: vi.fn(),
        encryptExport: vi.fn(), decryptExport: vi.fn(),
        encryptAllProfiles: vi.fn(), decryptAllProfiles: vi.fn(),
      },
      profileManager: {
        createProfile: vi.fn(), updateProfile: vi.fn(), deleteProfile: vi.fn(),
        getProfile: vi.fn(), listProfiles: vi.fn().mockResolvedValue([]),
        setDefaultProfile: vi.fn(), getDefaultProfile: vi.fn().mockResolvedValue(null),
        exportProfiles: vi.fn(), importProfiles: vi.fn(),
      },
      storage: {
        get: vi.fn(async (key: string) => (dataStore[key] as any) ?? null),
        set: vi.fn(async (key: string, value: unknown) => { dataStore[key] = value; }),
        getUsage: vi.fn().mockResolvedValue({ usedBytes: 0, quotaBytes: 10485760, percentUsed: 0 }),
        checkQuota: vi.fn().mockResolvedValue(true),
      },
      debugLogger: {
        log: vi.fn(), getEntries: vi.fn().mockReturnValue([]),
        exportAsJSON: vi.fn().mockReturnValue('[]'), clear: vi.fn(),
        isEnabled: vi.fn().mockReturnValue(false), setEnabled: vi.fn(),
      },
      schemaMigrator: { needsMigration: vi.fn().mockResolvedValue(false), migrate: vi.fn() },
      sessionStorage: {
        get: vi.fn(async (key: string) => ({})),
        set: vi.fn(), remove: vi.fn(),
      },
    };

    const swHandler = createServiceWorkerHandler(swDeps);

    // Save custom settings
    const customSettings = { ...DEFAULT_SETTINGS, debugLoggingEnabled: true, autoFillSearch: false };
    const saveResult = await swHandler.handleMessage({
      type: 'SAVE_SETTINGS',
      payload: { settings: customSettings },
    });
    expect(saveResult.success).toBe(true);

    // Retrieve settings
    const getResult = await swHandler.handleMessage({ type: 'GET_SETTINGS' });
    expect(getResult.success).toBe(true);
    expect((getResult.data as ExtensionSettings).debugLoggingEnabled).toBe(true);
    expect((getResult.data as ExtensionSettings).autoFillSearch).toBe(false);
  });
});
