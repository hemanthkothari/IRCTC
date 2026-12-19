// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { DATA_VERSION, Vault, VaultError } from '../../src/vault/vault';
import { emptyVaultData } from '../../src/vault/vault-data';
import { createFakeChrome, type FakeChrome } from '../helpers/fake-chrome';
import { writeLegacyVault } from '../helpers/legacy-crypto';
import { passenger } from '../profiles/fixtures';

function makeVault(fc: FakeChrome) {
  return new Vault({ local: fc.local, session: fc.session, crypto: fc.platform.crypto });
}

function sample() {
  const d = emptyVaultData();
  d.passengers.p1 = passenger();
  d.globals.irctcUsername = 'asha_rao';
  d.globals.irctcPassword = 'Secr3t!pw';
  return d;
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return e instanceof VaultError ? e.code : `THROW:${String(e)}`;
  }
}

describe('Vault (plain storage)', () => {
  let fc: FakeChrome;
  let v: Vault;
  beforeEach(() => {
    fc = createFakeChrome();
    v = makeVault(fc);
  });

  it('reports NOT_SET_UP before setup', async () => {
    expect((await v.status()).setUp).toBe(false);
    expect(await code(v.read())).toBe('NOT_SET_UP');
    expect(await code(v.write(emptyVaultData()))).toBe('NOT_SET_UP');
  });

  it('setup stores plain JSON { v: 4, data } under `data`; no envelope, key or session cache', async () => {
    await v.setup(sample());
    const stored = fc.local.data.get('data') as { v: number; data: { globals: { irctcPassword: string } } };
    expect(stored.v).toBe(DATA_VERSION);
    expect(stored.data.globals.irctcPassword).toBe('Secr3t!pw');
    expect(JSON.stringify(stored)).toContain('asha_rao');
    for (const k of ['vault', 'vaultUnprotectedDek']) expect(fc.local.data.has(k)).toBe(false);
    expect(fc.session.data.size).toBe(0);
    expect(await v.status()).toEqual({
      setUp: true,
      protected: false,
      unlocked: true,
      autoLockAt: null,
      pendingNotices: [],
    });
    expect((await v.read()).globals.irctcUsername).toBe('asha_rao');
  });

  it('refuses a second setup', async () => {
    await v.setup(emptyVaultData());
    expect(await code(v.setup(emptyVaultData()))).toBe('BAD_REQUEST');
  });

  it('data survives a service-worker restart (a new instance reads the same storage)', async () => {
    await v.setup(sample());
    expect((await makeVault(fc).read()).passengers.p1.name).toBe(passenger().name);
  });

  it('write sanitizes and is verified by reading back', async () => {
    await v.setup(emptyVaultData());
    const d = sample();
    (d as unknown as Record<string, unknown>).junk = 'x';
    await v.write(d);
    expect((fc.local.data.get('data') as { data: Record<string, unknown> }).data.junk).toBeUndefined();
    // A storage that silently drops writes fails verification instead of reporting success.
    const set = fc.local.set.bind(fc.local);
    fc.local.set = async (items) => {
      if (!('data' in items)) await set(items);
    };
    expect(await code(v.write(emptyVaultData()))).toBe('INTERNAL');
  });

  it('exclusive() serialises read-modify-write: concurrent updates are not lost', async () => {
    await v.setup(emptyVaultData());
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        v.update((d) => {
          d.passengers[`p${i}`] = { ...passenger(), id: `p${i}` };
          return d;
        }),
      ),
    );
    expect(Object.keys((await v.read()).passengers)).toHaveLength(10);
  });

  it('has no lock / unlock / passphrase API', () => {
    const api = v as unknown as Record<string, unknown>;
    for (const m of ['lock', 'unlock', 'touch', 'lockIfExpired', 'changePassphrase', 'attemptPassphrase'])
      expect(api[m]).toBeUndefined();
  });
});

describe('Vault.migrateLegacy (older encrypted envelope)', () => {
  let fc: FakeChrome;
  beforeEach(() => {
    fc = createFakeChrome();
  });

  it('unprotected envelope: lossless → plain v4; deletes vault, key and session keys; idempotent', async () => {
    await writeLegacyVault(fc.local, sample());
    fc.session.data.set('vaultSession', { dekRaw: 'x', expiresAt: null });
    fc.session.data.set('vaultBackoff', { failures: 1, nextAllowedAt: 0 });
    const v = makeVault(fc);
    expect(await v.migrateLegacy()).toBe('converted');
    for (const k of ['vault', 'vaultUnprotectedDek']) expect(fc.local.data.has(k)).toBe(false);
    for (const k of ['vaultSession', 'vaultBackoff']) expect(fc.session.data.has(k)).toBe(false);
    const stored = fc.local.data.get('data') as { v: number; data: { globals: { irctcPassword: string } } };
    expect(stored.v).toBe(4);
    expect(stored.data.globals.irctcPassword).toBe('Secr3t!pw');
    expect(await v.migrateLegacy()).toBe('none');
    expect((await v.read()).passengers.p1.name).toBe(passenger().name);
  });

  it('interrupted conversion (plain data + old envelope): keeps the plain data, drops the envelope', async () => {
    await writeLegacyVault(fc.local, sample());
    fc.local.data.set('data', { v: 4, data: emptyVaultData() });
    expect(await makeVault(fc).migrateLegacy()).toBe('none');
    expect(fc.local.data.has('vault')).toBe(false);
    expect(Object.keys((await makeVault(fc).read()).passengers)).toHaveLength(0);
  });

  it('passphrase-protected envelope: cannot be opened → deleted, start fresh ("reset")', async () => {
    await writeLegacyVault(fc.local, sample(), true);
    fc.session.data.set('vaultSession', { dekRaw: 'x', expiresAt: 1 });
    const v = makeVault(fc);
    expect(await v.migrateLegacy()).toBe('reset');
    expect(fc.local.data.has('vault')).toBe(false);
    expect(fc.session.data.has('vaultSession')).toBe(false);
    expect((await v.status()).setUp).toBe(false);
    expect(fc.local.dump()).not.toContain('asha_rao');
  });

  it('damaged unprotected envelope or missing key → reset, never half-converted', async () => {
    const env = await writeLegacyVault(fc.local, sample());
    fc.local.data.set('vault', { ...env, ct: 'AAAA' + env.ct.slice(4) });
    expect(await makeVault(fc).migrateLegacy()).toBe('reset');
    expect(fc.local.data.has('data')).toBe(false);
    const g = createFakeChrome();
    await writeLegacyVault(g.local, sample());
    g.local.data.delete('vaultUnprotectedDek');
    expect(await makeVault(g).migrateLegacy()).toBe('reset');
  });

  it('nothing to migrate → "none"', async () => {
    expect(await makeVault(fc).migrateLegacy()).toBe('none');
  });
});
