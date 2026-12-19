// ============================================================
// Delay Calculator — Pure functions for computing interaction delays
// ============================================================

import {
  AutoFillSettings,
  TypingSpeedPreset,
  TYPING_SPEED_PRESETS,
} from '../types/index';

/**
 * Returns a random integer in [min, max] (inclusive).
 * If min === max, returns that value directly.
 */
export function randomDelay(min: number, max: number): number {
  if (min === max) return min;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Computes a single keystroke delay based on settings.
 * In tatkalMode, returns the minimum of the range for speed.
 */
export function keystrokeDelay(settings: AutoFillSettings): number {
  if (settings.tatkalMode) {
    return settings.keystrokeDelayMin;
  }
  return randomDelay(settings.keystrokeDelayMin, settings.keystrokeDelayMax);
}

/**
 * Computes a single field-to-field delay based on settings.
 * In tatkalMode, returns the minimum of the range for speed.
 */
export function fieldDelay(settings: AutoFillSettings): number {
  if (settings.tatkalMode) {
    return settings.fieldDelayMin;
  }
  return randomDelay(settings.fieldDelayMin, settings.fieldDelayMax);
}

/**
 * Resolves a typing speed preset to its predefined delay ranges.
 */
export function resolvePreset(
  preset: Exclude<TypingSpeedPreset, 'custom'>
): { keystrokeMin: number; keystrokeMax: number; fieldMin: number; fieldMax: number } {
  return TYPING_SPEED_PRESETS[preset];
}

/**
 * Estimates total auto-fill duration in milliseconds.
 *
 * The model estimates the time for the auto-fill engine to populate a passenger form.
 * It accounts for:
 * - Keystroke delays for typed characters (name, age, contact fields)
 * - Field transition delays between major field groups (between passengers, between contact fields)
 * - Dropdown selections are near-instant (single click)
 *
 * Uses midpoint of delay ranges for normal mode, minimum for tatkal mode.
 */
export function estimateTotalDuration(
  passengerCount: number,
  settings: AutoFillSettings
): number {
  const keystrokeMs = settings.tatkalMode
    ? settings.keystrokeDelayMin
    : (settings.keystrokeDelayMin + settings.keystrokeDelayMax) / 2;

  const fieldMs = settings.tatkalMode
    ? settings.fieldDelayMin
    : (settings.fieldDelayMin + settings.fieldDelayMax) / 2;

  // Per passenger: name ~5 chars + age ~2 chars = 7 keystrokes
  // 3 dropdown selections (gender, berth, food) at ~50ms each effective
  const keystrokesPerPassenger = 7;
  const dropdownTimePerPassenger = 100; // 3 dropdowns × ~33ms each

  // Contact fields: mobile ~8 chars
  const contactKeystrokes = 8;

  const totalKeystrokes = passengerCount * keystrokesPerPassenger + contactKeystrokes;

  // Field delays: one between each passenger block + one before contact
  const fieldTransitions = passengerCount; // between passengers + before contact

  return Math.ceil(
    totalKeystrokes * keystrokeMs +
    fieldTransitions * fieldMs +
    passengerCount * dropdownTimePerPassenger
  );
}

/**
 * Estimates search form auto-fill duration in milliseconds.
 * Excludes station autocomplete wait time per requirements.
 */
export function estimateSearchFormDuration(settings: AutoFillSettings): number {
  const keystrokeMs = settings.tatkalMode
    ? settings.keystrokeDelayMin
    : (settings.keystrokeDelayMin + settings.keystrokeDelayMax) / 2;

  const fieldMs = settings.tatkalMode
    ? settings.fieldDelayMin
    : (settings.fieldDelayMin + settings.fieldDelayMax) / 2;

  // 2 station fields (~4 chars each typed) + class dropdown + quota dropdown = 4 fields, ~8 keystrokes
  // Field delays apply between fields (3 transitions for 4 fields)
  const totalKeystrokes = 8;
  const fieldTransitions = 3;

  return Math.ceil(totalKeystrokes * keystrokeMs + fieldTransitions * fieldMs);
}
