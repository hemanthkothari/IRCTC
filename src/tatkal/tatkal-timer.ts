// ============================================================
// Tatkal Timer — IST-based countdown for Tatkal booking windows
// ============================================================

/** IST is UTC+5:30 */
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the current time in IST regardless of system timezone.
 * Computes IST by applying +5:30 offset to UTC.
 */
export function getCurrentIST(now?: Date): Date {
  const utcNow = now ?? new Date();
  return new Date(utcNow.getTime() + IST_OFFSET_MS);
}

/**
 * Returns the opening time as a UTC Date for today's Tatkal window.
 *
 * Both Tatkal and Premium Tatkal share the same opening times:
 * - AC classes: 10:00 AM IST
 * - NonAC classes: 11:00 AM IST
 *
 * The returned Date is in UTC but represents the IST opening moment.
 */
export function getOpeningTime(
  classType: 'AC' | 'NonAC',
  _quotaType: 'Tatkal' | 'PremiumTatkal',
  now?: Date
): Date {
  const utcNow = now ?? new Date();

  // Get today's date in IST
  const istNow = new Date(utcNow.getTime() + IST_OFFSET_MS);

  // Opening hour in IST: AC = 10:00, NonAC = 11:00
  const openingHourIST = classType === 'AC' ? 10 : 11;

  // Build the opening time in IST (using UTC methods on the IST-shifted date)
  const istOpening = new Date(Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate(),
    openingHourIST,
    0,
    0,
    0
  ));

  // Convert back to UTC by subtracting IST offset
  return new Date(istOpening.getTime() - IST_OFFSET_MS);
}

/**
 * Returns milliseconds remaining until the Tatkal window opens.
 * Positive = window not yet open, zero or negative = window is open.
 */
export function getTimeRemaining(
  classType: 'AC' | 'NonAC',
  quotaType: 'Tatkal' | 'PremiumTatkal',
  now?: Date
): number {
  const utcNow = now ?? new Date();
  const opening = getOpeningTime(classType, quotaType, utcNow);
  return opening.getTime() - utcNow.getTime();
}

/**
 * Returns true if the Tatkal booking window is currently open.
 */
export function isWindowOpen(
  classType: 'AC' | 'NonAC',
  quotaType: 'Tatkal' | 'PremiumTatkal',
  now?: Date
): boolean {
  return getTimeRemaining(classType, quotaType, now) <= 0;
}
