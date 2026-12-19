// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { redactPII, REDACTED } from '../../src/logging/pii-redactor';

describe('redactPII patterns', () => {
  it.each([
    ['email a.b@example.co.in done', 'a.b@example.co.in'],
    ['mobile 9876543210', '9876543210'],
    ['phone +91 98765 43210', '98765 43210'],
    ['PNR 4521367890 booked', '4521367890'],
    ['aadhaar 1234 5678 9012', '1234 5678 9012'],
    ['pan abcde1234f', 'abcde1234f'],
    ['PAN ABCDE1234F', 'ABCDE1234F'],
    ['passport K1234567', 'K1234567'],
    ['voter ABC1234567', 'ABC1234567'],
    ['dl MH12 20110012345', 'MH12 20110012345'],
    ['dl DL-0420110149646', 'DL-0420110149646'],
  ])('%s', (input, secret) => {
    const out = redactPII(input, []);
    expect(out).not.toContain(secret);
    expect(out).toContain(REDACTED);
  });

  it('structured key=value names are redacted', () => {
    expect(redactPII('name=Asha passenger: "Ravi Kumar" username=asha_r', [])).toBe(
      `name=${REDACTED} passenger: ${REDACTED} username=${REDACTED}`,
    );
  });

  it('known values redacted case-insensitively, short values ignored', () => {
    const out = redactPII('Filled ASHA RAO and ravi; ok', ['Asha Rao', 'Ravi', 'ok']);
    expect(out).toBe(`Filled ${REDACTED} and ${REDACTED}; ok`);
  });

  it('keeps ordinary text', () => {
    expect(redactPII('filled 6 fields on passenger page in 120ms', [])).toBe(
      'filled 6 fields on passenger page in 120ms',
    );
  });
});

describe('multi-word structured names', () => {
  it('redacts the rest of a capitalised name', () => {
    expect(redactPII('name=Asha Rao filled', [])).toBe(`name=${REDACTED} filled`);
  });
});
