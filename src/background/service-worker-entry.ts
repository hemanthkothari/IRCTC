// ============================================================
// Service Worker Entry Point — Loaded by manifest.json
// Wires all real module implementations and sets up lifecycle.
// Requirements: 2.8, 16.2, 20.1, 20.4
// ============================================================

import { createServiceWorkerHandler } from './service-worker';
import type { ServiceWorkerDeps, SessionStorageDep } from './service-worker';
import { cryptoModule } from '../crypto/crypto';
import { ProfileManager } from '../profiles/profile-manager';
import { StorageManager } from '../storage/storage-manager';
import { createDebugLogger } from '../logging/debug-logger';
import { SchemaMigrator } from '../migration/schema-migrator';

// --- Create real instances ---

const storageManager = new StorageManager();
const profileManager = new ProfileManager(storageManager);
const debugLogger = createDebugLogger([], true);
const schemaMigrator = new SchemaMigrator(storageManager);

// --- Session storage wrapper ---
const sessionStorage: SessionStorageDep = {
  async get(key: string) {
    return chrome.storage.session.get(key);
  },
  async set(items: Record<string, unknown>) {
    await chrome.storage.session.set(items);
  },
  async remove(keys: string | string[]) {
    await chrome.storage.session.remove(keys);
  },
};

// --- Assemble dependencies ---
const deps: ServiceWorkerDeps = {
  crypto: cryptoModule,
  profileManager,
  storage: storageManager,
  debugLogger,
  schemaMigrator,
  sessionStorage,
};

// --- Create handler ---
const handler = createServiceWorkerHandler(deps);

// --- Restore key from session on wake-up ---
handler.restoreKeyFromSession().catch((err) => {
  console.error('[IRCTC Extension] Failed to restore key from session:', err);
});

// --- Message listener ---
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handler.handleMessage(message).then(sendResponse).catch((err) => {
    sendResponse({ success: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true; // Keep message channel open for async response
});

// --- Run migration on install/update ---
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install' || details.reason === 'update') {
    await handler.runMigrationIfNeeded();
  }
});
