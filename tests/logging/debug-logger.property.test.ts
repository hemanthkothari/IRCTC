// Feature: irctc-booking-extension, Property 9: Debug log circular buffer invariant
// **Validates: Requirements 15.1, 15.4**

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { createDebugLogger } from '../../src/logging/debug-logger';
import type { DebugLogEntry } from '../../src/types/index';

const MAX_ENTRIES = 500;

// --- Arbitrary generators ---

type ActionType = DebugLogEntry['actionType'];
type Outcome = DebugLogEntry['outcome'];

const arbActionType: fc.Arbitrary<ActionType> = fc.constantFrom(
  'autofill', 'dom_detection', 'notification', 'error', 'migration', 'encryption', 'lock',
);

const arbOutcome: fc.Arbitrary<Outcome> = fc.constantFrom('success', 'failure');

const arbLogInput = fc.record({
  actionType: arbActionType,
  targetPage: fc.constantFrom('/nget/train-search', '/nget/booking/psgn', '/nget/payment'),
  outcome: arbOutcome,
  details: fc.constantFrom('field filled', 'page detected', 'action completed', 'error occurred'),
  durationMs: fc.option(fc.integer({ min: 0, max: 10000 }), { nil: undefined }),
});

// ============================================================
// Property 9: Debug log circular buffer invariant
// **Validates: Requirements 15.1, 15.4**
// ============================================================

describe('Property 9: Debug log circular buffer invariant', () => {
  it('getEntries().length equals min(N, 500) after N log calls', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1200 }),
        (n) => {
          const logger = createDebugLogger([], true);

          for (let i = 0; i < n; i++) {
            logger.log({
              actionType: 'autofill',
              targetPage: '/nget/train-search',
              outcome: 'success',
              details: `action ${i}`,
            });
          }

          const entries = logger.getEntries();
          expect(entries.length).toBe(Math.min(n, MAX_ENTRIES));
        },
      ),
      { numRuns: 100 },
    );
  });

  it('entries are the most recent N (up to 500), ordered by timestamp', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 800 }),
        (n) => {
          const logger = createDebugLogger([], true);

          for (let i = 0; i < n; i++) {
            logger.log({
              actionType: 'autofill',
              targetPage: '/nget/train-search',
              outcome: 'success',
              details: `action ${i}`,
            });
          }

          const entries = logger.getEntries();
          const expectedCount = Math.min(n, MAX_ENTRIES);
          expect(entries.length).toBe(expectedCount);

          // Verify ordering: timestamps should be non-decreasing
          for (let i = 1; i < entries.length; i++) {
            expect(entries[i].timestamp).toBeGreaterThanOrEqual(entries[i - 1].timestamp);
          }

          // The last entry's details should reference the last action logged
          if (entries.length > 0) {
            const lastEntry = entries[entries.length - 1];
            expect(lastEntry.details).toBe(`action ${n - 1}`);
          }

          // If we logged more than 500, the first entry should be from action (n - 500)
          if (n > MAX_ENTRIES) {
            const firstEntry = entries[0];
            expect(firstEntry.details).toBe(`action ${n - MAX_ENTRIES}`);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('logging when disabled does not add entries', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        (n) => {
          const logger = createDebugLogger([], false); // disabled

          for (let i = 0; i < n; i++) {
            logger.log({
              actionType: 'autofill',
              targetPage: '/nget/train-search',
              outcome: 'success',
              details: `action ${i}`,
            });
          }

          expect(logger.getEntries().length).toBe(0);
        },
      ),
      { numRuns: 50 },
    );
  });
});
