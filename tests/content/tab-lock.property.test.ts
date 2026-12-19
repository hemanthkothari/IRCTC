import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  createTabLockManager,
  type LockStorageBackend,
  type LockChannel,
  type ChannelFactory,
} from '../../src/content/tab-lock';
import type { LockMessage } from '../../src/types/index';

/**
 * **Validates: Requirements 18.1, 18.2, 18.4, 18.5**
 *
 * Property 13: Active tab lock mutual exclusion
 *
 * Simulate sequences of acquire/release/heartbeat/transfer from multiple tabs.
 * Verify at most one tab holds lock at any time.
 * Verify stale lock (>5s) is available for acquisition.
 */

// --- Helpers ---

/** In-memory storage backend shared across tabs. */
function createSharedStorage(): LockStorageBackend {
  const store = new Map<string, { tabId: number; timestamp: number }>();
  return {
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

/** Creates a pair of connected channels that relay messages to each other. */
function createConnectedChannels(count: number): ChannelFactory[] {
  const channels: LockChannel[] = [];

  function broadcast(sender: LockChannel, msg: LockMessage) {
    for (const ch of channels) {
      if (ch !== sender && ch.onmessage) {
        ch.onmessage({ data: msg });
      }
    }
  }

  const factories: ChannelFactory[] = [];
  for (let i = 0; i < count; i++) {
    factories.push(() => {
      const ch: LockChannel = {
        postMessage(msg: LockMessage) {
          broadcast(ch, msg);
        },
        onmessage: null,
        close() {},
      };
      channels.push(ch);
      return ch;
    });
  }
  return factories;
}

// Action types for the property test
type Action =
  | { type: 'acquire'; tabIndex: number }
  | { type: 'release'; tabIndex: number }
  | { type: 'transfer'; fromIndex: number; toIndex: number };

describe('Property 13: Active tab lock mutual exclusion', () => {
  it('at most one tab holds the lock at any time after a sequence of acquire/release/transfer', async () => {
    const numTabs = 3;

    const actionArb: fc.Arbitrary<Action> = fc.oneof(
      fc.record({
        type: fc.constant('acquire' as const),
        tabIndex: fc.integer({ min: 0, max: numTabs - 1 }),
      }),
      fc.record({
        type: fc.constant('release' as const),
        tabIndex: fc.integer({ min: 0, max: numTabs - 1 }),
      }),
      fc.record({
        type: fc.constant('transfer' as const),
        fromIndex: fc.integer({ min: 0, max: numTabs - 1 }),
        toIndex: fc.integer({ min: 0, max: numTabs - 1 }),
      }),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.array(actionArb, { minLength: 1, maxLength: 30 }),
        async (actions) => {
          const storage = createSharedStorage();
          const channelFactories = createConnectedChannels(numTabs);
          const tabIds = [100, 200, 300];
          const managers = tabIds.map((id, i) =>
            createTabLockManager(id, storage, channelFactories[i]),
          );

          try {
            for (const action of actions) {
              switch (action.type) {
                case 'acquire':
                  await managers[action.tabIndex].acquireLock();
                  break;
                case 'release':
                  managers[action.tabIndex].releaseLock();
                  break;
                case 'transfer':
                  if (managers[action.fromIndex].isLockHeld()) {
                    await managers[action.fromIndex].transferLock(tabIds[action.toIndex]);
                  }
                  break;
              }

              // Invariant: at most one tab holds the lock
              const holders = managers.filter((m) => m.isLockHeld());
              expect(holders.length).toBeLessThanOrEqual(1);
            }
          } finally {
            for (const m of managers) m.destroy();
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('stale lock (>5s old) is available for acquisition by another tab', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 5001, max: 30000 }), // stale age in ms
        fc.integer({ min: 1, max: 1000 }),      // tab1 id
        fc.integer({ min: 1001, max: 2000 }),   // tab2 id
        async (staleAge, tab1Id, tab2Id) => {
          // Simulate a stale lock left by tab1
          const storage = createSharedStorage();
          const staleTimestamp = Date.now() - staleAge;
          await storage.set('activeTabLock', { tabId: tab1Id, timestamp: staleTimestamp });

          const manager2 = createTabLockManager(tab2Id, storage);

          try {
            const acquired = await manager2.acquireLock();
            expect(acquired).toBe(true);
            expect(manager2.isLockHeld()).toBe(true);
          } finally {
            manager2.destroy();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
