import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, profile, type FakeChrome } from './chrome-mock';
import {
  DAY_MS,
  OPENING_LABEL,
  formatCountdown,
  formatIstTime,
  kindFor,
  nextIstOccurrence,
  rollForward,
  upcomingOpenings,
} from '../../src/popup/lib/time';

// 2026-12-19 09:59:00 IST == 04:29:00 UTC
const T0 = Date.UTC(2026, 11, 19, 4, 29, 0);

describe('IST / Tatkal time helpers', () => {
  it('computes next 10:00 / 11:00 IST independent of local zone', () => {
    const ac = nextIstOccurrence(10, 0, T0);
    expect(ac - T0).toBe(60_000);
    expect(formatIstTime(ac)).toBe('10:00 IST');
    expect(nextIstOccurrence(11, 0, T0) - T0).toBe(61 * 60_000);
  });

  it('rolls an elapsed opening to the next day instead of dropping it', () => {
    const ac = nextIstOccurrence(10, 0, T0);
    expect(rollForward(ac, ac)).toBe(ac + DAY_MS);
    expect(rollForward(ac, ac + 5 * DAY_MS + 1)).toBe(ac + 6 * DAY_MS);
    const after = upcomingOpenings({ nextOpenings: [{ kind: 'Tatkal-AC', at: ac }] }, ac + 2 * 60_000);
    expect(after).toHaveLength(1);
    expect(after[0].at).toBe(ac + DAY_MS);
    expect(after[0].openedAt).toBe(ac);
  });

  it('falls back to local IST rules when the SW sends no openings', () => {
    const list = upcomingOpenings({ nextOpenings: [] }, T0);
    expect(list.map((o) => o.kind)).toEqual([
      'Tatkal-AC',
      'PremiumTatkal-AC',
      'Tatkal-NonAC',
      'PremiumTatkal-NonAC',
    ]);
  });

  it('uses IRCTC naming "Premium Tatkal" and maps class to AC/Non-AC', () => {
    expect(OPENING_LABEL['PremiumTatkal-AC']).toBe('AC Premium Tatkal');
    expect(kindFor('Premium Tatkal', '3A')).toBe('PremiumTatkal-AC');
    expect(kindFor('Tatkal', 'SL')).toBe('Tatkal-NonAC');
    expect(kindFor('General', 'SL')).toBeNull();
    expect(formatCountdown(3_723_000)).toBe('01:02:03');
  });
});

describe('Tatkal screen', () => {
  let fake: FakeChrome;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0);
    fake = installChrome();
    fake.state.tatkal = {
      clockOffsetMs: 0,
      lastSyncedAt: T0 - 60_000,
      nextOpenings: [{ kind: 'PremiumTatkal-AC', at: T0 + 60_000 }],
      checklist: [{ id: 'id', label: 'All passengers have ID proof', ok: false, hint: 'Add ID for Asha' }],
      remindersEnabled: false,
    };
    fake.state.profiles.pr1 = profile({
      journey: { ...profile().journey, preferredQuota: 'Premium Tatkal' },
    });
  });
  afterEach(() => vi.useRealTimers());

  it('shows the countdown, rolls over at T-0 and announces opening', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
    expect(await screen.findByText('AC Premium Tatkal')).toBeTruthy();
    expect(screen.getByText('We never click Book Now or Pay for you.', { exact: false })).toBeTruthy();
    expect(screen.getByText('Your profile')).toBeTruthy();
    expect(screen.getByText('Add ID for Asha')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1100)); // let the countdown tick once
    vi.setSystemTime(T0 + 62_000);
    await waitFor(() => expect(screen.getByText(/Opened at 10:00 IST/)).toBeTruthy(), { timeout: 2500 });
    // still listed (rolled over to tomorrow), not removed
    expect(screen.getByText('AC Premium Tatkal')).toBeTruthy();
    expect(document.querySelector('.countdown [aria-hidden]')?.textContent).toMatch(/^2[34]:5\d:\d\d$/);
    await waitFor(() =>
      expect(document.querySelector('[aria-live]')?.textContent).toContain(
        'AC Premium Tatkal booking is open now.',
      ),
    );
  });

  it('resyncs the clock and toggles reminders', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Resync clock' }));
    await waitFor(() => expect(fake.calls('TATKAL_RESYNC_CLOCK')).toHaveLength(1));
    fireEvent.click(screen.getByRole('switch', { name: 'Remind me before Tatkal opens' }));
    await waitFor(() =>
      expect(fake.calls('TATKAL_SET_REMINDERS')).toEqual([{ type: 'TATKAL_SET_REMINDERS', enabled: true }]),
    );
  });

  it("'Signed in to IRCTC' is automatic (from TATKAL_STATUS), not a checkbox; the Home strip counts the same list", async () => {
    fake.state.tatkal = {
      ...fake.state.tatkal!,
      checklist: [
        { id: 'quota', label: 'Active profile uses Tatkal / Premium Tatkal quota', ok: true },
        { id: 'signedIn', label: 'Signed in to IRCTC', ok: true },
        {
          id: 'clock',
          label: 'Clock synced with IRCTC in the last 6 hours',
          ok: false,
          hint: 'Tap “Sync clock”',
        },
      ],
    };
    render(<App />);
    // Home strip: 2 of the 3 automatic items are ready
    expect(await screen.findByText(/2\/3 ready/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
    const item = (await screen.findByText('Signed in to IRCTC')).closest('li')!;
    expect(item.className).toContain('check--ok');
    expect(item.textContent).toContain('Ready');
    expect(screen.queryByRole('checkbox', { name: 'Signed in to IRCTC' })).toBeNull();
    // the two things only the user can confirm stay user-ticked
    expect(screen.getByRole('checkbox', { name: 'IRCTC account is Aadhaar-authenticated' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'OTP phone at hand' })).toBeTruthy();
  });

  it("'Signed in to IRCTC' not ready shows the log-in hint", async () => {
    fake.state.tatkal = {
      ...fake.state.tatkal!,
      checklist: [
        {
          id: 'signedIn',
          label: 'Signed in to IRCTC',
          ok: false,
          hint: 'Log in on IRCTC first (we fill your username and password)',
        },
      ],
    };
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
    const item = (await screen.findByText('Signed in to IRCTC')).closest('li')!;
    expect(item.className).toContain('check--bad');
    expect(item.textContent).toContain('Log in on IRCTC first (we fill your username and password)');
  });
});
