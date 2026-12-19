// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  normalizePassenger,
  validateGlobals,
  validateIdProof,
  validatePassenger,
  validateProfileV2,
  isValidDate,
} from '../../src/profiles/profile-validator';
import { defaultGlobals } from '../../src/vault/vault-data';
import { passenger, profile } from './fixtures';

const fields = (errs: { field: string }[]) => errs.map((e) => e.field);

describe('validatePassenger', () => {
  it('accepts a valid passenger', () => expect(validatePassenger(passenger())).toEqual([]));
  it.each([
    ['AB', false],
    ['Abc', true],
    ['A. B. Kumar', true],
    ['Seventeen letters', false],
    ['Ravi2', false],
    ['...', false],
  ])('name %s valid=%s', (name, ok) => {
    expect(fields(validatePassenger(passenger({ name }))).includes('name')).toBe(!ok);
  });
  it('age 0–125 integers only', () => {
    for (const age of [0, 5, 125]) expect(validatePassenger(passenger({ age }))).toEqual([]);
    for (const age of [-1, 126, 3.5, NaN])
      expect(fields(validatePassenger(passenger({ age })))).toContain('age');
  });
  it('rejects non-objects and bad enums', () => {
    expect(validatePassenger(null)).toHaveLength(1);
    expect(fields(validatePassenger({ ...passenger(), gender: 'X' }))).toContain('gender');
    expect(fields(validatePassenger({ ...passenger(), foodChoice: 'Pizza' }))).toContain('foodChoice');
  });
  it('age < 5 forces No Berth Required on normalisation', () => {
    const n = normalizePassenger(passenger({ age: 3, berthPreference: 'Upper' }) as never, 'x', 9);
    expect(n.berthPreference).toBe('No Berth Required');
    expect(normalizePassenger(passenger({ age: 5 }) as never, 'x', 9).berthPreference).toBe('Lower');
  });
  it('normalisation drops unknown keys', () => {
    const n = normalizePassenger({ ...passenger(), password: 'x', evil: 1 } as never, 'x', 1);
    expect(Object.keys(n).sort()).toEqual([
      'age',
      'berthPreference',
      'foodChoice',
      'gender',
      'id',
      'idProof',
      'name',
      'nationality',
      'updatedAt',
    ]);
  });
});

describe('ID proof formats', () => {
  it.each([
    ['Aadhaar', '123412341234', true],
    ['Aadhaar', '1234 1234 1234', true],
    ['Aadhaar', '1234', false],
    ['PAN Card', 'ABCDE1234F', true],
    ['PAN Card', 'abcde1234f', true],
    ['PAN Card', 'ABCD1234F', false],
    ['Passport', 'K1234567', true],
    ['Passport', 'K123456', false],
    ['Voter ID', 'ABC1234567', true],
    ['Voter ID', 'AB1234567', false],
    ['Driving License', 'MH12 20110012345', true],
    ['Driving License', 'x', false],
  ])('%s %s → %s', (type, number, ok) => {
    expect(validateIdProof({ type, number }).length === 0).toBe(ok);
  });
});

describe('validateProfileV2', () => {
  const known = new Set(['p1', 'p2']);
  it('accepts a valid profile', () => expect(validateProfileV2(profile(), known)).toEqual([]));
  it('1–6 passengers, known + unique', () => {
    expect(fields(validateProfileV2(profile({ passengerIds: [] }), known))).toContain('passengerIds');
    expect(fields(validateProfileV2(profile({ passengerIds: ['p1', 'p1'] }), known))).toContain(
      'passengerIds',
    );
    expect(fields(validateProfileV2(profile({ passengerIds: ['zz'] }), known))).toContain('passengerIds');
    expect(
      fields(validateProfileV2(profile({ passengerIds: ['1', '2', '3', '4', '5', '6', '7'] }))),
    ).toContain('passengerIds');
  });
  it('station codes 1–5 uppercase letters, distinct', () => {
    const bad = profile();
    bad.journey.sourceStation.code = 'ndls';
    expect(fields(validateProfileV2(bad, known))).toContain('journey.sourceStation.code');
    const same = profile();
    same.journey.destinationStation.code = 'NDLS';
    expect(fields(validateProfileV2(same, known))).toContain('journey.destinationStation.code');
  });
  it('mobile, email, trains, date', () => {
    expect(
      fields(validateProfileV2(profile({ contact: { mobile: '5123456789', email: '' } }), known)),
    ).toContain('contact.mobile');
    expect(validateProfileV2(profile({ contact: { mobile: '9123456789', email: 'a@b.in' } }), known)).toEqual(
      [],
    );
    expect(fields(validateProfileV2(profile({ contact: { mobile: '', email: 'nope' } }), known))).toContain(
      'contact.email',
    );
    expect(fields(validateProfileV2(profile({ preferredTrains: ['1234'] }), known))).toContain(
      'preferredTrains',
    );
    expect(isValidDate('29/02/2028')).toBe(true);
    expect(isValidDate('30/02/2028')).toBe(false);
  });
});

describe('validateGlobals', () => {
  it('defaults are valid; bad username flagged', () => {
    expect(validateGlobals(defaultGlobals())).toEqual([]);
    expect(fields(validateGlobals({ ...defaultGlobals(), irctcUsername: 'has space' }))).toContain(
      'irctcUsername',
    );
  });
});

describe('property: random valid passengers validate', () => {
  it('holds', () => {
    const name = fc
      .stringMatching(/^[A-Za-z][A-Za-z .]{2,15}$/)
      .filter((n) => n.trim().replace(/\s+/g, ' ').length >= 3);
    fc.assert(
      fc.property(name, fc.integer({ min: 0, max: 125 }), (n, age) => {
        expect(validatePassenger(passenger({ name: n, age }))).toEqual([]);
      }),
    );
  });
});
