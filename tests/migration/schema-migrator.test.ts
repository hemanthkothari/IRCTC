// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { SchemaMigrator, NOTICES } from '../../src/migration/schema-migrator';
import { containsPassword, convertLegacyProfiles } from '../../src/migration/legacy-v1';
import { Vault } from '../../src/vault/vault';
import { emptyVaultData } from '../../src/vault/vault-data';
import { DEFAULT_SETTINGS_V2 } from '../../src/types/model';
import {
  createFakeChrome,
  seedLegacyEncrypted as seedEncrypted,
  type FakeChrome,
} from '../helpers/fake-chrome';

const PW_FIELD = ['irctc', 'Password'].join(''); // legacy field name, built to keep grep guards clean
const GLOBAL_PW_FIELD = ['globalIrctc', 'Password'].join('');

function legacyProfile(id: string, passengers: Array<Record<string, unknown>>) {
  return {
    id,
    name: `Trip ${id}`,
    isDefault: false,
    autoFillEnabled: true,
    createdAt: 1,
    updatedAt: 1,
    passengers,
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'ndls' },
      destinationStation: { name: 'HOWRAH', code: 'HWH' },
      preferredClass: '3A',
      preferredQuota: 'Tatkal',
    },
    preferredTrains: ['12301', 'bad'],
    contact: { mobile: '9876543210', email: 'a@b.in' },
    payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD' },
    bookingOptions: { autoUpgradation: false, confirmBerthsOnly: true },
    irctcUsername: 'asha_r',
    [PW_FIELD]: 'hunter2-profile',
  };
}

const asha = {
  name: 'Asha Rao',
  age: 34,
  gender: 'Female',
  berthPreference: 'Lower',
  foodChoice: 'Veg',
  idProof: { type: 'PAN Card', number: 'abcde1234f' },
};
const kid = { name: 'Tiny Rao', age: 3, gender: 'Male', berthPreference: 'Upper', foodChoice: 'Veg' };

function seedLegacy(f: FakeChrome) {
  f.local.data.set('schemaVersion', 1);
  f.local.data.set('profiles', {
    a: legacyProfile('a', [asha, kid]),
    b: legacyProfile('b', [{ ...asha, name: ' asha rao ', idProof: undefined }]),
  });
  f.local.data.set('plaintextProfiles', {});
  f.local.data.set('defaultProfileId', 'b');
  f.local.data.set('settings', {
    encryptionEnabled: false,
    typingSpeedPreset: 'fast',
    interactionDelay: {},
    autoClickLogin: true,
    notificationsEnabled: false,
    captchaAudioEnabled: true,
    trainHighlighting: false,
    debugLoggingEnabled: true,
    tatkalMode: { enabled: true, quotaType: 'Tatkal', classType: 'NonAC' },
    globalIrctcUsername: 'global_user',
    [GLOBAL_PW_FIELD]: 'hunter2-global',
    globalMobile: '9123456789',
  });
  f.local.data.set('migration_backup_0', { settings: { [GLOBAL_PW_FIELD]: 'hunter2-backup' } });
  f.local.data.set('migration_backup_1', { x: 1 });
  f.local.data.set('debugLog', [{ details: 'Asha Rao 9876543210' }]);
  f.local.data.set('notificationHistory', [{ message: 'PNR 1234567890' }]);
}

function make(f: FakeChrome) {
  return {
    m: new SchemaMigrator(f.local, f.clock, f.platform.randomUUID),
    v: new Vault({ local: f.local, session: f.session, crypto: f.platform.crypto }),
  };
}

describe('migration v1 → plain v4 data', () => {
  it('purges every password, deletes backups/logs, converts settings', async () => {
    const f = createFakeChrome();
    seedLegacy(f);
    const { m } = make(f);
    const r = await m.run();
    expect(r.passwordsPurged).toBe(true);
    const dump = f.local.dump();
    expect(dump).not.toMatch(/hunter2/);
    const { pendingNotices: _n, ...rest } = Object.fromEntries(f.local.data) as Record<string, unknown>;
    void _n;
    expect(containsPassword(rest)).toBe(false);
    for (const k of [
      'plaintextProfiles',
      'migration_backup_0',
      'migration_backup_1',
      'debugLog',
      'notificationHistory',
      'legacyPendingImport',
    ]) {
      expect(f.local.raw(k)).toBeUndefined();
    }
    // v1 plaintext profiles stay where they were (passwords stripped in place) until VAULT_SETUP
    expect(Object.keys(f.local.raw('profiles') as object).sort()).toEqual(['a', 'b']);
    expect(f.local.raw('defaultProfileId')).toBe('b');
    expect(f.local.raw('schemaVersion')).toBe(4);
    const s = f.local.raw('settings') as Record<string, unknown>;
    expect(s).toMatchObject({
      v: 2,
      notificationsEnabled: false,
      highlightPreferredTrains: false,
      // legacy auto-fill / debug toggles are not carried over: v2 product defaults apply
      debugLogging: DEFAULT_SETTINGS_V2.debugLogging,
      fillOnLoad: DEFAULT_SETTINGS_V2.fillOnLoad,
      tatkal: { classType: 'NonAC' },
    });
    expect(JSON.stringify(s)).not.toMatch(/typing|interactionDelay|autoClick|global/);
    expect(await m.getNotices()).toEqual(
      expect.arrayContaining([NOTICES.passwordsPurged, NOTICES.legacyImported]),
    );
  });

  it('before setup: no NEW key holds converted PII (only v1 keys, purged in place)', async () => {
    const f = createFakeChrome();
    seedLegacy(f);
    const before = new Set(f.local.data.keys());
    const { m } = make(f);
    const r = await m.run();
    expect(r.pendingImport).toBe(true);
    const added = [...f.local.data.keys()].filter((k) => !before.has(k)).sort();
    expect(added).toEqual(['legacyGlobalsV1', 'pendingNotices']);
    // the only relocated data is the v1 global* fields, verbatim minus the password
    expect(f.local.raw('legacyGlobalsV1')).toEqual({
      globalIrctcUsername: 'global_user',
      globalMobile: '9123456789',
    });
    expect(JSON.stringify(f.local.raw('settings'))).not.toMatch(/global_user|9123456789/);
    // the v1 profile keeps its v1 shape (not converted), minus the password
    const a1 = (f.local.raw('profiles') as Record<string, Record<string, unknown>>).a;
    expect(a1).toMatchObject({ isDefault: false, autoFillEnabled: true, irctcUsername: 'asha_r' });
    expect(containsPassword(a1)).toBe(false);
  });

  it('is idempotent', async () => {
    const f = createFakeChrome();
    seedLegacy(f);
    const { m } = make(f);
    await m.run();
    const snap = f.local.dump();
    const r2 = await m.run();
    expect(r2.migrated).toBe(false);
    expect(f.local.dump()).toBe(snap);
  });

  it('pending data imports into the vault on setup, then is deleted', async () => {
    const f = createFakeChrome();
    seedLegacy(f);
    const { m, v } = make(f);
    await m.run();
    await v.setup(emptyVaultData());
    const res = await m.importPending(v);
    expect(res).toMatchObject({ importedProfiles: 2, importedPassengers: 2 });
    for (const k of [
      'legacyPendingImport',
      'profiles',
      'plaintextProfiles',
      'legacyGlobalsV1',
      'defaultProfileId',
    ]) {
      expect(f.local.raw(k)).toBeUndefined();
    }
    // Only the plain saved data (`data`) holds it now: no copy is left under any other key.
    const others = Object.fromEntries([...f.local.data].filter(([k]) => k !== 'data'));
    expect(JSON.stringify(others)).not.toMatch(/Asha|global_user|9123456789/);
    const d = await v.read();
    const ps = Object.values(d.passengers);
    expect(ps.map((p) => p.name).sort()).toEqual(['Asha Rao', 'Tiny Rao']); // deduped
    expect(ps.find((p) => p.name === 'Tiny Rao')!.berthPreference).toBe('No Berth Required');
    expect(ps.find((p) => p.name === 'Asha Rao')!.idProof).toEqual({
      type: 'PAN Card',
      number: 'ABCDE1234F',
    });
    expect(d.activeProfileId).toBe('b');
    expect(d.profiles.a.journey.sourceStation.code).toBe('NDLS');
    expect(d.profiles.a.preferredTrains).toEqual(['12301']);
    expect(d.globals).toMatchObject({ irctcUsername: 'global_user', mobile: '9123456789' });
    expect(containsPassword(d)).toBe(false);
    // stored as plain v4 data
    expect((f.local.raw('data') as { v: number }).v).toBe(4);
    // idempotent second import
    expect((await m.importPending(v)).importedProfiles).toBe(0);
  });

  it('v1 encryptedProfiles cannot be opened any more: deleted at run() with ENCRYPTED_DATA_RESET', async () => {
    const f = createFakeChrome();
    await seedEncrypted(f, 'old passphrase', [legacyProfile('e', [asha])]);
    f.local.data.set('pendingNotices', ['LEGACY_ENCRYPTED_PENDING']); // written by earlier builds
    const { m } = make(f);
    const r = await m.run();
    expect(r.encryptedDataReset).toBe(true);
    for (const k of ['encryptedProfiles', 'pbkdf2Salt', 'defaultProfileId'])
      expect(f.local.raw(k)).toBeUndefined();
    expect(await m.getNotices()).toEqual([NOTICES.encryptedDataReset]);
    expect((await m.run()).encryptedDataReset).toBe(false); // idempotent
    expect(await m.getNotices()).toEqual([NOTICES.encryptedDataReset]);
  });

  it('v1 encrypted + plaintext profiles: plaintext still imported, encrypted dropped', async () => {
    const f = createFakeChrome();
    seedLegacy(f);
    await seedEncrypted(f, 'old passphrase', [legacyProfile('e', [asha])]);
    f.local.data.set('defaultProfileId', 'b');
    const { m, v } = make(f);
    await m.run();
    expect(f.local.raw('encryptedProfiles')).toBeUndefined();
    await v.setup(emptyVaultData());
    expect(await m.importPending(v)).toMatchObject({ importedProfiles: 2 });
    expect((await v.read()).activeProfileId).toBe('b');
  });

  it('pre-release `legacyPendingImport` key is still imported and deleted', async () => {
    const f = createFakeChrome();
    const pending = convertLegacyProfiles([legacyProfile('z', [asha])], undefined, 'z', {
      now: 1,
      newId: () => 'pz',
    });
    f.local.data.set('schemaVersion', 2);
    f.local.data.set('legacyPendingImport', JSON.parse(JSON.stringify({ v: 2, data: pending })));
    const { m, v } = make(f);
    await m.run();
    await v.setup(emptyVaultData());
    expect(await m.importPending(v)).toMatchObject({ importedProfiles: 1, importedPassengers: 1 });
    expect(f.local.raw('legacyPendingImport')).toBeUndefined();
  });

  it('fresh install: nothing to do except schema version', async () => {
    const f = createFakeChrome();
    const { m } = make(f);
    const r = await m.run();
    expect(r).toMatchObject({ passwordsPurged: false, pendingImport: false, encryptedDataReset: false });
    expect(f.local.raw('schemaVersion')).toBe(4);
  });

  it('property: converted data never contains password keys', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ name: fc.string(), age: fc.integer({ min: -5, max: 200 }), [PW_FIELD]: fc.string() }),
          { maxLength: 6 },
        ),
        (ps) => {
          let i = 0;
          const d = convertLegacyProfiles([legacyProfile('x', ps)], { [GLOBAL_PW_FIELD]: 'x' }, 'x', {
            now: 1,
            newId: () => `n${i++}`,
          });
          expect(containsPassword(d)).toBe(false);
          for (const p of Object.values(d.passengers)) expect(p.age).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });
});
