// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { createServiceWorker, senderContext, type ServiceWorker } from '../../src/background/service-worker';
import { CONTENT_MESSAGE_TYPES, POPUP_MESSAGE_TYPES, type Reply } from '../../src/types/messages';
import { DEFAULT_SETTINGS_V2, type ProfileSummary, type VaultStatus } from '../../src/types/model';
import {
  createFakeChrome,
  EXT_ID,
  EXT_ORIGIN,
  seedLegacyEncrypted,
  type FakeChrome,
} from '../helpers/fake-chrome';
import { passenger, profile } from '../profiles/fixtures';
import { emptyVaultData } from '../../src/vault/vault-data';
import { writeLegacyVault } from '../helpers/legacy-crypto';

/** Default IRCTC password stored in the vault by seeded(). */
const PW = 'Zx9!irctc-Pw';
let f: FakeChrome;
let sw: ServiceWorker;

const popup = (m: unknown) => sw.handleMessage(m, f.popupSender());
const content = (m: unknown, url?: string) => sw.handleMessage(m, f.contentSender(url));
function data<T>(r: Reply): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}: ${r.message}`);
  return r.data as T;
}

async function seeded() {
  data(await popup({ type: 'VAULT_SETUP' }));
  data(await popup({ type: 'SAVE_PASSENGER', passenger: passenger() }));
  data(
    await popup({
      type: 'SAVE_PASSENGER',
      passenger: passenger({ id: 'p2', name: 'Ravi Rao', age: 3, gender: 'Male', idProof: undefined }),
    }),
  );
  data(
    await popup({
      type: 'SAVE_GLOBALS',
      globals: {
        irctcUsername: 'asha_r',
        irctcPassword: PW,
        mobile: '9876543210',
        email: 'asha@example.com',
        payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD' },
        bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
      },
    }),
  );
  data(await popup({ type: 'SAVE_PROFILE', profile: profile({ passengerIds: ['p1', 'p2'] }) }));
}

beforeEach(async () => {
  f = createFakeChrome();
  sw = createServiceWorker(f.platform);
  await sw.ready;
});

describe('sender context', () => {
  const rt = { id: EXT_ID, getURL: (p: string) => `${EXT_ORIGIN}${p}` };
  it('classifies senders', () => {
    expect(senderContext({ id: EXT_ID, url: `${EXT_ORIGIN}popup.html` }, rt)).toBe('popup');
    expect(
      senderContext(
        {
          id: EXT_ID,
          url: 'https://www.irctc.co.in/nget/x',
          tab: { id: 1, url: 'https://www.irctc.co.in/nget/x' },
        },
        rt,
      ),
    ).toBe('content');
    // extension page opened in a tab is not "popup"
    expect(
      senderContext(
        { id: EXT_ID, url: `${EXT_ORIGIN}popup.html`, tab: { id: 1, url: `${EXT_ORIGIN}popup.html` } },
        rt,
      ),
    ).toBeNull();
    expect(
      senderContext(
        { id: EXT_ID, url: 'https://evil.example/', tab: { id: 1, url: 'https://evil.example/' } },
        rt,
      ),
    ).toBeNull();
    expect(
      senderContext(
        { id: EXT_ID, url: 'https://www.irctc.co.in/', tab: { id: 1, url: 'https://www.irctc.co.in/' } },
        rt,
      ),
    ).toBeNull();
    expect(senderContext({ id: 'other-ext', url: `chrome-extension://other-ext/popup.html` }, rt)).toBeNull();
    expect(senderContext({ id: EXT_ID, url: 'chrome-extension://other-ext/x' }, rt)).toBeNull();
  });
});

describe('router allow-lists', () => {
  it('content may only send CONTENT types', async () => {
    for (const t of POPUP_MESSAGE_TYPES) {
      const r = await content({ type: t });
      expect(r).toEqual({ ok: false, error: 'FORBIDDEN_SENDER' });
    }
  });
  it('popup may not send content types', async () => {
    for (const t of CONTENT_MESSAGE_TYPES)
      expect(await popup({ type: t, page: 'login' })).toMatchObject({ ok: false, error: 'FORBIDDEN_SENDER' });
  });
  it('foreign tab / other extension / legacy types are forbidden', async () => {
    expect(
      await sw.handleMessage(
        { type: 'GET_FILL_DATA', page: 'login' },
        f.contentSender('https://evil.example/nget/'),
      ),
    ).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    expect(
      await sw.handleMessage(
        { type: 'VAULT_STATUS' },
        { id: 'other', url: 'chrome-extension://other/p.html' },
      ),
    ).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    for (const t of ['DERIVE_KEY', 'GET_DEFAULT_PROFILE', 'EXPORT_PROFILES', 'IMPORT_PROFILES']) {
      expect(await popup({ type: t })).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    }
  });
  it('payload validation → BAD_REQUEST', async () => {
    expect(await popup({ type: 'GET_PROFILE', id: '__proto__' })).toMatchObject({ error: 'BAD_REQUEST' });
    expect(await popup({ type: 'VAULT_SETUP', passphrase: 'a passphrase' })).toMatchObject({
      error: 'BAD_REQUEST',
    });
    // Lock / passphrase messages no longer exist.
    for (const t of ['VAULT_UNLOCK', 'VAULT_LOCK', 'VAULT_CHANGE_PASSPHRASE', 'VAULT_IMPORT_LEGACY'])
      expect(await popup({ type: t, passphrase: 'x' })).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    expect(await popup(null)).toMatchObject({ error: 'BAD_REQUEST' });
    expect(await content({ type: 'GET_FILL_DATA', page: 'nope' })).toMatchObject({ error: 'BAD_REQUEST' });
  });
});

describe('gating', () => {
  it('NOT_SET_UP before setup; afterwards always available (no lock)', async () => {
    expect(await popup({ type: 'LIST_PROFILES' })).toEqual({ ok: false, error: 'NOT_SET_UP' });
    expect(await content({ type: 'GET_FILL_DATA', page: 'login' })).toEqual({
      ok: false,
      error: 'NOT_SET_UP',
    });
    await seeded();
    expect(data<VaultStatus>(await popup({ type: 'VAULT_STATUS' }))).toMatchObject({
      setUp: true,
      protected: false,
      unlocked: true,
      autoLockAt: null,
    });
    f.clock.advance(24 * 60 * 60_000);
    expect(data<unknown[]>(await popup({ type: 'LIST_PROFILES' }))).toHaveLength(1);
    expect(f.alarms.has('vault-autolock')).toBe(false);
    // settings stay readable
    expect(data(await popup({ type: 'GET_SETTINGS' }))).toEqual(DEFAULT_SETTINGS_V2);
  });
  it('setup stores plain JSON under `data`: no vault envelope, key or session cache', async () => {
    await seeded();
    expect(f.local.raw('vault')).toBeUndefined();
    expect(f.local.raw('vaultUnprotectedDek')).toBeUndefined();
    expect(f.session.raw('vaultSession')).toBeUndefined();
    const stored = f.local.raw('data') as { v: number; data: { globals: { irctcPassword: string } } };
    expect(stored.v).toBe(4);
    expect(stored.data.globals.irctcPassword).toBe(PW);
  });
  it('session storage restricted to trusted contexts at startup; default settings seeded', () => {
    expect(f.session.accessLevel).toBe('TRUSTED_CONTEXTS');
    expect(f.local.raw('settings')).toEqual(DEFAULT_SETTINGS_V2);
  });

  it('trainList fill data honours profileId', async () => {
    await seeded();
    const dup = data<{ id: string }>(await popup({ type: 'DUPLICATE_PROFILE', id: 'pr1' }));
    expect(data(await content({ type: 'GET_FILL_DATA', page: 'trainList', profileId: dup.id }))).toEqual({
      page: 'trainList',
      preferredTrains: ['12952'],
      preferredClass: '3A',
    });
  });
});

describe('data handlers', () => {
  it('profiles CRUD + summaries + IN_USE', async () => {
    await seeded();
    const [s] = data<ProfileSummary[]>(await popup({ type: 'LIST_PROFILES' }));
    expect(s).toMatchObject({ id: 'pr1', isActive: true, passengerCount: 2 });
    const dup = data<{ id: string }>(await popup({ type: 'DUPLICATE_PROFILE', id: 'pr1' }));
    data(await popup({ type: 'SET_ACTIVE_PROFILE', id: dup.id }));
    expect(await popup({ type: 'DELETE_PASSENGER', id: 'p1' })).toMatchObject({
      ok: false,
      error: 'IN_USE',
      details: { profiles: ['Home trip', 'Home trip (copy)'] },
    });
    expect(await popup({ type: 'GET_PROFILE', id: 'missing' })).toMatchObject({ error: 'NOT_FOUND' });
    expect(await popup({ type: 'SAVE_PROFILE', profile: { name: '' } })).toMatchObject({
      error: 'VALIDATION',
    });
    data(await popup({ type: 'DELETE_PROFILE', id: dup.id }));
    expect(data<ProfileSummary[]>(await popup({ type: 'LIST_PROFILES' }))[0].isActive).toBe(true);
  });

  it('concurrent SAVE_PROFILE + SET_ACTIVE_PROFILE + SAVE_PASSENGER: no lost update', async () => {
    await seeded();
    const dup = data<{ id: string }>(await popup({ type: 'DUPLICATE_PROFILE', id: 'pr1' }));
    const [r1, r2, r3, r4] = await Promise.all([
      popup({ type: 'SAVE_PROFILE', profile: profile({ id: 'pr9', name: 'New trip' }) }),
      popup({ type: 'SET_ACTIVE_PROFILE', id: dup.id }),
      popup({ type: 'SAVE_PASSENGER', passenger: passenger({ id: 'p3', name: 'Mira Rao', age: 40 }) }),
      popup({
        type: 'SAVE_PROFILE',
        profile: profile({ id: 'pr1', name: 'Home trip renamed', passengerIds: ['p1', 'p2'] }),
      }),
    ]);
    for (const r of [r1, r2, r3, r4]) expect(r.ok).toBe(true);
    const list = data<ProfileSummary[]>(await popup({ type: 'LIST_PROFILES' }));
    expect(list.map((x) => x.name).sort()).toEqual(['Home trip (copy)', 'Home trip renamed', 'New trip']);
    expect(list.find((x) => x.isActive)!.id).toBe(dup.id);
    expect(
      data<Array<{ id: string }>>(await popup({ type: 'LIST_PASSENGERS' }))
        .map((x) => x.id)
        .sort(),
    ).toEqual(['p1', 'p2', 'p3']);
  });

  it('new profile without bookingOptions inherits VaultGlobals.bookingOptions; explicit value wins', async () => {
    await seeded();
    data(
      await popup({
        type: 'SAVE_GLOBALS',
        globals: {
          irctcUsername: 'asha_r',
          mobile: '9876543210',
          email: 'asha@example.com',
          payment: { method: 'UPI' },
          bookingOptions: { autoUpgradation: false, confirmBerthsOnly: true },
        },
      }),
    );
    const { bookingOptions: _bo, ...noBo } = profile({ id: 'pr7', name: 'Inherits' });
    void _bo;
    const saved = data<{ bookingOptions: unknown }>(await popup({ type: 'SAVE_PROFILE', profile: noBo }));
    expect(saved.bookingOptions).toEqual({ autoUpgradation: false, confirmBerthsOnly: true });
    data(await popup({ type: 'SET_ACTIVE_PROFILE', id: 'pr7' }));
    expect(
      data<{ bookingOptions: unknown }>(await content({ type: 'GET_FILL_DATA', page: 'passenger' }))
        .bookingOptions,
    ).toEqual({ autoUpgradation: false, confirmBerthsOnly: true });
    const explicit = data<{ bookingOptions: unknown }>(
      await popup({ type: 'SAVE_PROFILE', profile: profile({ id: 'pr8', name: 'Explicit' }) }),
    );
    expect(explicit.bookingOptions).toEqual({ autoUpgradation: true, confirmBerthsOnly: false });
    // an existing profile must still send its own value
    const { bookingOptions: _b2, ...existingNoBo } = profile({ id: 'pr8', name: 'Explicit' });
    void _b2;
    expect(await popup({ type: 'SAVE_PROFILE', profile: existingNoBo })).toMatchObject({
      error: 'VALIDATION',
    });
  });

  it('GET_FILL_DATA returns page-minimal data; only the login reply carries the vault password', async () => {
    await seeded();
    const login = data(await content({ type: 'GET_FILL_DATA', page: 'login' }));
    expect(login).toEqual({ page: 'login', username: 'asha_r', password: PW });
    const pass = data<Record<string, unknown>>(await content({ type: 'GET_FILL_DATA', page: 'passenger' }));
    expect(Object.keys(pass).sort()).toEqual([
      'bookingOptions',
      'contact',
      'page',
      'passengers',
      'paymentType',
      'quota',
    ]);
    expect(pass.contact).toEqual({ mobile: '9876543210', email: 'asha@example.com' });
    expect((pass.passengers as Array<{ berthPreference: string }>)[1].berthPreference).toBe(
      'No Berth Required',
    );
    const search = data<Record<string, unknown>>(await content({ type: 'GET_FILL_DATA', page: 'search' }));
    expect(Object.keys(search).sort()).toEqual(['journey', 'page', 'preferredTrains']);
    expect(JSON.stringify(search)).not.toMatch(/asha|9876543210|1234/i);
    const pay = data(await content({ type: 'GET_FILL_DATA', page: 'payment' }));
    expect(pay).toEqual({ page: 'payment', payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD' } });
    expect(await content({ type: 'GET_FILL_DATA', page: 'review' })).toMatchObject({ error: 'BAD_REQUEST' });
    for (const page of ['search', 'trainList', 'passenger', 'payment']) {
      const json = JSON.stringify(await content({ type: 'GET_FILL_DATA', page }));
      expect(json).not.toMatch(/password/i);
      expect(json).not.toContain(PW);
    }
    expect(await content({ type: 'GET_FILL_DATA', page: 'login', profileId: 'missing' })).toMatchObject({
      error: 'NOT_FOUND',
    });
  });

  it('GET_FILL_DATA payment carries the payment option, inherited from the defaults for the same method', async () => {
    await seeded();
    const g = data<Record<string, unknown>>(await popup({ type: 'GET_GLOBALS' }));
    data(
      await popup({
        type: 'SAVE_GLOBALS',
        globals: { ...g, payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' } },
      }),
    );
    const payOf = async () =>
      data<{ payment: Record<string, unknown> }>(await content({ type: 'GET_FILL_DATA', page: 'payment' }))
        .payment;
    // profile inherits all payment defaults
    expect(await payOf()).toEqual({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Paytm UPI' });
    // own method (same as the defaults), no option → the default option
    data(await popup({ type: 'SAVE_PROFILE', profile: profile({ payment: { method: 'UPI' } }) }));
    expect(await payOf()).toEqual({ method: 'UPI', gateway: 'Paytm UPI' });
    // own option wins
    data(
      await popup({
        type: 'SAVE_PROFILE',
        profile: profile({ payment: { method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Amazon Pay' } }),
      }),
    );
    expect(await payOf()).toEqual({ method: 'UPI', paymentType: 'BHIM/UPI/USSD', gateway: 'Amazon Pay' });
    // another method never inherits a UPI option
    data(await popup({ type: 'SAVE_PROFILE', profile: profile({ payment: { method: 'Net Banking' } }) }));
    expect(await payOf()).toEqual({ method: 'Net Banking' });
    // a payment option over 40 characters is rejected
    expect(
      await popup({
        type: 'SAVE_PROFILE',
        profile: profile({ payment: { method: 'UPI', gateway: 'x'.repeat(41) } }),
      }),
    ).toMatchObject({ error: 'VALIDATION' });
  });

  it('personal data and the password live only under `data` (never in settings, logs or session)', async () => {
    await seeded();
    const others = JSON.stringify(Object.fromEntries([...f.local.data].filter(([k]) => k !== 'data')));
    expect(others).not.toMatch(/Asha|asha_r|9876543210|123412341234|example\.com/);
    expect(others).not.toContain(PW);
    expect(f.session.dump()).not.toContain(PW);
  });

  it('SAVE_SETTINGS validates and GET_SETTINGS never has sensitive fields', async () => {
    expect(
      await popup({ type: 'SAVE_SETTINGS', settings: { ...DEFAULT_SETTINGS_V2, theme: 'neon' } }),
    ).toMatchObject({ error: 'VALIDATION' });
    const saved = data(
      await popup({
        type: 'SAVE_SETTINGS',
        settings: { ...DEFAULT_SETTINGS_V2, theme: 'dark', globalIrctcUsername: 'x' },
      }),
    );
    expect(saved).toEqual({ ...DEFAULT_SETTINGS_V2, theme: 'dark' });
  });
});

describe('backup', () => {
  const exportPlain = async () =>
    data<{ filename: string; json: string }>(await popup({ type: 'EXPORT_BACKUP' }));
  const importJson = (json: string, mode: 'merge' | 'replace') =>
    popup({ type: 'IMPORT_BACKUP', json, mode });

  it('NOT_SET_UP gating for export is unchanged', async () => {
    expect(await popup({ type: 'EXPORT_BACKUP' })).toMatchObject({ ok: false, error: 'NOT_SET_UP' });
  });

  it('plain export: pretty v3 JSON with profiles, passengers, settings and the IRCTC password', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_SETTINGS', settings: { ...DEFAULT_SETTINGS_V2, theme: 'dark' } }));
    data(
      await popup({
        type: 'SAVE_PROFILE',
        profile: profile({ passengerIds: ['p1', 'p2'], irctcPassword: 'Pp1!profile' }),
      }),
    );
    const { filename, json } = await exportPlain();
    expect(filename).toBe('irctc-copilot-backup-2026-12-19.json');
    expect(json).toContain('\n  "format": "irctc-copilot-backup"'); // 2-space pretty-printed
    const file = JSON.parse(json);
    expect(Object.keys(file).sort()).toEqual(['app', 'data', 'encrypted', 'exportedAt', 'format', 'v']);
    expect(file).toMatchObject({ format: 'irctc-copilot-backup', v: 3, encrypted: false });
    expect(file.exportedAt).toBe(new Date(f.clock.now()).toISOString());
    expect(typeof file.app.version).toBe('string');
    expect(Object.keys(file.data.vault.passengers).sort()).toEqual(['p1', 'p2']);
    expect(file.data.vault.passengers.p1.name).toBe('Asha Rao');
    expect(file.data.vault.passengers.p1.idProof.number).toBe('123412341234');
    expect(file.data.vault.profiles.pr1.passengerIds).toEqual(['p1', 'p2']);
    expect(file.data.vault.globals.irctcUsername).toBe('asha_r');
    expect(file.data.settings.theme).toBe('dark');
    expect(file.data.vault.globals.irctcPassword).toBe(PW);
    expect(file.data.vault.profiles.pr1.irctcPassword).toBe('Pp1!profile');
  });

  it('plain import round trip: wipe → replace restores (incl. password); merge does not duplicate', async () => {
    await seeded();
    const { json } = await exportPlain();
    data(await popup({ type: 'WIPE_ALL' }));
    expect([...f.local.data.keys()].sort()).toEqual(['schemaVersion', 'settings']);
    expect(f.local.raw('settings')).toEqual(DEFAULT_SETTINGS_V2);
    expect(f.session.data.size).toBe(0);
    data(await popup({ type: 'VAULT_SETUP' }));

    const r = data<{ profiles: number; passengers: number; skipped: unknown[] }>(
      await importJson(json, 'replace'),
    );
    expect(r).toEqual({ profiles: 1, passengers: 2, skipped: [] });
    expect(data<unknown[]>(await popup({ type: 'LIST_PASSENGERS' }))).toHaveLength(2);
    // the backup carries the password, so a fresh vault gets it back
    expect(data(await content({ type: 'GET_FILL_DATA', page: 'login' }))).toEqual({
      page: 'login',
      username: 'asha_r',
      password: PW,
    });
    // merge mode does not duplicate passengers
    data(await importJson(json, 'merge'));
    expect(data<unknown[]>(await popup({ type: 'LIST_PASSENGERS' }))).toHaveLength(2);
    expect(data<ProfileSummary[]>(await popup({ type: 'LIST_PROFILES' }))).toHaveLength(1);
  });

  it('plain import: invalid records are skipped and reported; wrong shapes / versions rejected', async () => {
    await seeded();
    const { json } = await exportPlain();
    const file = JSON.parse(json);
    file.data.vault.passengers.p2.age = 'not a number';
    file.data.vault.passengers['bad id!'] = file.data.vault.passengers.p1;
    const r = data<{ passengers: number; skipped: Array<{ kind: string; id: string }> }>(
      await importJson(JSON.stringify(file), 'merge'),
    );
    expect(r.passengers).toBe(1);
    expect(r.skipped.map((x) => `${x.kind}:${x.id}`).sort()).toEqual(['passenger:bad id!', 'passenger:p2']);

    const plain = JSON.parse(json);
    for (const bad of [
      { ...plain, v: 4 },
      { ...plain, v: 1 },
      { ...plain, encrypted: true },
      { ...plain, encrypted: undefined },
      { ...plain, data: undefined },
      { ...plain, data: { settings: {} } },
      { ...plain, format: 'something-else' },
    ]) {
      expect(
        await importJson(JSON.stringify(bad), 'replace'),
        JSON.stringify(bad).slice(0, 80),
      ).toMatchObject({
        ok: false,
        error: 'BAD_REQUEST',
      });
    }
    expect(await importJson('not json', 'merge')).toMatchObject({ error: 'BAD_REQUEST' });
    expect(await importJson('{"__proto__":{"polluted":1}}', 'merge')).toMatchObject({ error: 'BAD_REQUEST' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(await importJson(' '.repeat(5 * 1024 * 1024 + 1), 'merge')).toMatchObject({
      error: 'BAD_REQUEST',
    });
    // nothing above changed the vault
    expect(data<unknown[]>(await popup({ type: 'LIST_PASSENGERS' }))).toHaveLength(2);
  });

  it('a plain file: irctcPassword is imported, other password-named keys are dropped', async () => {
    await seeded();
    const file = JSON.parse((await exportPlain()).json);
    file.data.vault.globals.irctcPassword = 'Imported1!';
    file.data.vault.profiles.pr1.irctcPassword = 'Imported2!';
    file.data.vault.profiles.pr1.password = 'Stray3!';
    file.data.vault.passengers.p1.password = 'Stray4!';
    data(await importJson(JSON.stringify(file), 'replace'));
    expect(data<{ irctcPassword: string }>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe(
      'Imported1!',
    );
    const stored = data<Record<string, unknown>>(await popup({ type: 'GET_PROFILE', id: 'pr1' }));
    expect(stored.irctcPassword).toBe('Imported2!');
    expect(JSON.stringify(stored)).not.toContain('Stray3!');
    expect(JSON.stringify(data(await popup({ type: 'LIST_PASSENGERS' })))).not.toContain('Stray4!');
  });

  it('older encrypted backups (v2 / ct) are refused with "please start fresh"', async () => {
    await seeded();
    const v2 = {
      format: 'irctc-copilot-backup',
      v: 2,
      kdf: { alg: 'PBKDF2-SHA256', iter: 600000, salt: 'c2FsdHNhbHRzYWx0c2FsdA==' },
      iv: 'AAAAAAAAAAAAAAAA',
      ct: 'AAAA',
    };
    for (const bad of [
      v2,
      { ...v2, v: 3 },
      { format: 'irctc-copilot-backup', v: 3, encrypted: true, ct: 'x' },
    ]) {
      expect(await importJson(JSON.stringify(bad), 'replace')).toEqual({
        ok: false,
        error: 'BAD_REQUEST',
        message: 'Old encrypted backups are no longer supported — please start fresh.',
      });
    }
    expect(data<unknown[]>(await popup({ type: 'LIST_PASSENGERS' }))).toHaveLength(2);
  });

  it('IMPORT_BACKUP envelope: json and mode required; NOT_SET_UP before setup', async () => {
    expect(await importJson('{}', 'merge')).toEqual({ ok: false, error: 'NOT_SET_UP' });
    await seeded();
    expect(await popup({ type: 'IMPORT_BACKUP', json: '{}' })).toMatchObject({ error: 'BAD_REQUEST' });
    expect(await popup({ type: 'IMPORT_BACKUP', mode: 'merge' })).toMatchObject({ error: 'BAD_REQUEST' });
  });
});

describe('diagnostics', () => {
  it('debug logging is on by default: LOG_ACTION is recorded', async () => {
    await seeded();
    data(
      await content({
        type: 'LOG_ACTION',
        entry: { actionType: 'fill', targetPage: 'passenger', outcome: 'success', details: 'x' },
      }),
    );
    expect(data<{ log: unknown[] }>(await popup({ type: 'GET_DIAGNOSTICS' })).log).toHaveLength(1);
  });
  it('LOG_ACTION accepts a fill group id; a malformed one is rejected', async () => {
    await seeded();
    const entry = { actionType: 'fill', targetPage: 'search', outcome: 'failure', details: 'search.to: x' };
    data(await content({ type: 'LOG_ACTION', entry: { ...entry, group: 'fill-search-abc-1' } }));
    const bad = (await content({ type: 'LOG_ACTION', entry: { ...entry, group: 'no spaces allowed' } })) as {
      ok: boolean;
    };
    expect(bad.ok).toBe(false);
    const log = data<{ log: Array<{ group?: string }> }>(await popup({ type: 'GET_DIAGNOSTICS' })).log;
    expect(log.map((e) => e.group)).toEqual(['fill-search-abc-1']);
  });
  it('LOG_ACTION is dropped unless debug logging is on; entries redacted', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_SETTINGS', settings: { ...DEFAULT_SETTINGS_V2, debugLogging: false } }));
    data(
      await content({
        type: 'LOG_ACTION',
        entry: { actionType: 'fill', targetPage: 'passenger', outcome: 'success', details: 'x' },
      }),
    );
    expect(f.local.raw('diagnostics')).toBeUndefined();
    data(await popup({ type: 'SAVE_SETTINGS', settings: { ...DEFAULT_SETTINGS_V2, debugLogging: true } }));
    data(await popup({ type: 'LIST_PROFILES' })); // seeds known values
    data(
      await content({
        type: 'LOG_ACTION',
        entry: {
          actionType: 'fill',
          targetPage: 'passenger',
          outcome: 'success',
          details: `filled Asha Rao / ravi rao / asha_r / ${PW}`,
        },
      }),
    );
    const d = data<{ log: Array<{ details: string }>; storage: { quotaBytes: number } }>(
      await popup({ type: 'GET_DIAGNOSTICS' }),
    );
    expect(d.log).toHaveLength(1);
    expect(d.log[0].details).not.toMatch(/asha|ravi/i);
    expect(JSON.stringify(d)).not.toContain(PW);
    expect(d.storage.quotaBytes).toBeGreaterThan(0);
    data(await popup({ type: 'SAVE_SETTINGS', settings: { ...DEFAULT_SETTINGS_V2, debugLogging: false } }));
    expect(f.local.raw('diagnostics')).toBeUndefined();
  });
});

describe('tabs, commands, tatkal', () => {
  it('FOCUS_MY_TAB focuses sender tab', async () => {
    f.tabs.push({ id: 1, windowId: 10, url: 'https://www.irctc.co.in/nget/train-search', active: false });
    data(await content({ type: 'FOCUS_MY_TAB' }));
    expect(f.tabs[0].active).toBe(true);
    expect(f.focusedWindows).toEqual([10]);
  });
  it('commands send APPLY_FILL/UNDO_FILL to an active IRCTC tab only', async () => {
    f.tabs.push({ id: 5, windowId: 1, url: 'https://example.com/', active: true });
    await sw.onCommand('fill-page');
    expect(f.sentToTabs).toEqual([]);
    expect(f.notifications.at(-1)!.options.message).toBe('Open an IRCTC booking page first');
    f.tabs[0].url = 'https://www.irctc.co.in/nget/booking/psgninput';
    await sw.onCommand('fill-page');
    await sw.onCommand('undo-fill');
    expect(f.sentToTabs).toEqual([
      { tabId: 5, message: { type: 'APPLY_FILL' } },
      { tabId: 5, message: { type: 'UNDO_FILL' } },
    ]);
  });
  it('TATKAL_STATUS works locked; resync failure is graceful; reminders toggle', async () => {
    const st = data<{ checklist: Array<{ ok: unknown }>; nextOpenings: unknown[] }>(
      await popup({ type: 'TATKAL_STATUS' }),
    );
    expect(st.nextOpenings).toHaveLength(4);
    f.fetchImpl = async () => {
      throw new Error('offline');
    };
    expect(await popup({ type: 'TATKAL_RESYNC_CLOCK' })).toMatchObject({ ok: false, error: 'INTERNAL' });
    const on = data<{ remindersEnabled: boolean }>(
      await popup({ type: 'TATKAL_SET_REMINDERS', enabled: true }),
    );
    expect(on.remindersEnabled).toBe(true);
    expect([...f.alarms.keys()].some((k) => k.startsWith('tatkal-reminder:'))).toBe(true);
    expect(
      data<{ tatkal: { remindersEnabled: boolean } }>(await popup({ type: 'GET_SETTINGS' })).tatkal
        .remindersEnabled,
    ).toBe(true);
  });
  it('SAVE_SETTINGS reschedules reminders from the saved settings (on ⇒ alarms, off ⇒ cleared)', async () => {
    const reminders = () => [...f.alarms.keys()].filter((k) => k.startsWith('tatkal-reminder:')).sort();
    const tk = DEFAULT_SETTINGS_V2.tatkal;
    data(
      await popup({
        type: 'SAVE_SETTINGS',
        settings: {
          ...DEFAULT_SETTINGS_V2,
          tatkal: { ...tk, remindersEnabled: true, classType: 'NonAC', remindMinutesBefore: [10, 2] },
        },
      }),
    );
    expect(reminders()).toEqual(['tatkal-reminder:NonAC:10', 'tatkal-reminder:NonAC:2']);
    data(
      await popup({
        type: 'SAVE_SETTINGS',
        settings: { ...DEFAULT_SETTINGS_V2, tatkal: { ...tk, remindersEnabled: false } },
      }),
    );
    expect(reminders()).toEqual([]);
    expect(data<{ remindersEnabled: boolean }>(await popup({ type: 'TATKAL_STATUS' })).remindersEnabled).toBe(
      false,
    );
  });
});

describe("Tatkal checklist: 'Signed in to IRCTC' from the IRCTC tabs", () => {
  const LIST = 'https://www.irctc.co.in/nget/booking/train-list';
  const SEARCH = 'https://www.irctc.co.in/nget/train-search';
  const status = (loggedIn: boolean | null, url = SEARCH) => ({
    type: 'PAGE_STATUS',
    status: { page: 'search', url, fillable: true, captchaVisible: false, loggedIn },
  });
  const report = (tabId: number, loggedIn: boolean | null, url = SEARCH) =>
    sw.handleMessage(status(loggedIn, url), f.contentSender(url, tabId));
  const signedIn = async () =>
    data<{ checklist: Array<{ id: string; ok: boolean | null; hint?: string; label: string }> }>(
      await popup({ type: 'TATKAL_STATUS' }),
    ).checklist.find((c) => c.id === 'signedIn')!;

  it('null without an IRCTC tab; true when any tab is signed in; false only when all are signed out', async () => {
    expect(await signedIn()).toEqual({
      id: 'signedIn',
      label: 'Signed in to IRCTC',
      ok: null,
      hint: 'Log in on IRCTC first (we fill your username and password)',
    });
    f.tabs.push({ id: 1, windowId: 10, url: SEARCH, active: true });
    expect((await signedIn()).ok).toBeNull(); // open, but nothing reported yet
    data(await report(1, false));
    expect((await signedIn()).ok).toBe(false);
    f.tabs.push({ id: 2, windowId: 10, url: LIST, active: false });
    expect((await signedIn()).ok).toBeNull(); // tab 2 unknown
    data(await report(2, true, LIST));
    expect(await signedIn()).toEqual({ id: 'signedIn', label: 'Signed in to IRCTC', ok: true });
    data(await report(2, null, LIST));
    expect((await signedIn()).ok).toBeNull();
    data(await report(2, false, LIST));
    expect((await signedIn()).ok).toBe(false);
  });

  it('forgets closed tabs and tabs that left IRCTC; ignores stale entries of tabs no longer open', async () => {
    f.tabs.push({ id: 1, windowId: 10, url: SEARCH, active: true });
    f.tabs.push({ id: 2, windowId: 10, url: LIST, active: false });
    data(await report(1, true));
    data(await report(2, false, LIST));
    expect((await signedIn()).ok).toBe(true);
    f.tabs.splice(0, 1);
    await sw.onTabRemoved(1);
    expect((await signedIn()).ok).toBe(false);
    await sw.onTabUpdated(2, LIST); // still IRCTC: kept
    expect((await signedIn()).ok).toBe(false);
    f.tabs[0].url = 'https://example.com/';
    await sw.onTabUpdated(2, 'https://example.com/');
    expect((await signedIn()).ok).toBeNull();
    // a tab that closed without an onRemoved event never counts
    f.tabs.length = 0;
    f.tabs.push({ id: 3, windowId: 10, url: SEARCH, active: true });
    data(await report(4, true)); // tab 4 is not open
    expect((await signedIn()).ok).toBeNull();
  });

  it('survives a service-worker restart (chrome.storage.session), holds no personal data, wiped by WIPE_ALL', async () => {
    f.tabs.push({ id: 1, windowId: 10, url: SEARCH, active: true });
    data(await report(1, true));
    expect(f.session.raw('irctcTabStatus')).toEqual({ '1': true });
    sw = createServiceWorker(f.platform);
    await sw.ready;
    expect((await signedIn()).ok).toBe(true);
    data(await popup({ type: 'WIPE_ALL' }));
    expect(f.session.raw('irctcTabStatus')).toBeUndefined();
    expect((await signedIn()).ok).toBeNull();
  });

  it('validates loggedIn and only accepts it from IRCTC content senders', async () => {
    expect(
      await sw.handleMessage(
        { ...status(true), status: { ...status(true).status, loggedIn: 'yes' } },
        f.contentSender(SEARCH, 1),
      ),
    ).toMatchObject({ ok: false, error: 'BAD_REQUEST' });
    expect(await popup(status(true))).toMatchObject({ ok: false, error: 'FORBIDDEN_SENDER' });
    f.tabs.push({ id: 1, windowId: 10, url: SEARCH, active: true });
    expect((await signedIn()).ok).toBeNull();
  });
});

describe('legacy migration through the router', () => {
  it('startup migrates; VAULT_SETUP imports pending; notices delivered once', async () => {
    const g = createFakeChrome();
    g.local.data.set('profiles', {
      a: {
        id: 'a',
        name: 'Old',
        passengers: [
          { name: 'Asha Rao', age: 30, gender: 'Female', berthPreference: 'Lower', foodChoice: 'Veg' },
        ],
        journey: {
          sourceStation: { name: 'A', code: 'NDLS' },
          destinationStation: { name: 'B', code: 'HWH' },
          preferredClass: 'SL',
          preferredQuota: 'General',
        },
        preferredTrains: [],
        contact: { mobile: '', email: '' },
        payment: { method: 'UPI' },
        bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
        [['irctc', 'Password'].join('')]: 'pw',
      },
    });
    const s2 = createServiceWorker(g.platform);
    await s2.ready;
    const p = (m: unknown) => s2.handleMessage(m, g.popupSender());
    const st0 = data<VaultStatus>(await p({ type: 'VAULT_STATUS' }));
    expect(st0.pendingNotices).toEqual(expect.arrayContaining(['PASSWORDS_PURGED', 'LEGACY_IMPORTED']));
    data(await p({ type: 'VAULT_SETUP' }));
    expect(data<ProfileSummary[]>(await p({ type: 'LIST_PROFILES' }))).toHaveLength(1);
    expect(g.local.raw('legacyPendingImport')).toBeUndefined();
    data(await p({ type: 'VAULT_STATUS' })); // delivered
    expect(data<VaultStatus>(await p({ type: 'VAULT_STATUS' })).pendingNotices).toEqual([]);
    expect(g.local.raw('profiles')).toBeUndefined();
  });

  it('before VAULT_SETUP, no converted PII key exists; v1 key is purged in place only', async () => {
    const g = createFakeChrome();
    g.local.data.set('profiles', {
      a: {
        id: 'a',
        name: 'Old',
        passengers: [{ name: 'Asha Rao', age: 30, gender: 'Female' }],
        [['irctc', 'Password'].join('')]: 'pw',
      },
    });
    const s2 = createServiceWorker(g.platform);
    await s2.ready;
    expect(g.local.raw('legacyPendingImport')).toBeUndefined();
    expect(g.local.raw('profiles')).toEqual({
      a: { id: 'a', name: 'Old', passengers: [{ name: 'Asha Rao', age: 30, gender: 'Female' }] },
    });
    expect(g.local.dump()).not.toMatch(/"pw"/);
  });

  it('v1 encryptedProfiles are deleted at startup with the ENCRYPTED_DATA_RESET notice', async () => {
    const g = createFakeChrome();
    await seedLegacyEncrypted(g, 'old v1 passphrase', [
      {
        id: 'e',
        name: 'Enc trip',
        passengers: [{ name: 'Asha Rao', age: 30, gender: 'Female' }],
        journey: {},
      },
    ]);
    const s2 = createServiceWorker(g.platform);
    await s2.ready;
    for (const k of ['encryptedProfiles', 'pbkdf2Salt', 'defaultProfileId'])
      expect(g.local.raw(k)).toBeUndefined();
    const p = (m: unknown) => s2.handleMessage(m, g.popupSender());
    expect(data<VaultStatus>(await p({ type: 'VAULT_STATUS' }))).toMatchObject({
      setUp: false,
      pendingNotices: ['ENCRYPTED_DATA_RESET'],
    });
  });

  it('older UNPROTECTED vault: converted losslessly to plain v4 at startup (no user action)', async () => {
    const g = createFakeChrome();
    const d = emptyVaultData();
    d.passengers.p1 = passenger();
    d.globals.irctcPassword = PW;
    await writeLegacyVault(g.local, d);
    g.session.data.set('vaultSession', { dekRaw: 'x', expiresAt: null });
    const s2 = createServiceWorker(g.platform);
    await s2.ready;
    for (const k of ['vault', 'vaultUnprotectedDek']) expect(g.local.raw(k)).toBeUndefined();
    expect(g.session.raw('vaultSession')).toBeUndefined();
    expect((g.local.raw('data') as { v: number }).v).toBe(4);
    const p = (m: unknown) => s2.handleMessage(m, g.popupSender());
    expect(data<VaultStatus>(await p({ type: 'VAULT_STATUS' }))).toMatchObject({
      setUp: true,
      unlocked: true,
    });
    expect(data<{ irctcPassword: string }>(await p({ type: 'GET_GLOBALS' })).irctcPassword).toBe(PW);
    expect(data<unknown[]>(await p({ type: 'LIST_PASSENGERS' }))).toHaveLength(1);
  });

  it('older passphrase-protected vault: deleted at startup, start fresh with ENCRYPTED_DATA_RESET', async () => {
    const g = createFakeChrome();
    const d = emptyVaultData();
    d.passengers.p1 = passenger();
    await writeLegacyVault(g.local, d, true);
    g.session.data.set('vaultBackoff', { failures: 2, nextAllowedAt: 0 });
    g.alarms.set('vault-autolock', { name: 'vault-autolock', scheduledTime: 1 });
    const s2 = createServiceWorker(g.platform);
    await s2.ready;
    expect(g.local.raw('vault')).toBeUndefined();
    expect(g.session.raw('vaultBackoff')).toBeUndefined();
    expect(g.alarms.has('vault-autolock')).toBe(false);
    const p = (m: unknown) => s2.handleMessage(m, g.popupSender());
    const st = data<VaultStatus>(await p({ type: 'VAULT_STATUS' }));
    expect(st).toMatchObject({ setUp: false, unlocked: false, pendingNotices: ['ENCRYPTED_DATA_RESET'] });
    data(await p({ type: 'VAULT_SETUP' }));
    expect(data<unknown[]>(await p({ type: 'LIST_PASSENGERS' }))).toHaveLength(0);
    expect(data<VaultStatus>(await p({ type: 'VAULT_STATUS' })).pendingNotices).toEqual([]);
  });
});
