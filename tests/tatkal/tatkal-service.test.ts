// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS_V2, type SettingsV2 } from '../../src/types/model';
import { TatkalService, ClockSyncError, CLOCK_SYNC_URL } from '../../src/tatkal/tatkal-service';
import { buildChecklist } from '../../src/tatkal/checklist';
import { IST_OFFSET_MS } from '../../src/tatkal/tatkal-timer';
import { emptyVaultData } from '../../src/vault/vault-data';
import { createFakeChrome } from '../helpers/fake-chrome';
import { passenger, profile } from '../profiles/fixtures';

const ist = (h: number, mi = 0) => Date.UTC(2026, 11, 19, h, mi) - IST_OFFSET_MS;

function settings(over: Partial<SettingsV2['tatkal']> = {}): SettingsV2 {
  return {
    ...DEFAULT_SETTINGS_V2,
    tatkal: { ...DEFAULT_SETTINGS_V2.tatkal, remindersEnabled: true, ...over },
  };
}

describe('clock sync', () => {
  it('offset = Date header − request midpoint, HEAD no-store', async () => {
    const fc = createFakeChrome();
    fc.clock.set(Date.UTC(2026, 11, 19, 4, 0, 0));
    fc.fetchImpl = async () => {
      fc.clock.advance(400); // RTT 400ms
      return { headers: { get: () => new Date(Date.UTC(2026, 11, 19, 4, 0, 5)).toUTCString() } };
    };
    const t = new TatkalService(fc.platform);
    const c = await t.resync();
    expect(c.offsetMs).toBe(5000 - 200);
    expect(fc.fetchCalls[0]).toMatchObject({
      url: CLOCK_SYNC_URL,
      init: { method: 'HEAD', cache: 'no-store' },
    });
    expect(await t.getClock()).toEqual(c);
  });
  it('failure is reported and keeps previous state', async () => {
    const fc = createFakeChrome();
    const t = new TatkalService(fc.platform);
    fc.fetchImpl = async () => {
      throw new Error('offline');
    };
    await expect(t.resync()).rejects.toBeInstanceOf(ClockSyncError);
    fc.fetchImpl = async () => ({ headers: { get: () => null } });
    await expect(t.resync()).rejects.toBeInstanceOf(ClockSyncError);
    expect(await t.getClock()).toEqual({ offsetMs: null, lastSyncedAt: null });
  });
});

describe('reminders', () => {
  it('schedules T-minus alarms, rolls to next day when passed, notifies, never fills', async () => {
    const fc = createFakeChrome();
    fc.clock.set(ist(9, 57));
    const t = new TatkalService(fc.platform);
    await t.scheduleReminders(settings());
    expect(fc.alarms.get('tatkal-reminder:AC:1')!.scheduledTime).toBe(ist(9, 59));
    expect(fc.alarms.get('tatkal-reminder:AC:5')!.scheduledTime).toBe(ist(9, 55) + 86_400_000);
    fc.clock.set(ist(9, 59));
    expect(await t.onAlarm('tatkal-reminder:AC:1', settings())).toBe(true);
    expect(fc.notifications[0].options).toMatchObject({
      title: 'Tatkal AC opens in 1 min',
      iconUrl: 'icons/icon-128.png',
    });
    expect(fc.sentToTabs).toEqual([]);
    expect(await t.onAlarm('other', settings())).toBe(false);
  });
  it.each([90_000, -90_000])(
    'offset %i ms: status.at is server time; alarms fire at LOCAL at − offset − minutesBefore',
    async (off) => {
      const fc = createFakeChrome();
      fc.clock.set(ist(9, 30));
      await fc.local.set({ tatkalClock: { offsetMs: off, lastSyncedAt: fc.clock.now() } });
      const t = new TatkalService(fc.platform);
      const st = await t.status(settings(), null);
      expect(st.clockOffsetMs).toBe(off);
      expect(st.nextOpenings.find((x) => x.kind === 'Tatkal-AC')!.at).toBe(ist(10)); // server clock, not corrected
      await t.scheduleReminders(settings());
      expect(fc.alarms.get('tatkal-reminder:AC:5')!.scheduledTime).toBe(ist(10) - off - 5 * 60_000);
      expect(fc.alarms.get('tatkal-reminder:AC:1')!.scheduledTime).toBe(ist(10) - off - 60_000);
      // the popup countdown formula reaches 0 exactly when the server clock hits 10:00
      const localAtOpening = ist(10) - off;
      expect(st.nextOpenings[0].at - (localAtOpening + off)).toBe(0);
    },
  );

  it('disabled ⇒ alarms cleared', async () => {
    const fc = createFakeChrome();
    const t = new TatkalService(fc.platform);
    await t.scheduleReminders(settings());
    await t.scheduleReminders(settings({ remindersEnabled: false }));
    expect([...fc.alarms.keys()].filter((k) => k.startsWith('tatkal'))).toEqual([]);
  });
  it('notification click focuses IRCTC tab', async () => {
    const fc = createFakeChrome();
    fc.tabs.push({ id: 7, windowId: 3, url: 'https://www.irctc.co.in/nget/train-search', active: false });
    await new TatkalService(fc.platform).onNotificationClicked('irctc-copilot:tatkal:AC:1');
    expect(fc.tabs[0].active).toBe(true);
    expect(fc.focusedWindows).toEqual([3]);
  });
});

describe('checklist', () => {
  const now = ist(9);
  it('locked ⇒ unknowns', () => {
    const c = buildChecklist({ data: null, lastSyncedAt: null, irctcTabOpen: false, now });
    expect(c.find((x) => x.id === 'quota')!.ok).toBeNull();
    expect(c.find((x) => x.id === 'clock')!.ok).toBe(false);
  });
  it('evaluates the active profile', () => {
    const d = emptyVaultData();
    d.passengers.p1 = passenger();
    d.passengers.p2 = passenger({ id: 'p2', name: 'Ravi Rao', idProof: undefined });
    d.profiles.pr1 = profile({
      passengerIds: ['p1', 'p2'],
      journey: { ...profile().journey, preferredQuota: 'Tatkal' },
    });
    d.activeProfileId = 'pr1';
    d.globals.irctcUsername = 'asha_r';
    const c = Object.fromEntries(
      buildChecklist({ data: d, lastSyncedAt: now - 3600_000, irctcTabOpen: true, now }).map((x) => [
        x.id,
        x.ok,
      ]),
    );
    expect(c).toEqual({
      quota: true,
      idProof: false,
      payment: false,
      username: true,
      clock: true,
      irctcTab: true,
      signedIn: null,
    });
    d.passengers.p2.idProof = { type: 'Passport', number: 'K1234567' };
    d.globals.payment = { method: 'UPI' };
    const c2 = buildChecklist({ data: d, lastSyncedAt: now - 7 * 3600_000, irctcTabOpen: true, now });
    expect(c2.filter((x) => !x.ok).map((x) => x.id)).toEqual(['clock', 'signedIn']);
  });
  it("'Signed in to IRCTC' comes from the IRCTC tabs (automatic, not user-ticked)", () => {
    const item = (irctcSignedIn: boolean | null | undefined) =>
      buildChecklist({ data: null, lastSyncedAt: null, irctcTabOpen: true, irctcSignedIn, now }).find(
        (x) => x.id === 'signedIn',
      )!;
    const hint = 'Log in on IRCTC first (we fill your username and password)';
    expect(item(true)).toEqual({ id: 'signedIn', label: 'Signed in to IRCTC', ok: true });
    expect(item(false)).toEqual({ id: 'signedIn', label: 'Signed in to IRCTC', ok: false, hint });
    expect(item(null)).toEqual({ id: 'signedIn', label: 'Signed in to IRCTC', ok: null, hint });
    expect(item(undefined).ok).toBeNull();
  });
});
