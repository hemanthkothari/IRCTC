// ============================================================
// Content Script Entry Point — Loaded by manifest.json
// Wires all real module implementations and initializes content main.
// Smart handler is created inside content-main after profile/settings load.
// Requirements: 4.1-4.5, 5.8, 7.2-7.4, 7.9, 10.1, 10.3, 10.6
// ============================================================

// Import CSS so Vite includes it in the build output
import './content-styles.css';

import { createContentMain } from './content-main';
import type { ContentMainDeps, MessagingDeps } from './content-main';
import * as pageDetector from './page-detector';
import { createTabLockManager } from './tab-lock';
import type { LockStorageBackend } from './tab-lock';
import { AutoFillEngine } from '../autofill/autofill-engine';
import * as domInteraction from '../autofill/dom-interaction';
import * as delayCalculator from '../autofill/delay-calculator';
import { createNotificationManager } from '../notifications/notification-manager';
import { createRetryHandler } from './retry-handler';
import { createDebugLogger } from '../logging/debug-logger';
import { highlightPreferredTrains } from './train-highlighter';

// --- Generate a pseudo-random tab ID ---
const TAB_ID = Math.floor(Math.random() * 1_000_000);

// --- Storage backend for tab lock (wraps chrome.storage.local) ---
const lockStorage: LockStorageBackend = {
  async get(key: string) {
    try {
      const result = await chrome.storage.local.get(key);
      return result[key] ?? null;
    } catch { return null; }
  },
  async set(key: string, value: { tabId: number; timestamp: number }) {
    try { await chrome.storage.local.set({ [key]: value }); } catch {}
  },
  async remove(key: string) {
    try { await chrome.storage.local.remove(key); } catch {}
  },
};

// --- BroadcastChannel factory ---
const channelFactory = () => {
  try { return new BroadcastChannel('irctc-tab-lock'); }
  catch { return { postMessage() {}, onmessage: null, close() {} } as any; }
};

// --- Create real module instances ---

const tabLock = createTabLockManager(TAB_ID, lockStorage, channelFactory);

const _innerLogger = createDebugLogger([], true);

// Wrap logger to output to console AND send to service worker for persistence
const logger = {
  ..._innerLogger,
  log(entry: { actionType: string; targetPage: string; outcome: string; details: string; durationMs?: number }) {
    _innerLogger.log(entry);
    const prefix = entry.outcome === 'failure' ? '❌' : '✅';
    console.log(`[IRCTC-Ext] ${prefix} [${entry.actionType}] ${entry.details}${entry.durationMs ? ` (${entry.durationMs}ms)` : ''}`);
    // Send to service worker so Export Debug Log captures it
    try { chrome.runtime.sendMessage({ type: 'LOG_ACTION', payload: entry }); } catch {}
  },
};

const notifications = createNotificationManager({
  document,
  audioPlay: () => {
    try {
      const audio = new Audio();
      audio.src = 'data:audio/wav;base64,UklGRl9vT19XQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQ==';
      audio.play().catch(() => {});
    } catch { /* audio not available */ }
  },
  focusTab: () => {
    try { window.focus(); } catch { /* ignore */ }
  },
});

const autoFillEngine = new AutoFillEngine({
  dom: domInteraction,
  delay: delayCalculator,
  pageDetector: {
    getPageType: pageDetector.getPageType,
    matchStationEntry: pageDetector.matchStationEntry,
    detectFormFields: pageDetector.detectFormFields,
  },
  logger,
  notifications,
});

const retryHandler = createRetryHandler();

// --- Messaging bridge (chrome.runtime) ---
const messaging: MessagingDeps = {
  async sendMessage(message) {
    try {
      const response = await chrome.runtime.sendMessage(message);
      return response ?? { success: false, error: 'No response' };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
  onMessage(callback) {
    try { chrome.runtime.onMessage.addListener(callback); } catch {}
  },
};

// --- Assemble dependencies ---
const deps: ContentMainDeps = {
  pageDetector: {
    isNGETUI: pageDetector.isNGETUI,
    detectLanguage: pageDetector.detectLanguage,
    getPageType: pageDetector.getPageType,
    observeCaptcha: pageDetector.observeCaptcha,
  },
  tabLock,
  autoFill: autoFillEngine,
  notifications,
  retryHandler,
  logger,
  trainHighlighter: { highlightPreferredTrains },
  messaging,
  document,
};

// --- Create and initialize content main ---
// Smart handler is started inside content-main after profile/settings are loaded.
try {
  const contentMain = createContentMain(deps);
  contentMain.initialize().catch(() => {});

  window.addEventListener('beforeunload', () => {
    try { contentMain.destroy(); } catch {}
  });
} catch {}
