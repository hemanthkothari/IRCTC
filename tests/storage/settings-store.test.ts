// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS_V2 } from '../../src/types/model';
import { SettingsStore, normalizeSettings, validateSettings } from '../../src/storage/settings-store';
import { StorageManager } from '../../src/storage/storage-manager';
import { FakeArea } from '../helpers/fake-chrome';

describe('settings', () => {
  it('defaults when absent or legacy', async () => {
    const a = new FakeArea();
    const s = new SettingsStore(a);
    expect(await s.get()).toEqual(DEFAULT_SETTINGS_V2);
    await a.set({ settings: { encryptionEnabled: true } });
    expect(await s.get()).toEqual(DEFAULT_SETTINGS_V2);
  });
  it('validateSettings accepts defaults and flags bad fields', () => {
    expect(validateSettings(DEFAULT_SETTINGS_V2)).toEqual([]);
    const bad = {
      ...DEFAULT_SETTINGS_V2,
      theme: 'neon',
      tatkal: { ...DEFAULT_SETTINGS_V2.tatkal, remindMinutesBefore: [] },
    };
    expect(validateSettings(bad)).toEqual(expect.arrayContaining(['theme', 'tatkal.remindMinutesBefore']));
    expect(validateSettings(null)).toEqual(['settings']);
  });
  it('the removed auto-lock setting is dropped from stored settings', () => {
    expect('autoLockMinutes' in normalizeSettings({ autoLockMinutes: 15 })).toBe(false);
  });
  it('dismissInfoPopups: default true, normalized, validated (missing allowed, non-boolean rejected)', () => {
    expect(DEFAULT_SETTINGS_V2.dismissInfoPopups).toBe(true);
    expect(normalizeSettings({ dismissInfoPopups: false }).dismissInfoPopups).toBe(false);
    expect(normalizeSettings({ dismissInfoPopups: 'off' }).dismissInfoPopups).toBe(true);
    const { dismissInfoPopups: _omit, ...older } = DEFAULT_SETTINGS_V2;
    expect(validateSettings(older)).toEqual([]);
    expect(validateSettings({ ...DEFAULT_SETTINGS_V2, dismissInfoPopups: 1 })).toEqual(['dismissInfoPopups']);
  });
  it('languageChoice / acceptStationChange: defaults English / true, normalized, validated (additive)', () => {
    expect(DEFAULT_SETTINGS_V2.languageChoice).toBe('English');
    expect(DEFAULT_SETTINGS_V2.acceptStationChange).toBe(true);
    expect(normalizeSettings({ languageChoice: 'Hindi' }).languageChoice).toBe('Hindi');
    expect(normalizeSettings({ languageChoice: 'off' }).languageChoice).toBe('off');
    expect(normalizeSettings({ languageChoice: 'Tamil' }).languageChoice).toBe('English');
    expect(normalizeSettings({ acceptStationChange: false }).acceptStationChange).toBe(false);
    expect(normalizeSettings({ acceptStationChange: 'yes' }).acceptStationChange).toBe(true);
    expect(normalizeSettings({}).acceptStationChange).toBe(true);
    const { languageChoice: _l, acceptStationChange: _a, ...older } = DEFAULT_SETTINGS_V2;
    expect(validateSettings(older)).toEqual([]);
    expect(
      validateSettings({ ...DEFAULT_SETTINGS_V2, languageChoice: 'hindi', acceptStationChange: 1 }),
    ).toEqual(['languageChoice', 'acceptStationChange']);
  });
  it('save drops unknown keys (e.g. passwords)', async () => {
    const a = new FakeArea();
    const s = new SettingsStore(a);
    await s.save({
      ...DEFAULT_SETTINGS_V2,
      debugLogging: true,
      ...({ globalIrctcPassword: 'x' } as object),
    } as never);
    expect(JSON.stringify(a.raw('settings'))).not.toContain('Password');
    expect((await s.get()).debugLogging).toBe(true);
  });
  it('normalize never throws', () => {
    for (const x of [undefined, 1, 'x', [], { fillOnLoad: 5 }])
      expect(normalizeSettings(x)).toEqual(DEFAULT_SETTINGS_V2);
  });
  it('StorageManager usage', async () => {
    const a = new FakeArea();
    await a.set({ k: 'v' });
    const m = new StorageManager(a, 1000);
    const u = await m.getUsage();
    expect(u.usedBytes).toBeGreaterThan(0);
    expect(u.quotaBytes).toBe(1000);
    expect(await m.get('k')).toBe('v');
    expect(await m.get('nope')).toBeNull();
  });
});
