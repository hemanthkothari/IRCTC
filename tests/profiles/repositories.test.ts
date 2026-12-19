// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  type RepoError,
  deletePassenger,
  deleteProfile,
  duplicateProfile,
  resolveProfile,
  savePassenger,
  saveProfile,
  setActiveProfile,
  summarizeProfiles,
  saveGlobals,
} from '../../src/profiles/repositories';
import { mergeVaultData } from '../../src/profiles/merge';
import { emptyVaultData, defaultGlobals } from '../../src/vault/vault-data';
import type { VaultData } from '../../src/types/model';
import { passenger, profile } from './fixtures';

let n = 0;
const ctx = { now: () => 1000, newId: () => `id-${++n}` };

function base(): VaultData {
  const d = emptyVaultData();
  d.passengers.p1 = passenger();
  d.passengers.p2 = passenger({ id: 'p2', name: 'Ravi Rao', gender: 'Male', idProof: undefined });
  return d;
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
    return 'OK';
  } catch (e) {
    return (e as RepoError).code;
  }
}

describe('passengers', () => {
  it('save creates with given safe id / new id, normalises', () => {
    const d = emptyVaultData();
    const r = savePassenger(d, { ...passenger(), id: '__proto__', age: 2, berthPreference: 'Upper' }, ctx);
    expect(r.passenger.id).toMatch(/^id-/);
    expect(r.passenger.berthPreference).toBe('No Berth Required');
    expect(Object.getPrototypeOf(r.data.passengers)).toBeNull();
    expect(d.passengers[r.passenger.id]).toBeUndefined(); // pure
  });
  it('save rejects invalid with VALIDATION', () => {
    expect(codeOf(() => savePassenger(emptyVaultData(), { name: 'x' }, ctx))).toBe('VALIDATION');
  });
  it('delete in use → IN_USE with profile names', () => {
    const d = saveProfile(base(), profile(), ctx).data;
    try {
      deletePassenger(d, 'p1');
      throw new Error('should fail');
    } catch (e) {
      expect((e as RepoError).code).toBe('IN_USE');
      expect((e as RepoError).details).toEqual({ profiles: ['Home trip'] });
    }
    expect(Object.keys(deletePassenger(d, 'p2').passengers)).toEqual(['p1']);
    expect(codeOf(() => deletePassenger(d, 'nope'))).toBe('NOT_FOUND');
  });
});

describe('profiles', () => {
  it('first saved profile becomes active; unknown passenger rejected', () => {
    const r = saveProfile(base(), profile(), ctx);
    expect(r.data.activeProfileId).toBe('pr1');
    expect(codeOf(() => saveProfile(base(), profile({ passengerIds: ['ghost'] }), ctx))).toBe('VALIDATION');
  });
  it('update keeps createdAt; duplicate gets new id + (copy)', () => {
    let d = saveProfile(base(), profile({ createdAt: 5 }), ctx).data;
    d = saveProfile(d, profile({ name: 'Renamed' }), { now: () => 2000, newId: ctx.newId }).data;
    expect(d.profiles.pr1.createdAt).toBe(1000);
    expect(d.profiles.pr1.updatedAt).toBe(2000);
    const dup = duplicateProfile(d, 'pr1', ctx);
    expect(dup.profile.id).not.toBe('pr1');
    expect(dup.profile.name).toBe('Renamed (copy)');
  });
  it('delete active picks another; set active NOT_FOUND', () => {
    let d = saveProfile(base(), profile(), ctx).data;
    d = saveProfile(d, profile({ id: 'pr2', name: 'Two' }), ctx).data;
    d = deleteProfile(d, 'pr1');
    expect(d.activeProfileId).toBe('pr2');
    expect(codeOf(() => setActiveProfile(d, 'pr1'))).toBe('NOT_FOUND');
  });
  it('resolve inherits globals for blank contact/payment/username', () => {
    let d = saveProfile(base(), profile(), ctx).data;
    d = saveGlobals(d, {
      ...defaultGlobals(),
      mobile: '9876543210',
      irctcUsername: 'asha_r',
      payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD' },
    }).data;
    const r = resolveProfile(d, d.profiles.pr1);
    expect(r.contact.mobile).toBe('9876543210');
    expect(r.irctcUsername).toBe('asha_r');
    expect(r.payment.method).toBe('UPI');
  });
  it('summaries carry Tatkal warnings', () => {
    let d = base();
    for (const i of [3, 4, 5])
      d.passengers[`p${i}`] = passenger({ id: `p${i}`, name: `Person ${'abc'[i - 3]}x`, idProof: undefined });
    d = saveProfile(
      d,
      profile({
        passengerIds: ['p1', 'p2', 'p3', 'p4', 'p5'],
        journey: { ...profile().journey, preferredQuota: 'Tatkal' },
      }),
      ctx,
    ).data;
    const [s] = summarizeProfiles(d);
    expect(s.route).toBe('NDLS → MMCT');
    expect(s.isActive).toBe(true);
    expect(s.warnings).toContain('Tatkal: 4 passengers missing ID proof');
    expect(s.warnings).toContain('Tatkal allows at most 4 passengers per PNR');
  });
});

describe('merge', () => {
  it('dedupes passengers by name+age+gender and remaps refs', () => {
    const a = saveProfile(base(), profile(), ctx).data;
    const b = emptyVaultData();
    b.passengers.x = passenger({ id: 'x', name: ' asha  rao ' });
    b.profiles.q = profile({ id: 'q', passengerIds: ['x'] });
    const r = mergeVaultData(a, b, ctx.newId);
    expect(Object.keys(r.data.passengers).sort()).toEqual(['p1', 'p2']);
    expect(r.data.profiles.q.passengerIds).toEqual(['p1']);
    expect(r.addedPassengers).toBe(0);
    expect(r.addedProfiles).toBe(1);
  });
  it('property: merge is idempotent', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.constantFrom('Asha Rao', 'Ravi Rao', 'Meena K'), fc.integer({ min: 1, max: 90 })),
          { maxLength: 8 },
        ),
        (rows) => {
          const src = emptyVaultData();
          rows.forEach(([name, age], i) => (src.passengers[`s${i}`] = passenger({ id: `s${i}`, name, age })));
          const once = mergeVaultData(emptyVaultData(), src, ctx.newId).data;
          const twice = mergeVaultData(once, src, ctx.newId).data;
          expect(Object.keys(twice.passengers).length).toBe(Object.keys(once.passengers).length);
          expect(Object.keys(once.passengers).length).toBe(new Set(rows.map(([nm, a]) => `${nm}|${a}`)).size);
        },
      ),
    );
  });
});
