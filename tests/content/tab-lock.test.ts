import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createTabLockManager,
  type LockStorageBackend,
  type LockChannel,
  type ChannelFactory,
  type TabLockManager,
} from '../../src/content/tab-lock';
import type { LockMessage } from '../../src/types/index';

// --- Helpers ---

function createMemoryStorage(): LockStorageBackend & {
  _store: Map<string, { tabId: number; timestamp: number }>;
} {
  const store = new Map<string, { tabId: number; timestamp: number }>();
  return {
    _store: store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: { tabId: number; timestamp: number }) {
      store.set(key, { ...value });
    },
    async remove(key: string) {
      store.delete(key);
    },
  };
}

function createConnectedChannelPair(): [ChannelFactory, ChannelFactory] {
  const channels: LockChannel[] = [];

  function broadcast(sender: LockChannel, msg: LockMessage) {
    for (const ch of channels) {
      if (ch !== sender && ch.onmessage) {
        ch.onmessage({ data: msg });
      }
    }
  }

  const factory1: ChannelFactory = () => {
    const ch: LockChannel = {
      postMessage(msg: LockMessage) { broadcast(ch, msg); },
      onmessage: null,
      close() {},
    };
    channels.push(ch);
    return ch;
  };

  const factory2: ChannelFactory = () => {
    const ch: LockChannel = {
      postMessage(msg: LockMessage) { broadcast(ch, msg); },
      onmessage: null,
      close() {},
    };
    channels.push(ch);
    return ch;
  };

  return [factory1, factory2];
}

describe('TabLockManager', () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = createMemoryStorage();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('acquireLock', () => {
    it('succeeds when no lock is held', async () => {
      const manager = createTabLockManager(1, storage);
      try {
        const result = await manager.acquireLock();
        expect(result).toBe(true);
        expect(manager.isLockHeld()).toBe(true);
      } finally {
        manager.destroy();
      }
    });

    it('fails when another tab holds a fresh lock', async () => {
      const [cf1, cf2] = createConnectedChannelPair();
      const manager1 = createTabLockManager(1, storage, cf1);
      const manager2 = createTabLockManager(2, storage, cf2);

      try {
        await manager1.acquireLock();
        const result = await manager2.acquireLock();
        expect(result).toBe(false);
        expect(manager2.isLockHeld()).toBe(false);
      } finally {
        manager1.destroy();
        manager2.destroy();
      }
    });

    it('succeeds when the same tab re-acquires its own lock', async () => {
      const manager = createTabLockManager(1, storage);
      try {
        await manager.acquireLock();
        // Simulate re-acquire (e.g., after page reload)
        const result = await manager.acquireLock();
        expect(result).toBe(true);
      } finally {
        manager.destroy();
      }
    });
  });

  describe('releaseLock', () => {
    it('releases the lock and clears storage', async () => {
      const manager = createTabLockManager(1, storage);
      try {
        await manager.acquireLock();
        expect(manager.isLockHeld()).toBe(true);

        manager.releaseLock();
        expect(manager.isLockHeld()).toBe(false);

        const stored = await storage.get('activeTabLock');
        expect(stored).toBeNull();
      } finally {
        manager.destroy();
      }
    });

    it('is a no-op when lock is not held', () => {
      const manager = createTabLockManager(1, storage);
      try {
        // Should not throw
        manager.releaseLock();
        expect(manager.isLockHeld()).toBe(false);
      } finally {
        manager.destroy();
      }
    });
  });

  describe('heartbeat keeps lock alive', () => {
    it('updates the timestamp in storage every 2 seconds', async () => {
      const manager = createTabLockManager(1, storage);
      try {
        await manager.acquireLock();
        const initialStored = await storage.get('activeTabLock');
        expect(initialStored).not.toBeNull();
        const initialTs = initialStored!.timestamp;

        // Advance time by 2 seconds to trigger heartbeat
        vi.advanceTimersByTime(2000);
        // Allow async heartbeat to complete
        await vi.advanceTimersByTimeAsync(0);

        const updatedStored = await storage.get('activeTabLock');
        expect(updatedStored).not.toBeNull();
        expect(updatedStored!.timestamp).toBeGreaterThanOrEqual(initialTs);
        expect(updatedStored!.tabId).toBe(1);
      } finally {
        manager.destroy();
      }
    });
  });

  describe('stale lock detection', () => {
    it('allows acquisition when existing lock is older than 5 seconds', async () => {
      // Simulate a stale lock from tab 1
      const staleTimestamp = Date.now() - 6000; // 6 seconds ago
      await storage.set('activeTabLock', { tabId: 1, timestamp: staleTimestamp });

      const manager2 = createTabLockManager(2, storage);
      try {
        const result = await manager2.acquireLock();
        expect(result).toBe(true);
        expect(manager2.isLockHeld()).toBe(true);
      } finally {
        manager2.destroy();
      }
    });

    it('rejects acquisition when existing lock is less than 5 seconds old', async () => {
      // Fresh lock from tab 1
      const freshTimestamp = Date.now() - 3000; // 3 seconds ago
      await storage.set('activeTabLock', { tabId: 1, timestamp: freshTimestamp });

      const manager2 = createTabLockManager(2, storage);
      try {
        const result = await manager2.acquireLock();
        expect(result).toBe(false);
        expect(manager2.isLockHeld()).toBe(false);
      } finally {
        manager2.destroy();
      }
    });
  });

  describe('transferLock', () => {
    it('releases lock from source tab and notifies target', async () => {
      const [cf1, cf2] = createConnectedChannelPair();
      const manager1 = createTabLockManager(1, storage, cf1);
      const manager2 = createTabLockManager(2, storage, cf2);

      const availableCb = vi.fn();
      manager2.onLockAvailable(availableCb);

      try {
        await manager1.acquireLock();
        expect(manager1.isLockHeld()).toBe(true);

        await manager1.transferLock(2);
        expect(manager1.isLockHeld()).toBe(false);

        // The target tab should now be able to acquire
        const result = await manager2.acquireLock();
        expect(result).toBe(true);
        expect(manager2.isLockHeld()).toBe(true);
      } finally {
        manager1.destroy();
        manager2.destroy();
      }
    });

    it('is a no-op when lock is not held', async () => {
      const manager = createTabLockManager(1, storage);
      try {
        // Should not throw
        await manager.transferLock(2);
        expect(manager.isLockHeld()).toBe(false);
      } finally {
        manager.destroy();
      }
    });
  });

  describe('onLockLost callback', () => {
    it('fires when another tab acquires the lock via broadcast', async () => {
      const [cf1, cf2] = createConnectedChannelPair();
      const manager1 = createTabLockManager(1, storage, cf1);
      const manager2 = createTabLockManager(2, storage, cf2);

      const lostCb = vi.fn();
      manager1.onLockLost(lostCb);

      try {
        await manager1.acquireLock();
        expect(manager1.isLockHeld()).toBe(true);

        // Simulate stale lock so tab 2 can acquire
        storage._store.set('activeTabLock', {
          tabId: 1,
          timestamp: Date.now() - 6000,
        });

        await manager2.acquireLock();

        // The broadcast from tab 2 should trigger lockLost on tab 1
        expect(lostCb).toHaveBeenCalled();
        expect(manager1.isLockHeld()).toBe(false);
      } finally {
        manager1.destroy();
        manager2.destroy();
      }
    });
  });

  describe('onLockAvailable callback', () => {
    it('fires when the holding tab releases the lock via broadcast', async () => {
      const [cf1, cf2] = createConnectedChannelPair();
      const manager1 = createTabLockManager(1, storage, cf1);
      const manager2 = createTabLockManager(2, storage, cf2);

      const availableCb = vi.fn();
      manager2.onLockAvailable(availableCb);

      try {
        await manager1.acquireLock();
        manager1.releaseLock();

        expect(availableCb).toHaveBeenCalled();
      } finally {
        manager1.destroy();
        manager2.destroy();
      }
    });
  });

  describe('destroy', () => {
    it('releases lock and cleans up', async () => {
      const manager = createTabLockManager(1, storage);
      await manager.acquireLock();
      expect(manager.isLockHeld()).toBe(true);

      manager.destroy();
      expect(manager.isLockHeld()).toBe(false);
    });
  });
});
