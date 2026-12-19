// ============================================================
// PII Redactor — Pure function for stripping PII from strings
// ============================================================

const REDACTED = '[REDACTED]';

// Regex patterns for common PII formats
// Email addresses
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

// Phone numbers: 10+ consecutive digits (with optional separators)
const PHONE_REGEX = /\b\d[\d\s\-]{8,}\d\b/g;

// Aadhaar-like: exactly 12 digits (with optional spaces/dashes)
const AADHAAR_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;

// PAN card pattern: 5 letters, 4 digits, 1 letter (Indian PAN)
const PAN_REGEX = /\b[A-Z]{5}\d{4}[A-Z]\b/g;

/**
 * Redacts known PII patterns from the input string.
 *
 * 1. Replaces each known PII string (exact match) with "[REDACTED]"
 * 2. Detects and redacts common PII patterns via regex:
 *    - Email addresses
 *    - Phone numbers (10+ digits)
 *    - Aadhaar-like numbers (12 digits)
 *    - PAN card patterns (ABCDE1234F)
 *
 * Non-PII portions of the string are preserved.
 */
export function redactPII(input: string, knownPIIPatterns: string[]): string {
  let result = input;

  // First pass: replace known PII patterns (longest first to avoid partial matches)
  const sorted = [...knownPIIPatterns]
    .filter((p) => p.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const pattern of sorted) {
    // Escape special regex characters in the pattern
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'g'), REDACTED);
  }

  // Second pass: regex-based PII detection
  result = result.replace(EMAIL_REGEX, REDACTED);
  result = result.replace(AADHAAR_REGEX, REDACTED);
  result = result.replace(PAN_REGEX, REDACTED);
  result = result.replace(PHONE_REGEX, REDACTED);

  return result;
}
