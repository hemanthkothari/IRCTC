// Feature: irctc-booking-extension, Property 6: Interaction delay stays within configured bounds
// Feature: irctc-booking-extension, Property 7: Auto-fill duration estimation within performance targets

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  keystrokeDelay,
  fieldDelay,
  resolvePreset,
  randomDelay,
  estimateTotalDuration,
  estimateSearchFormDuration,
} from '../../src/autofill/delay-calculator';
import { AutoFillSettings, TYPING_SPEED_PRESETS } from '../../src/types/index';

// --- Arbitrary generators ---

/** Generates valid AutoFillSettings with min <= max and min >= 0 */
const arbAutoFillSettings = (tatkalMode: boolean): fc.Arbitrary<AutoFillSettings> =>
  fc.record({
    keystrokeDelayMin: fc.integer({ min: 0, max: 300 }),
    keystrokeDelayMax: fc.integer({ min: 0, max: 500 }),
    fieldDelayMin: fc.integer({ min: 0, max: 1200 }),
    fieldDelayMax: fc.integer({ min: 0, max: 2000 }),
    typingSpeedPreset: fc.constant('custom' as const),
    tatkalMode: fc.constant(tatkalMode),
    autocompleteTimeout: fc.constant(3000),
  }).filter(
    (s) => s.keystrokeDelayMin <= s.keystrokeDelayMax && s.fieldDelayMin <= s.fieldDelayMax
  );

// ============================================================
// Property 6: Interaction delay stays within configured bounds
// **Validates: Requirements 12.1, 12.2, 12.5, 12.6, 13.4**
// ============================================================

describe('Property 6: Interaction delay stays within configured bounds', () => {
  it('keystrokeDelay returns value in [min, max]', () => {
    fc.assert(
      fc.property(arbAutoFillSettings(false), (settings) => {
        const delay = keystrokeDelay(settings);
        expect(delay).toBeGreaterThanOrEqual(settings.keystrokeDelayMin);
        expect(delay).toBeLessThanOrEqual(settings.keystrokeDelayMax);
      }),
      { numRuns: 200 }
    );
  });

  it('fieldDelay returns value in [min, max]', () => {
    fc.assert(
      fc.property(arbAutoFillSettings(false), (settings) => {
        const delay = fieldDelay(settings);
        expect(delay).toBeGreaterThanOrEqual(settings.fieldDelayMin);
        expect(delay).toBeLessThanOrEqual(settings.fieldDelayMax);
      }),
      { numRuns: 200 }
    );
  });

  it('tatkalMode returns minimum values for keystrokeDelay', () => {
    fc.assert(
      fc.property(arbAutoFillSettings(true), (settings) => {
        const delay = keystrokeDelay(settings);
        expect(delay).toBe(settings.keystrokeDelayMin);
      }),
      { numRuns: 200 }
    );
  });

  it('tatkalMode returns minimum values for fieldDelay', () => {
    fc.assert(
      fc.property(arbAutoFillSettings(true), (settings) => {
        const delay = fieldDelay(settings);
        expect(delay).toBe(settings.fieldDelayMin);
      }),
      { numRuns: 200 }
    );
  });

  it('resolvePreset matches predefined ranges for all presets', () => {
    const presets = ['slow', 'medium', 'fast', 'instant'] as const;
    for (const preset of presets) {
      const resolved = resolvePreset(preset);
      const expected = TYPING_SPEED_PRESETS[preset];
      expect(resolved).toEqual(expected);
    }
  });

  it('randomDelay returns value in [min, max] for arbitrary ranges', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        (a, b) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const result = randomDelay(min, max);
          expect(result).toBeGreaterThanOrEqual(min);
          expect(result).toBeLessThanOrEqual(max);
        }
      ),
      { numRuns: 200 }
    );
  });
});

// ============================================================
// Property 7: Auto-fill duration estimation within performance targets
// **Validates: Requirements 13.1, 13.2, 13.3**
// ============================================================

describe('Property 7: Auto-fill duration estimation within performance targets', () => {
  it('estimateTotalDuration for 1-4 passengers with default settings ≤ 8000ms', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), (passengerCount) => {
        const defaultSettings: AutoFillSettings = {
          keystrokeDelayMin: 80,
          keystrokeDelayMax: 180,
          fieldDelayMin: 400,
          fieldDelayMax: 800,
          typingSpeedPreset: 'medium',
          tatkalMode: false,
          autocompleteTimeout: 3000,
        };
        const duration = estimateTotalDuration(passengerCount, defaultSettings);
        expect(duration).toBeLessThanOrEqual(8000);
      }),
      { numRuns: 100 }
    );
  });

  it('tatkal mode estimate for 1-4 passengers ≤ 5000ms', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), (passengerCount) => {
        const tatkalSettings: AutoFillSettings = {
          keystrokeDelayMin: 80,
          keystrokeDelayMax: 180,
          fieldDelayMin: 400,
          fieldDelayMax: 800,
          typingSpeedPreset: 'medium',
          tatkalMode: true,
          autocompleteTimeout: 3000,
        };
        const duration = estimateTotalDuration(passengerCount, tatkalSettings);
        expect(duration).toBeLessThanOrEqual(5000);
      }),
      { numRuns: 100 }
    );
  });

  it('search form estimate with default settings ≤ 3000ms', () => {
    const defaultSettings: AutoFillSettings = {
      keystrokeDelayMin: 80,
      keystrokeDelayMax: 180,
      fieldDelayMin: 400,
      fieldDelayMax: 800,
      typingSpeedPreset: 'medium',
      tatkalMode: false,
      autocompleteTimeout: 3000,
    };
    const duration = estimateSearchFormDuration(defaultSettings);
    expect(duration).toBeLessThanOrEqual(3000);
  });
});
