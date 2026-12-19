import type { LockMessage } from '../types/index';

// ============================================================
// Tab Lock Manager — Single-tab content script coordination
// ============================================================

/** Heartbeat interval in milliseconds. */
const HEARTBEAT_INTERVAL_MS = 2000;

/** Stale lock timeout in milliseconds. */
const STALE_LOCK_TIMEOUT_MS = 5000;

/** Storage key for the persistent lock state. */
const LOCK_STORAGE_KEY = 'activeTabLock';

/** BroadcastChannel name. */
const CHANNEL_NAME = 'irctc-tab-lock';

// --- Injectable dependency interfaces ---

/** Minimal storage backend for lock persistence. */
export interface LockStorageBackend {
  get(key: string): Promise<{ tabId: number; timestamp: number } | null>;
  set(key: string, value: { tabId: number; timestamp: number }): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Factory that creates a BroadcastChannel-like object. */
export interface LockChannel {
  postMessage(msg: LockMessage): void;
  onmessage: ((ev: { data: LockMessage }) => void) | null;
  close(): void;
}

export type ChannelFactory = () => LockChannel;

// --- TabLockManager interface ---

export interface TabLockManager {
  acquireLock(): Promise<boolean>;
  releaseLock(): void;
  isLockHeld(): boolean;
  transferLock(toTabId: number): Promise<void>;
  onLockLost(callback: () => void): void;
  onLockAvailable(callback: () => void): void;
  destroy(): void;
}

// --- Factory function ---

export function createTabLockManager(
  tabId: number,
  storageBackend: LockStorageBackend,
  channelFactory?: ChannelFactory,
): TabLockManager {
  let held = false;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let staleCheckTimer: ReturnType<typeof setInterval> | null = null;
  let lockLostCallbacks: Array<() => void> = [];
  let lockAvailableCallbacks: Array<() => void> = [];
  let channel: LockChannel | null = null;

  // Initialise channel
  if (channelFactory) {
    channel = channelFactory();
    channel.onmessage = handleChannelMessage;
  }

  // --- Channel message handler ---

  function handleChannelMessage(ev: { data: LockMessage }) {
    const msg = ev.data;

    switch (msg.type) {
      case 'LOCK_ACQUIRED':
        // Another tab acquired the lock — if we thought we held it, we lost it
        if (held && msg.tabId !== tabId) {
          loseOwnLock();
        }
        break;

      case 'LOCK_RELEASED':
        if (msg.tabId !== tabId && !held) {
          notifyLockAvailable();
        }
        break;

      case 'TRANSFER_REQUEST':
        if (msg.fromTabId === tabId && held) {
          // We are being asked to give up the lock
          releaseInternal();
        }
        break;

      case 'HEARTBEAT':
        // Nothing to do for heartbeats from other tabs
        break;
    }
  }

  // --- Core operations ---

  async function acquireLock(): Promise<boolean> {
    // Check persistent storage first
    const existing = await storageBackend.get(LOCK_STORAGE_KEY);

    if (existing) {
      const age = Date.now() - existing.timestamp;
      if (existing.tabId !== tabId && age < STALE_LOCK_TIMEOUT_MS) {
        // Another tab holds a fresh lock
        return false;
      }
      // Lock is stale or belongs to us — we can take it
    }

    // Write our lock
    const now = Date.now();
    await storageBackend.set(LOCK_STORAGE_KEY, { tabId, timestamp: now });
    held = true;

    // Broadcast acquisition
    broadcastMessage({ type: 'LOCK_ACQUIRED', tabId, timestamp: now });

    // Start heartbeat
    startHeartbeat();

    return true;
  }

  function releaseLock(): void {
    if (!held) return;
    releaseInternal();
  }

  function releaseInternal(): void {
    held = false;
    stopHeartbeat();

    // Remove from storage (fire-and-forget)
    storageBackend.remove(LOCK_STORAGE_KEY).catch(() => {});

    // Broadcast release
    broadcastMessage({ type: 'LOCK_RELEASED', tabId });
  }

  function isLockHeld(): boolean {
    return held;
  }

  async function transferLock(toTabId: number): Promise<void> {
    if (!held) return;

    // Release our lock
    releaseInternal();

    // Send transfer request so the target tab knows it can acquire
    broadcastMessage({ type: 'TRANSFER_REQUEST', fromTabId: tabId, toTabId });
  }

  function onLockLost(callback: () => void): void {
    lockLostCallbacks.push(callback);
  }

  function onLockAvailable(callback: () => void): void {
    lockAvailableCallbacks.push(callback);
  }

  // --- Heartbeat ---

  function startHeartbeat(): void {
    stopHeartbeat();
    heartbeatTimer = setInterval(async () => {
      if (!held) return;
      const now = Date.now();
      try {
        await storageBackend.set(LOCK_STORAGE_KEY, { tabId, timestamp: now });
      } catch {
        // Storage write failed — we may lose the lock
      }
      broadcastMessage({ type: 'HEARTBEAT', tabId, timestamp: now });
    }, HEARTBEAT_INTERVAL_MS);

    // Also start checking for stale locks (in case we lose it externally)
    staleCheckTimer = setInterval(async () => {
      if (!held) return;
      const stored = await storageBackend.get(LOCK_STORAGE_KEY);
      if (!stored || stored.tabId !== tabId) {
        // Someone else took the lock or it was removed
        loseOwnLock();
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  function stopHeartbeat(): void {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (staleCheckTimer !== null) {
      clearInterval(staleCheckTimer);
      staleCheckTimer = null;
    }
  }

  // --- Helpers ---

  function loseOwnLock(): void {
    held = false;
    stopHeartbeat();
    for (const cb of lockLostCallbacks) {
      try { cb(); } catch { /* swallow */ }
    }
  }

  function notifyLockAvailable(): void {
    for (const cb of lockAvailableCallbacks) {
      try { cb(); } catch { /* swallow */ }
    }
  }

  function broadcastMessage(msg: LockMessage): void {
    if (channel) {
      try { channel.postMessage(msg); } catch { /* channel may be closed */ }
    }
  }

  function destroy(): void {
    if (held) {
      releaseInternal();
    }
    stopHeartbeat();
    if (channel) {
      channel.close();
      channel = null;
    }
    lockLostCallbacks = [];
    lockAvailableCallbacks = [];
  }

  return {
    acquireLock,
    releaseLock,
    isLockHeld,
    transferLock,
    onLockLost,
    onLockAvailable,
    destroy,
  };
}
