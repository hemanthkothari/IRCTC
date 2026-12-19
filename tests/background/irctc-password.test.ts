// @vitest-environment node
// The IRCTC password lives in the saved data (plain JSON `data`). It may flow to: the popup (GET_GLOBALS /
// GET_PROFILE), the content script's GET_FILL_DATA login reply and the user's own backup file (plain JSON,
// product decision). Never to plaintext storage, diagnostics, summaries or other pages.
import { describe, it, expect, beforeEach } from 'vitest';
import { createServiceWorker, type ServiceWorker } from '../../src/background/service-worker';
import { createBackup } from '../../src/background/backup';
import { knownValuesFrom } from '../../src/logging/diagnostics';
import { redactPII } from '../../src/logging/pii-redactor';
import { DEFAULT_SETTINGS_V2, type VaultGlobals } from '../../src/types/model';
import type { Reply } from '../../src/types/messages';
import { emptyVaultData, sanitizeVaultData, stripPasswords } from '../../src/vault/vault-data';
import { validateGlobals, validateProfileV2 } from '../../src/profiles/profile-validator';
import { createFakeChrome, type FakeChrome } from '../helpers/fake-chrome';
import { passenger, profile } from '../profiles/fixtures';

const PW = 'Qq7$default-pw';
const PROFILE_PW = 'Kk3%profile-pw';
let f: FakeChrome;
let sw: ServiceWorker;

const popup = (m: unknown) => sw.handleMessage(m, f.popupSender());
const content = (m: unknown) => sw.handleMessage(m, f.contentSender());
function data<T>(r: Reply): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}: ${r.message}`);
  return r.data as T;
}

const globals = (over: Partial<VaultGlobals> = {}): VaultGlobals => ({
  irctcUsername: 'asha_r',
  irctcPassword: PW,
  mobile: '9876543210',
  email: 'asha@example.com',
  payment: { method: 'UPI' },
  bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
  ...over,
});

/** Everything in chrome.storage.local except the saved data itself (`data`, plain JSON by design). */
function outsideData(): string {
  return JSON.stringify(Object.fromEntries([...f.local.data].filter(([k]) => k !== 'data')));
}

async function seeded() {
  data(await popup({ type: 'VAULT_SETUP' }));
  data(await popup({ type: 'SAVE_PASSENGER', passenger: passenger() }));
  data(await popup({ type: 'SAVE_GLOBALS', globals: globals() }));
  data(await popup({ type: 'SAVE_PROFILE', profile: profile() }));
  data(await popup({ type: 'SET_ACTIVE_PROFILE', id: 'pr1' }));
}

const loginData = async () => data(await content({ type: 'GET_FILL_DATA', page: 'login' }));

beforeEach(async () => {
  f = createFakeChrome();
  sw = createServiceWorker(f.platform);
  await sw.ready;
});

describe('IRCTC password in the vault', () => {
  it('is stored only in the plain saved data (`data`), never in settings, other keys or session', async () => {
    await seeded();
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe(PW);
    expect(JSON.stringify(f.local.raw('data'))).toContain(PW);
    const others = JSON.stringify(Object.fromEntries([...f.local.data].filter(([k]) => k !== 'data')));
    expect(others).not.toContain(PW);
    expect(f.session.dump()).not.toContain(PW);
    // A restarted service worker reads it back from storage.
    sw = createServiceWorker(f.platform);
    await sw.ready;
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe(PW);
  });

  it('sanitizeVaultData keeps irctcPassword on globals/profiles but drops other password keys', () => {
    const d = emptyVaultData();
    d.globals.irctcPassword = PW;
    d.profiles.pr1 = { ...profile(), irctcPassword: PROFILE_PW, ...({ password: 'legacy' } as object) };
    const clean = sanitizeVaultData(JSON.parse(JSON.stringify(d)));
    expect(clean.globals.irctcPassword).toBe(PW);
    expect(clean.profiles.pr1.irctcPassword).toBe(PROFILE_PW);
    expect(JSON.stringify(clean)).not.toContain('legacy');
    // stripPasswords (v1 migration only) removes it everywhere
    expect(JSON.stringify(stripPasswords(clean))).not.toMatch(/password/i);
  });

  it('validators: any characters, at most 64', () => {
    expect(validateGlobals(globals({ irctcPassword: ' !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~ü' }))).toEqual([]);
    expect(validateGlobals(globals({ irctcPassword: 'x'.repeat(64) }))).toEqual([]);
    expect(validateGlobals(globals({ irctcPassword: 'x'.repeat(65) }))[0].field).toBe('irctcPassword');
    expect(validateProfileV2({ ...profile(), irctcPassword: 'x'.repeat(65) })[0].field).toBe('irctcPassword');
    expect(validateProfileV2({ ...profile(), irctcPassword: 42 })[0].field).toBe('irctcPassword');
    expect(validateProfileV2(profile())).toEqual([]);
  });

  it('GET_FILL_DATA login: profile password wins over the default; other pages never get it', async () => {
    await seeded();
    expect(await loginData()).toEqual({ page: 'login', username: 'asha_r', password: PW });
    data(await popup({ type: 'SAVE_PROFILE', profile: { ...profile(), irctcPassword: PROFILE_PW } }));
    expect(await loginData()).toEqual({ page: 'login', username: 'asha_r', password: PROFILE_PW });
    for (const page of ['search', 'trainList', 'passenger', 'payment']) {
      const json = JSON.stringify(await content({ type: 'GET_FILL_DATA', page }));
      expect(json).not.toContain(PW);
      expect(json).not.toContain(PROFILE_PW);
    }
    data(await popup({ type: 'SAVE_GLOBALS', globals: globals({ irctcPassword: '' }) }));
    data(await popup({ type: 'SAVE_PROFILE', profile: profile() }));
    expect(await loginData()).toEqual({ page: 'login', username: 'asha_r', password: null });
  });

  it('only the popup gets GET_GLOBALS; summaries and status replies never contain the password', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_PROFILE', profile: { ...profile(), irctcPassword: PROFILE_PW } }));
    expect(await content({ type: 'GET_GLOBALS' })).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    expect(await content({ type: 'GET_PROFILE', id: 'pr1' })).toMatchObject({ error: 'FORBIDDEN_SENDER' });
    for (const type of [
      'LIST_PROFILES',
      'LIST_PASSENGERS',
      'VAULT_STATUS',
      'GET_SETTINGS',
      'TATKAL_STATUS',
    ]) {
      const json = JSON.stringify(await popup({ type }));
      expect(json, type).not.toContain(PW);
      expect(json, type).not.toContain(PROFILE_PW);
    }
    // the profile editor (popup) may read the per-profile password back
    expect(
      data<{ irctcPassword?: string }>(await popup({ type: 'GET_PROFILE', id: 'pr1' })).irctcPassword,
    ).toBe(PROFILE_PW);
  });

  it('backup export includes the password (globals + every profile); other password keys dropped', () => {
    const d = emptyVaultData();
    d.globals.irctcPassword = PW;
    d.passengers.p1 = passenger();
    d.profiles.pr1 = { ...profile(), irctcPassword: PROFILE_PW, ...({ password: 'stray-key' } as object) };
    d.profiles.pr2 = { ...profile({ id: 'pr2' }), irctcPassword: PROFILE_PW + '2' };
    const { json } = createBackup(d, DEFAULT_SETTINGS_V2, 0, '1.2.3');
    expect(json).toContain('Asha Rao');
    expect(json).toContain('123412341234');
    const file = JSON.parse(json);
    expect(file.app).toEqual({ version: '1.2.3' });
    expect(file.data.vault.globals.irctcPassword).toBe(PW);
    expect(file.data.vault.profiles.pr1.irctcPassword).toBe(PROFILE_PW);
    expect(file.data.vault.profiles.pr2.irctcPassword).toBe(PROFILE_PW + '2');
    expect(json).not.toContain('stray-key');
  });

  it('backup import replace restores the passwords into a fresh vault', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_PROFILE', profile: { ...profile(), irctcPassword: PROFILE_PW } }));
    const { json } = data<{ json: string }>(await popup({ type: 'EXPORT_BACKUP' }));
    expect(json).toContain(PW);
    expect(json).toContain(PROFILE_PW);
    data(await popup({ type: 'WIPE_ALL' }));
    data(await popup({ type: 'VAULT_SETUP' }));
    data(await popup({ type: 'IMPORT_BACKUP', json, mode: 'replace' }));
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe(PW);
    expect(
      data<{ irctcPassword?: string }>(await popup({ type: 'GET_PROFILE', id: 'pr1' })).irctcPassword,
    ).toBe(PROFILE_PW);
    expect(await loginData()).toMatchObject({ password: PROFILE_PW });
    expect(outsideData()).not.toContain(PW);
  });

  it('backup import replace: the imported password replaces the stored one (empty included)', async () => {
    await seeded();
    const file = JSON.parse(data<{ json: string }>(await popup({ type: 'EXPORT_BACKUP' })).json);
    file.data.vault.globals.irctcPassword = 'Other9!pw';
    data(await popup({ type: 'IMPORT_BACKUP', json: JSON.stringify(file), mode: 'replace' }));
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe('Other9!pw');
    file.data.vault.globals.irctcPassword = '';
    data(await popup({ type: 'IMPORT_BACKUP', json: JSON.stringify(file), mode: 'replace' }));
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe('');
  });

  it('backup import merge: non-empty imported password wins; empty keeps the stored one', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_PROFILE', profile: { ...profile(), irctcPassword: PROFILE_PW } }));
    const file = JSON.parse(data<{ json: string }>(await popup({ type: 'EXPORT_BACKUP' })).json);
    file.data.vault.globals.irctcPassword = '';
    delete file.data.vault.profiles.pr1.irctcPassword;
    data(await popup({ type: 'IMPORT_BACKUP', json: JSON.stringify(file), mode: 'merge' }));
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe(PW);
    expect(await loginData()).toMatchObject({ password: PROFILE_PW });
    file.data.vault.globals.irctcPassword = 'Merged1!pw';
    file.data.vault.profiles.pr1.irctcPassword = 'Merged2!pw';
    data(await popup({ type: 'IMPORT_BACKUP', json: JSON.stringify(file), mode: 'merge' }));
    expect(data<VaultGlobals>(await popup({ type: 'GET_GLOBALS' })).irctcPassword).toBe('Merged1!pw');
    expect(await loginData()).toMatchObject({ password: 'Merged2!pw' });
  });

  it('diagnostics never contain a password restored from a backup', async () => {
    await seeded();
    const file = JSON.parse(data<{ json: string }>(await popup({ type: 'EXPORT_BACKUP' })).json);
    file.data.vault.globals.irctcPassword = 'Restored7!pw';
    data(await popup({ type: 'IMPORT_BACKUP', json: JSON.stringify(file), mode: 'replace' }));
    data(
      await content({
        type: 'LOG_ACTION',
        entry: {
          actionType: 'error',
          targetPage: 'login',
          outcome: 'failure',
          details: 'typed Restored7!pw',
        },
      }),
    );
    const diag = JSON.stringify(data(await popup({ type: 'GET_DIAGNOSTICS' })));
    expect(diag).not.toContain('Restored7!pw');
    expect(outsideData()).not.toContain('Restored7!pw');
  });

  it('diagnostics never contain the password (known-value redaction)', async () => {
    await seeded();
    data(await popup({ type: 'SAVE_PROFILE', profile: { ...profile(), irctcPassword: PROFILE_PW } }));
    data(
      await content({
        type: 'LOG_ACTION',
        entry: {
          actionType: 'error',
          targetPage: `login ${PW}`,
          outcome: 'failure',
          details: `typed ${PW} and ${PROFILE_PW.toUpperCase()}`,
        },
      }),
    );
    const diag = JSON.stringify(data(await popup({ type: 'GET_DIAGNOSTICS' })));
    expect(diag).toContain('[REDACTED]');
    expect(diag).not.toContain(PW);
    expect(diag.toLowerCase()).not.toContain(PROFILE_PW.toLowerCase());
    expect(outsideData()).not.toContain(PW);
  });

  it('knownValuesFrom includes default and per-profile passwords', () => {
    const d = emptyVaultData();
    d.globals.irctcPassword = PW;
    d.profiles.pr1 = { ...profile(), irctcPassword: PROFILE_PW };
    const known = knownValuesFrom(d);
    expect(known).toEqual(expect.arrayContaining([PW, PROFILE_PW]));
    expect(redactPII(`x ${PW} y`, known)).toBe('x [REDACTED] y');
  });
});
