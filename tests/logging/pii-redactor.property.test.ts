// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { redactPII, REDACTED } from '../../src/logging/pii-redactor';

// Known PII values: >= 3 chars (shorter values are ignored by design) and never
// a substring of the redaction marker itself (the old generator produced "ED",
// which is inside "[REDACTED]" and made the test flaky).
const arbKnown = fc
  .stringMatching(/^[A-Za-z][A-Za-z ]{2,15}$/)
  .map((s) => s.trim())
  .filter((s) => s.length >= 3 && !REDACTED.toLowerCase().includes(s.toLowerCase()));

const arbFiller = fc.constantFrom('filled field', 'step ok', 'clicked add row', 'page=passenger');

describe('redactPII properties', () => {
  it('every known value is removed (case-insensitive)', () => {
    fc.assert(
      fc.property(fc.array(arbKnown, { minLength: 1, maxLength: 5 }), arbFiller, (known, filler) => {
        const uniq = [...new Set(known)].filter((k) => !filler.toLowerCase().includes(k.toLowerCase()));
        if (!uniq.length) return;
        const input = uniq.map((k, i) => `${filler} ${i % 2 ? k.toUpperCase() : k}`).join(' ');
        const out = redactPII(input, uniq).toLowerCase();
        for (const k of uniq) {
          // Replace markers with a separator so text on either side can't join into a false match.
          expect(out.replaceAll(REDACTED.toLowerCase(), '\u0000')).not.toContain(k.toLowerCase());
        }
      }),
      { numRuns: 300 },
    );
  });

  it('random phone / Aadhaar / PAN never survive', () => {
    const phone = fc.integer({ min: 6_000_000_000, max: 9_999_999_999 }).map(String);
    const aadhaar = fc.bigInt({ min: 100000000000n, max: 999999999999n }).map(String);
    const pan = fc
      .tuple(
        fc.stringMatching(/^[A-Z]{5}$/),
        fc.integer({ min: 1000, max: 9999 }),
        fc.stringMatching(/^[A-Z]$/),
      )
      .map(([a, b, c]) => `${a}${b}${c}`);
    fc.assert(
      fc.property(phone, aadhaar, pan, (ph, ad, pn) => {
        const out = redactPII(`mob ${ph}; uid ${ad}; pan ${pn.toLowerCase()}`, []);
        expect(out).not.toContain(ph);
        expect(out).not.toContain(ad);
        expect(out.toLowerCase()).not.toContain(pn.toLowerCase());
      }),
    );
  });

  it('non-PII text is preserved', () => {
    fc.assert(
      fc.property(arbFiller, (f) => {
        expect(redactPII(f, [])).toBe(f);
      }),
    );
  });
});
