import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  StorageManager,
  StorageQuotaError,
  type ChromeStorageBackend,
} from '../../src/storage/storage-manager';

/** Creates a simple in-memory mock of chrome.storage.local. */
function createMockBackend(): ChromeStorageBackend & { _store: Record<string, unknown> } {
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

    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },

    async remove(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      for (const k of keyArr) delete store[k];
    },

    async clear() {
      for (const k of Object.keys(store)) delete store[k];
    },

    async getBytesInUse(_keys?: string | string[] | null) {
      const json = JSON.stringify(store);
      return new TextEncoder().encode(json).byteLength;
    },
  };
}

describe('StorageManager', () => {
  let backend: ReturnType<typeof createMockBackend>;
  let manager: StorageManager;

  beforeEach(() => {
    backend = createMockBackend();
    manager = new StorageManager(backend);
  });

  // --- get ---

  describe('get', () => {
    it('should return null for a missing key', async () => {
      const result = await manager.get('nonexistent');
      expect(result).toBeNull();
    });

    it('should return the stored value', async () => {
      backend._store['myKey'] = { hello: 'world' };
      const result = await manager.get<{ hello: string }>('myKey');
      expect(result).toEqual({ hello: 'world' });
    });

    it('should return null and log on backend error', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.get = async () => { throw new Error('read failure'); };

      const result = await manager.get('key');
      expect(result).toBeNull();
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  // --- set ---

  describe('set', () => {
    it('should store a value', async () => {
      await manager.set('foo', 42);
      expect(backend._store['foo']).toBe(42);
    });

    it('should overwrite an existing value', async () => {
      await manager.set('foo', 'old');
      await manager.set('foo', 'new');
      expect(backend._store['foo']).toBe('new');
    });

    it('should throw StorageQuotaError on quota exceeded (DOMException)', async () => {
      backend.set = async () => {
        const err = new DOMException('Quota exceeded', 'QuotaExceededError');
        throw err;
      };

      await expect(manager.set('key', 'val')).rejects.toThrow(StorageQuotaError);
    });

    it('should throw StorageQuotaError when error message contains "quota"', async () => {
      backend.set = async () => { throw new Error('QUOTA_BYTES quota exceeded'); };

      await expect(manager.set('key', 'val')).rejects.toThrow(StorageQuotaError);
    });

    it('should re-throw non-quota errors as-is', async () => {
      backend.set = async () => { throw new Error('network failure'); };

      await expect(manager.set('key', 'val')).rejects.toThrow('network failure');
    });
  });

  // --- remove ---

  describe('remove', () => {
    it('should remove a key', async () => {
      backend._store['toRemove'] = 'data';
      await manager.remove('toRemove');
      expect(backend._store['toRemove']).toBeUndefined();
    });

    it('should not throw when removing a nonexistent key', async () => {
      await expect(manager.remove('ghost')).resolves.toBeUndefined();
    });

    it('should propagate backend errors', async () => {
      backend.remove = async () => { throw new Error('remove failed'); };
      await expect(manager.remove('key')).rejects.toThrow('remove failed');
    });
  });

  // --- clearAll ---

  describe('clearAll', () => {
    it('should clear all stored data', async () => {
      backend._store['a'] = 1;
      backend._store['b'] = 2;
      await manager.clearAll();
      expect(Object.keys(backend._store)).toHaveLength(0);
    });

    it('should propagate backend errors', async () => {
      backend.clear = async () => { throw new Error('clear failed'); };
      await expect(manager.clearAll()).rejects.toThrow('clear failed');
    });
  });

  // --- getUsage ---

  describe('getUsage', () => {
    it('should return zero usage for empty storage', async () => {
      const usage = await manager.getUsage();
      expect(usage.usedBytes).toBe(2); // "{}" is 2 bytes
      expect(usage.quotaBytes).toBe(10 * 1024 * 1024);
      expect(usage.percentUsed).toBeGreaterThanOrEqual(0);
    });

    it('should compute percentUsed correctly', async () => {
      // Use a custom quota for easy math
      const smallManager = new StorageManager(backend, 1000);
      backend._store['data'] = 'x'.repeat(100);

      const usage = await smallManager.getUsage();
      expect(usage.quotaBytes).toBe(1000);
      expect(usage.usedBytes).toBeGreaterThan(0);
      expect(usage.percentUsed).toBeCloseTo(
        (usage.usedBytes / 1000) * 100,
        1
      );
    });

    it('should return fallback on backend error', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.getBytesInUse = async () => { throw new Error('fail'); };

      const usage = await manager.getUsage();
      expect(usage.usedBytes).toBe(0);
      expect(usage.percentUsed).toBe(0);
      spy.mockRestore();
    });
  });

  // --- checkQuota ---

  describe('checkQuota', () => {
    it('should return true when there is plenty of room', async () => {
      const result = await manager.checkQuota(100);
      expect(result).toBe(true);
    });

    it('should return false when estimated bytes exceed quota', async () => {
      const tinyManager = new StorageManager(backend, 50);
      const result = await tinyManager.checkQuota(100);
      expect(result).toBe(false);
    });

    it('should warn when projected usage exceeds 80%', async () => {
      const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // quota = 1000, current ~2 bytes ("{}"), writing 810 → ~81.2%
      const smallManager = new StorageManager(backend, 1000);
      const result = await smallManager.checkQuota(810);
      expect(result).toBe(true);
      expect(spy).toHaveBeenCalledWith(
        expect.stringContaining('exceed 80%')
      );
      spy.mockRestore();
    });

    it('should not warn when projected usage is under 80%', async () => {
      const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const smallManager = new StorageManager(backend, 10000);
      await smallManager.checkQuota(100);
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  // --- quota exceeded preserves existing data ---

  describe('quota exceeded preserves existing data', () => {
    it('should not corrupt existing data when set fails with quota error', async () => {
      // Store some data first
      await manager.set('existing', { important: true });
      expect(backend._store['existing']).toEqual({ important: true });

      // Now make all subsequent writes fail with quota error
      backend.set = async () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };

      // The failing write should throw but not touch existing data
      await expect(manager.set('newKey', 'big data')).rejects.toThrow(StorageQuotaError);
      expect(backend._store['existing']).toEqual({ important: true });
      expect(backend._store['newKey']).toBeUndefined();
    });
  });
});
