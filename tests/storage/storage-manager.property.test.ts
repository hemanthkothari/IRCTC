import { describe, it, expect, vi } from 'vitest';
import fc from 'fast-check';
import {
  StorageManager,
  type ChromeStorageBackend,
} from '../../src/storage/storage-manager';

/**
 * **Validates: Requirements 20.2**
 *
 * Property 14: Storage usage calculation correctness
 *
 * For any non-negative usedBytes and positive quotaBytes where
 * usedBytes <= quotaBytes, the percentUsed returned by getUsage()
 * should equal (usedBytes / quotaBytes) * 100.
 * The warning threshold in checkQuota should trigger when projected
 * usage exceeds 80%.
 */

// --- Helpers ---

/** Creates a mock backend where getBytesInUse returns a fixed value. */
function createFixedBytesBackend(usedBytes: number): ChromeStorageBackend {
  return {
    async get() { return {}; },
    async set() {},
    async remove() {},
    async clear() {},
    async getBytesInUse() { return usedBytes; },
  };
}

describe('Property 14: Storage usage calculation correctness', () => {
  it('getUsage returns percentUsed === (usedBytes / quotaBytes) * 100', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.nat({ max: 100_000_000 }),                    // usedBytes: non-negative
        fc.integer({ min: 1, max: 100_000_000 }),        // quotaBytes: positive
        async (usedBytes, quotaBytes) => {
          const backend = createFixedBytesBackend(usedBytes);
          const manager = new StorageManager(backend, quotaBytes);

          const usage = await manager.getUsage();

          const expected = (usedBytes / quotaBytes) * 100;
          expect(usage.usedBytes).toBe(usedBytes);
          expect(usage.quotaBytes).toBe(quotaBytes);
          expect(usage.percentUsed).toBeCloseTo(expected, 10);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('checkQuota warns when projected usage exceeds 80%', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 100_000_000 }),        // quotaBytes: positive
        fc.integer({ min: 0, max: 100_000_000 }),         // usedBytes
        fc.integer({ min: 0, max: 100_000_000 }),         // estimatedBytes
        async (quotaBytes, usedBytes, estimatedBytes) => {
          // Only test cases where the write fits within quota
          const projectedUsed = usedBytes + estimatedBytes;
          if (projectedUsed > quotaBytes) return;

          const projectedPercent = (projectedUsed / quotaBytes) * 100;

          const backend = createFixedBytesBackend(usedBytes);
          const manager = new StorageManager(backend, quotaBytes);

          const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
          try {
            const result = await manager.checkQuota(estimatedBytes);
            expect(result).toBe(true);

            if (projectedPercent > 80) {
              expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining('exceed 80%')
              );
            } else {
              expect(warnSpy).not.toHaveBeenCalled();
            }
          } finally {
            warnSpy.mockRestore();
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
