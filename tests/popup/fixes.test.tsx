import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, profile, type FakeChrome } from './chrome-mock';
import type { PopupToSW } from '../../src/types/messages';
import { validationDetailsToErrors } from '../../src/popup/hooks/useDebouncedSave';
import { noticeText } from '../../src/popup/lib/format';
import { importSummary } from '../../src/popup/screens/settings/Backup';
import { formatIstDateTime, upcomingOpenings, serverNow } from '../../src/popup/lib/time';

let fake: FakeChrome;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openSettings(section: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${section}`) }));
}

// Server clock: 2026-12-19 09:59:00 IST. Local clock is 90 s behind the server.
const SERVER_T0 = Date.UTC(2026, 11, 19, 4, 29, 0);
const OFFSET = 90_000;
const LOCAL_T0 = SERVER_T0 - OFFSET;
const OPEN_AT = SERVER_T0 + 60_000; // 10:00:00 IST on the server clock

describe('Tatkal server-clock contract (non-zero offset)', () => {
  it('labels a server-clock instant in IST and counts down against server now', () => {
    expect(formatIstDateTime(OPEN_AT)).toBe('Sat 19 Dec, 10:00 IST');
    const now = serverNow(OFFSET, LOCAL_T0);
    expect(now).toBe(SERVER_T0);
    const [o] = upcomingOpenings({ nextOpenings: [{ kind: 'Tatkal-AC', at: OPEN_AT }] }, now);
    expect(o.at - now).toBe(60_000);
  });

  describe('screens', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
      vi.setSystemTime(LOCAL_T0);
      fake = installChrome();
      fake.state.tatkal = {
        clockOffsetMs: OFFSET,
        lastSyncedAt: null,
        nextOpenings: [{ kind: 'Tatkal-AC', at: OPEN_AT }],
        checklist: [],
        remindersEnabled: false,
      };
      fake.state.profiles.pr1 = profile({
        journey: { ...profile().journey, preferredQuota: 'Tatkal', preferredClass: '3A' },
      });
    });
    afterEach(() => vi.useRealTimers());

    it('Tatkal tab shows 10:00 IST and a 1-minute countdown (offset applied once)', async () => {
      render(<App />);
      fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
      expect(await screen.findByText('Sat 19 Dec, 10:00 IST')).toBeTruthy();
      expect(document.querySelector('.openings .countdown [aria-hidden]')?.textContent).toMatch(
        /^00:0[01]:\d\d$/,
      );
    });

    it('Home Tatkal strip uses the same server-clock countdown', async () => {
      render(<App />);
      await screen.findByText(/AC Tatkal opens in/);
      await waitFor(() =>
        expect(document.querySelector('.tatkal-strip .countdown [aria-hidden]')?.textContent).toMatch(
          /^00:0[01]:\d\d$/,
        ),
      );
    });
  });
});

describe('Popup review fixes', () => {
  beforeEach(() => {
    fake = installChrome();
    fake.state.settings = { ...fake.state.settings, showFillPreview: false };
  });

  it('F2: reminders toggle updates app settings so a later SAVE_SETTINGS keeps it', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Tatkal' }));
    const sw = await screen.findByRole('switch', { name: 'Remind me before Tatkal opens' });
    await waitFor(() => expect((sw as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(sw);
    await waitFor(() => expect(fake.calls('TATKAL_SET_REMINDERS')).toHaveLength(1));
    // Change an unrelated setting afterwards.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Filling/ }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Highlight preferred trains' }));
    await waitFor(
      () => {
        const saves = fake.calls('SAVE_SETTINGS') as Array<Extract<PopupToSW, { type: 'SAVE_SETTINGS' }>>;
        expect(saves.length).toBeGreaterThan(0);
        const last = saves[saves.length - 1].settings;
        expect(last.highlightPreferredTrains).toBe(false);
        expect(last.tatkal.remindersEnabled).toBe(true);
      },
      { timeout: 2000 },
    );
  });

  it('F3: pending autosave is flushed on pagehide (popup closed before the debounce)', async () => {
    render(<App />);
    await openSettings('Defaults');
    const mobile = await screen.findByLabelText('Mobile');
    fireEvent.input(mobile, { target: { value: '9123456789' } });
    await sleep(50);
    expect(fake.calls('SAVE_GLOBALS')).toHaveLength(0);
    window.dispatchEvent(new Event('pagehide'));
    expect(fake.calls('SAVE_GLOBALS')).toHaveLength(1);
    expect(
      (fake.calls('SAVE_GLOBALS')[0] as Extract<PopupToSW, { type: 'SAVE_GLOBALS' }>).globals.mobile,
    ).toBe('9123456789');
    await sleep(700);
    expect(fake.calls('SAVE_GLOBALS')).toHaveLength(1); // no duplicate after the debounce
  });

  it('F3: pending settings save is flushed when the document becomes hidden', async () => {
    render(<App />);
    await openSettings('Filling');
    fireEvent.click(await screen.findByRole('switch', { name: 'Highlight preferred trains' }));
    expect(fake.calls('SAVE_SETTINGS')).toHaveLength(0);
    const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      if (desc) Object.defineProperty(document, 'visibilityState', desc);
      else delete (document as { visibilityState?: unknown }).visibilityState;
    }
    expect(fake.calls('SAVE_SETTINGS')).toHaveLength(1);
  });

  it('F7: maps SW VALIDATION errors[] to a field map (and keeps plain maps)', () => {
    expect(
      validationDetailsToErrors({
        errors: [
          { field: 'name', message: 'Bad name' },
          { field: 'age', message: 'Bad age', passengerIndex: 1 },
          { field: 'contact.mobile', message: 'Bad mobile' },
        ],
      }),
    ).toEqual({
      name: 'Bad name',
      'passenger[1].age': 'Bad age',
      'contact.mobile': 'Bad mobile',
      mobile: 'Bad mobile',
    });
    expect(validationDetailsToErrors({ name: 'Plain' })).toEqual({ name: 'Plain' });
    expect(validationDetailsToErrors(null)).toEqual({});
  });

  it('F7: a SW VALIDATION reply shows the message inline on the field', async () => {
    fake.onSW((m) =>
      m.type === 'SAVE_GLOBALS'
        ? {
            ok: false,
            error: 'VALIDATION',
            message: 'Mobile rejected',
            details: { errors: [{ field: 'mobile', message: 'Mobile rejected by server' }] },
          }
        : undefined,
    );
    render(<App />);
    await openSettings('Defaults');
    const mobile = await screen.findByLabelText('Mobile');
    fireEvent.input(mobile, { target: { value: '9123456789' } });
    fireEvent.blur(mobile);
    await waitFor(() => expect(screen.getAllByText('Mobile rejected by server').length).toBeGreaterThan(0), {
      timeout: 1500,
    });
  });

  it('F8: Jump reports when the page has no preferred train', async () => {
    fake.state.page = {
      page: 'trainList',
      url: 'https://www.irctc.co.in/nget/booking/train-list',
      fillable: true,
      captchaVisible: false,
      loggedIn: true,
    };
    fake.onContent((m) =>
      m.type === 'JUMP_TO_PREFERRED_TRAIN' ? { ok: true, data: { jumped: false } } : undefined,
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Jump to preferred train' }));
    expect(await screen.findByText('No preferred train on this page.')).toBeTruthy();
    expect(screen.queryByText(/Scrolled to your preferred train/)).toBeNull();
  });

  it('F4: notice texts never show raw codes', () => {
    for (const code of ['PASSWORDS_PURGED', 'LEGACY_IMPORTED', 'ENCRYPTED_DATA_RESET', 'SOMETHING_NEW']) {
      expect(noticeText(code)).not.toContain(code);
      expect(noticeText(code)).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    }
  });

  it('F4: ENCRYPTED_DATA_RESET notice is shown on Home without any import or passphrase action', async () => {
    fake.state.vault = { ...fake.state.vault, pendingNotices: ['ENCRYPTED_DATA_RESET'] };
    render(<App />);
    expect(
      await screen.findByText(
        'Data saved by an older protected version was removed. Please set up your profiles again.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /import old/i })).toBeNull();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/passphrase/i);
  });

  it('F15: backup import shows counts and skipped records', async () => {
    expect(importSummary({ profiles: 2, passengers: 1, skipped: [] })).toBe(
      'Imported 2 profiles and 1 passenger.',
    );
    expect(
      importSummary({
        profiles: 0,
        passengers: 3,
        skipped: [{ kind: 'profile', id: 'x', reason: 'Invalid id' }],
      }),
    ).toBe('Imported 0 profiles and 3 passengers. Skipped 1 record (profile: Invalid id).');
    expect(importSummary(null)).toBe('Backup imported.');

    fake.onSW((m) =>
      m.type === 'IMPORT_BACKUP'
        ? {
            ok: true,
            data: {
              profiles: 4,
              passengers: 5,
              skipped: [{ kind: 'passenger', id: 'p9', reason: 'Age must be a whole number 0–125' }],
            },
          }
        : undefined,
    );
    render(<App />);
    await openSettings('Backup');
    const file = (await screen.findByLabelText('Backup file')) as HTMLInputElement;
    const f = new File(['{"v":2}'], 'backup.json', { type: 'application/json' });
    if (typeof (f as { text?: unknown }).text !== 'function')
      Object.assign(f, { text: async () => '{"v":2}' });
    Object.defineProperty(file, 'files', { value: [f] });
    fireEvent.change(file);
    await sleep(20);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(
      await screen.findByText(
        'Imported 4 profiles and 5 passengers. Skipped 1 record (passenger: Age must be a whole number 0–125).',
      ),
    ).toBeTruthy();
  });
});
