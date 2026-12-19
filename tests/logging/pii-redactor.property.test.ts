// Feature: irctc-booking-extension, Property 10: PII redaction completeness
// **Validates: Requirements 15.2**

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { redactPII } from '../../src/logging/pii-redactor';

const REDACTED = '[REDACTED]';

// --- Arbitrary generators ---

/** Generates a non-empty alphanumeric PII-like string (e.g. a name or ID) */
const arbPIIPattern = fc.stringOf(
  fc.constantFrom(...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '.split('')),
  { minLength: 2, maxLength: 20 },
).filter((s) => s.trim().length >= 2);

/** Generates a safe non-PII filler that won't accidentally match PII regexes */
const arbNonPIIFiller = fc.constantFrom(
  'action completed',
  'field detected',
  'page loaded',
  'form submitted',
  'retry triggered',
  'DOM ready',
  'click event',
  'status ok',
);

// ============================================================
// Property 10: PII redaction completeness
// **Validates: Requirements 15.2**
// ============================================================

describe('Property 10: PII redaction completeness', () => {
  it('known PII patterns are fully removed from output', () => {
    fc.assert(
      fc.property(
        arbPIIPattern,
        arbNonPIIFiller,
        (pii, filler) => {
          const input = `${filler} ${pii} ${filler}`;
          const result = redactPII(input, [pii]);
          expect(result).not.toContain(pii);
          expect(result).toContain(REDACTED);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('multiple known PII patterns are all removed', () => {
    fc.assert(
      fc.property(
        fc.array(arbPIIPattern, { minLength: 1, maxLength: 5 }),
        arbNonPIIFiller,
        (piiList, filler) => {
          // Deduplicate and filter out patterns that are substrings of filler
          const uniquePII = [...new Set(piiList)].filter(
            (p) => !filler.includes(p) && p.trim().length >= 2,
          );
          if (uniquePII.length === 0) return; // skip degenerate case

          const input = uniquePII.map((p) => `${filler} ${p}`).join(' ');
          const result = redactPII(input, uniquePII);

          for (const pii of uniquePII) {
            expect(result).not.toContain(pii);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('non-PII portions of the string are preserved', () => {
    fc.assert(
      fc.property(
        arbPIIPattern,
        arbNonPIIFiller,
        arbNonPIIFiller,
        (pii, prefix, suffix) => {
          // Skip cases where PII is a substring of the filler (would corrupt filler)
          if (prefix.includes(pii) || suffix.includes(pii)) return;

          const input = `${prefix}|${pii}|${suffix}`;
          const result = redactPII(input, [pii]);
          // The prefix and suffix should still be present
          expect(result).toContain(prefix);
          expect(result).toContain(suffix);
          // The separator should still be present
          expect(result).toContain('|');
        },
      ),
      { numRuns: 200 },
    );
  });

  it('email addresses are redacted via regex', () => {
    // Generate realistic emails (alphanumeric local part + domain)
    const arbRealisticEmail = fc.tuple(
      fc.stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789'.split('')), { minLength: 2, maxLength: 10 }),
      fc.stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')), { minLength: 2, maxLength: 8 }),
      fc.constantFrom('com', 'org', 'net', 'in', 'co.in'),
    ).map(([local, domain, tld]) => `${local}@${domain}.${tld}`);

    fc.assert(
      fc.property(
        arbRealisticEmail,
        arbNonPIIFiller,
        (email, filler) => {
          const input = `${filler} ${email} ${filler}`;
          const result = redactPII(input, []);
          expect(result).not.toContain(email);
          expect(result).toContain(REDACTED);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('PAN card patterns are redacted via regex', () => {
    // PAN format: 5 uppercase letters, 4 digits, 1 uppercase letter
    const arbPAN = fc.tuple(
      fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), { minLength: 5, maxLength: 5 }),
      fc.stringOf(fc.constantFrom(...'0123456789'.split('')), { minLength: 4, maxLength: 4 }),
      fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')),
    ).map(([letters, digits, last]) => `${letters}${digits}${last}`);

    fc.assert(
      fc.property(
        arbPAN,
        arbNonPIIFiller,
        (pan, filler) => {
          const input = `${filler} ${pan} ${filler}`;
          const result = redactPII(input, []);
          expect(result).not.toContain(pan);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('empty known PII patterns array still applies regex redaction', () => {
    const input = 'contact user@example.com for details';
    const result = redactPII(input, []);
    expect(result).not.toContain('user@example.com');
    expect(result).toContain(REDACTED);
  });

  it('returns input unchanged when no PII is present', () => {
    const input = 'page loaded successfully in DOM';
    const result = redactPII(input, []);
    expect(result).toBe(input);
  });
});
