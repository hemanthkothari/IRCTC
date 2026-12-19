import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, type FakeChrome } from './chrome-mock';
import { assertA11y } from './a11y';
import type { PopupToSW } from '../../src/types/messages';

let fake: FakeChrome;

async function openSettings(section?: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  if (section) fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${section}`) }));
}

describe('Settings', () => {
  beforeEach(() => {
    fake = installChrome();
  });

  it('fill-on-load switches default on and persist via debounced SAVE_SETTINGS', async () => {
    render(<App />);
    await openSettings('Filling');
    for (const name of ['Sign in page', 'Train search page', 'Passenger details page']) {
      expect(((await screen.findByRole('switch', { name })) as HTMLInputElement).checked).toBe(true);
    }
    const sw = screen.getByRole('switch', { name: 'Passenger details page' }) as HTMLInputElement;
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole('switch', { name: 'Highlight preferred trains' }));
    await waitFor(() => expect(fake.calls('SAVE_SETTINGS')).toHaveLength(1), { timeout: 1500 });
    const s = (fake.calls('SAVE_SETTINGS')[0] as Extract<PopupToSW, { type: 'SAVE_SETTINGS' }>).settings;
    expect(s.fillOnLoad).toEqual({ login: true, search: true, passenger: false, payment: true });
    expect(s.highlightPreferredTrains).toBe(false);
    expect(assertA11y()).toEqual([]);
  });

  it('Filling: "Close information pop-ups automatically" defaults on and saves dismissInfoPopups', async () => {
    render(<App />);
    await openSettings('Filling');
    const sw = (await screen.findByRole('switch', {
      name: /Close information pop-ups automatically \(never answers Yes\/No or confirm dialogs\)/,
    })) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    fireEvent.click(sw);
    await waitFor(() => expect(fake.calls('SAVE_SETTINGS')).toHaveLength(1), { timeout: 1500 });
    const s = (fake.calls('SAVE_SETTINGS')[0] as Extract<PopupToSW, { type: 'SAVE_SETTINGS' }>).settings;
    expect(s.dismissInfoPopups).toBe(false);
    expect(assertA11y()).toEqual([]);
  });

  it('Settings has no Security section, and no passphrase / lock / import-old-profiles controls anywhere', async () => {
    render(<App />);
    await openSettings();
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    const labels = within(nav)
      .getAllByRole('button')
      .map((b) => b.querySelector('.nav-list__label')?.textContent);
    expect(labels).toEqual([
      'Filling',
      'Defaults',
      'Alerts',
      'Backup',
      'Diagnostics',
      'About',
      'Danger zone',
    ]);
    expect(screen.queryByRole('button', { name: /^Security/ })).toBeNull();
    for (const section of labels) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${section}`) }));
      await new Promise((r) => setTimeout(r, 20));
      const text = document.body.textContent ?? '';
      expect(text).not.toMatch(/passphrase|Auto-lock|Lock now|Import old encrypted|Remove passphrase/i);
      expect(text).not.toMatch(/encrypted on this|encrypted vault/i);
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    }
  });

  it('About explains plain (not encrypted) storage', async () => {
    render(<App />);
    await openSettings('About');
    expect(
      await screen.findByText(
        "Your data is stored on this device in Chrome's extension storage. It is not encrypted; anyone using this Chrome profile can open the extension and see saved details.",
      ),
    ).toBeTruthy();
  });

  it('has no auto-click or typing-speed settings; password inputs are only the allowed ones', async () => {
    render(<App />);
    await openSettings();
    for (const section of ['Filling', 'Defaults', 'Alerts', 'Backup', 'Diagnostics', 'About']) {
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${section}`) }));
      await new Promise((r) => setTimeout(r, 20));
      const text = document.body.textContent ?? '';
      expect(text).not.toMatch(/typing speed|auto-?click|humani[sz]/i);
      expect(assertA11y()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    }
  });

  it('backup export downloads plain JSON directly: no passphrase prompt, warning shown', async () => {
    render(<App />);
    await openSettings('Backup');
    expect(
      await screen.findByText(
        "This file contains your IRCTC password, ID numbers and contact details in readable form. Anyone with the file can log in to your IRCTC account. Keep it private and don't upload it to shared folders.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export backup' }));
    await waitFor(() => expect(fake.calls('EXPORT_BACKUP')).toEqual([{ type: 'EXPORT_BACKUP' }]));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText(/passphrase/i)).toBeNull();
    const link = (await screen.findByRole('link', { name: /Save copilot-backup.json/ })) as HTMLAnchorElement;
    expect(link.getAttribute('download')).toBe('copilot-backup.json');
    expect(link.getAttribute('href')).toMatch(/^blob:/);
    expect(assertA11y()).toEqual([]);
  });

  const chooseFile = async (text: string) => {
    const input = (await screen.findByLabelText('Backup file')) as HTMLInputElement;
    const file = new File([text], 'backup.json', { type: 'application/json' });
    if (typeof (file as { text?: unknown }).text !== 'function')
      Object.assign(file, { text: async () => text });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
    await new Promise((r) => setTimeout(r, 20));
  };
  const okImport = () =>
    fake.onSW((m) =>
      m.type === 'IMPORT_BACKUP'
        ? { ok: true, data: { profiles: 1, passengers: 2, skipped: [] } }
        : undefined,
    );

  it('backup import of a plain (v3) file: no passphrase field, IMPORT_BACKUP without passphrase', async () => {
    okImport();
    render(<App />);
    await openSettings('Backup');
    const plain = JSON.stringify({
      format: 'irctc-copilot-backup',
      v: 3,
      encrypted: false,
      data: { vault: {} },
    });
    await chooseFile(plain);
    expect(screen.queryByLabelText('Backup passphrase')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Imported 1 profile and 2 passengers.')).toBeTruthy();
    expect(fake.calls('IMPORT_BACKUP')).toEqual([{ type: 'IMPORT_BACKUP', json: plain, mode: 'merge' }]);
  });

  it('backup import of an older encrypted (v2) file: no passphrase field; the SW "start fresh" text is shown', async () => {
    fake.onSW((m) =>
      m.type === 'IMPORT_BACKUP'
        ? {
            ok: false,
            error: 'BAD_REQUEST',
            message: 'Old encrypted backups are no longer supported — please start fresh.',
          }
        : undefined,
    );
    render(<App />);
    await openSettings('Backup');
    const legacy = JSON.stringify({ format: 'irctc-copilot-backup', v: 2, kdf: {}, iv: 'x', ct: 'y' });
    await chooseFile(legacy);
    expect(screen.queryByLabelText(/passphrase/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(
      await screen.findByText('Old encrypted backups are no longer supported — please start fresh.'),
    ).toBeTruthy();
    expect(fake.calls('IMPORT_BACKUP')).toEqual([{ type: 'IMPORT_BACKUP', json: legacy, mode: 'merge' }]);
    expect(assertA11y()).toEqual([]);
  });

  it('defaults (globals) load via GET_GLOBALS and save via SAVE_GLOBALS after validation', async () => {
    render(<App />);
    await openSettings('Defaults');
    const mobile = await screen.findByLabelText('Mobile');
    fireEvent.input(mobile, { target: { value: '12345' } });
    await new Promise((r) => setTimeout(r, 700));
    expect(fake.calls('SAVE_GLOBALS')).toHaveLength(0);
    fireEvent.input(mobile, { target: { value: '9123456789' } });
    await waitFor(() => expect(fake.calls('SAVE_GLOBALS')).toHaveLength(1), { timeout: 1500 });
  });

  it('Defaults: IRCTC password field (masked, reveal toggle, new-password) saves into the vault globals', async () => {
    render(<App />);
    await openSettings('Defaults');
    const pw = (await screen.findByLabelText('IRCTC password')) as HTMLInputElement;
    expect(pw.type).toBe('password');
    expect(pw.getAttribute('autocomplete')).toBe('new-password');
    expect(
      screen.getByText(
        /Saved on this device in Chrome's extension storage \(not encrypted\)\. We fill it on the IRCTC login page/,
      ),
    ).toBeTruthy();
    // No "set a passphrase" warnings or hints next to the password field.
    expect(screen.queryByText(/passphrase/i)).toBeNull();
    const reveal = screen.getByRole('button', { name: 'Show IRCTC password' });
    fireEvent.click(reveal);
    expect(reveal.getAttribute('aria-pressed')).toBe('true');
    expect(pw.type).toBe('text');
    fireEvent.click(reveal);
    expect(pw.type).toBe('password');
    fireEvent.input(pw, { target: { value: 'Secr3t pass!' } });
    await waitFor(() => expect(fake.calls('SAVE_GLOBALS')).toHaveLength(1), { timeout: 1500 });
    const g = (fake.calls('SAVE_GLOBALS')[0] as Extract<PopupToSW, { type: 'SAVE_GLOBALS' }>).globals;
    expect(g.irctcPassword).toBe('Secr3t pass!');
    expect(assertA11y()).toEqual([]);
  });

  it('Defaults: "Payment option" combobox suggests options for the payment type and saves the gateway', async () => {
    render(<App />);
    await openSettings('Defaults');
    fireEvent.change(await screen.findByLabelText('IRCTC payment option'), {
      target: { value: 'BHIM/UPI/USSD' },
    });
    const input = screen.getByLabelText('Payment option') as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(screen.getByText("Shown on IRCTC's payment page, e.g. Paytm UPI")).toBeTruthy();
    fireEvent.input(input, { target: { value: 'pay' } });
    const list = screen.getByRole('listbox', { name: 'Suggestions' });
    await waitFor(() =>
      expect(
        within(list)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Paytm UPI', 'Amazon Pay', 'Google Pay']),
    );
    fireEvent.click(within(list).getByRole('option', { name: 'Paytm UPI' }));
    await waitFor(
      () => {
        const saves = fake.calls('SAVE_GLOBALS') as Array<Extract<PopupToSW, { type: 'SAVE_GLOBALS' }>>;
        expect(saves.at(-1)?.globals.payment).toMatchObject({
          paymentType: 'BHIM/UPI/USSD',
          gateway: 'Paytm UPI',
        });
      },
      { timeout: 1500 },
    );
    expect(assertA11y()).toEqual([]);
  });

  it('Defaults: a payment option over 40 characters is not saved', async () => {
    render(<App />);
    await openSettings('Defaults');
    const input = (await screen.findByLabelText('Payment option')) as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'x'.repeat(41) } });
    fireEvent.blur(input);
    await new Promise((r) => setTimeout(r, 800));
    expect(fake.calls('SAVE_GLOBALS')).toHaveLength(0);
    expect(await screen.findByText('Keep the payment option under 40 characters.')).toBeTruthy();
  });

  it('Defaults: no "no passphrase" warning next to the IRCTC password field', async () => {
    render(<App />);
    await openSettings('Defaults');
    await screen.findByLabelText('IRCTC password');
    expect(screen.queryByText(/No passphrase set|Set a passphrase/i)).toBeNull();
  });

  it('Backup screen says backups are plain JSON and include the IRCTC password', async () => {
    render(<App />);
    await openSettings('Backup');
    expect(await screen.findByText(/plain JSON files .*including your saved IRCTC\s+password/)).toBeTruthy();
    expect(screen.queryByText(/password is not included|Passwords are not included/i)).toBeNull();
  });

  it('wipe-all needs typed confirmation, cancels pending saves, then shows Setup', async () => {
    render(<App />);
    await openSettings('Danger zone');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete all data…' }));
    const del = await screen.findByRole('button', { name: 'Delete everything' });
    expect((del as HTMLButtonElement).disabled).toBe(true);
    fireEvent.input(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'delete' } });
    fireEvent.click(del);
    await waitFor(() => expect(fake.calls('WIPE_ALL')).toHaveLength(1));
    expect(await screen.findByRole('heading', { name: /welcome/i })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(fake.calls('SAVE_SETTINGS')).toHaveLength(0);
  });

  it('About shows version and the not-affiliated disclaimer', async () => {
    render(<App />);
    await openSettings('About');
    expect(await screen.findByText(/version 2\.0\.0/)).toBeTruthy();
    expect(screen.getByText(/Not affiliated with IRCTC/)).toBeTruthy();
  });
  it('Diagnostics: "Copy page structure" copies the sanitized outline to the clipboard', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fake.onContent((m) =>
      m.type === 'GET_FIELD_DIAGNOSTICS'
        ? {
            ok: true,
            data: {
              page: 'passenger',
              fields: [{ key: 'options.confirmBerthsOnly', found: true, strategy: 'labelText' }],
              structure: '# page: passenger\napp-passenger-input',
            },
          }
        : undefined,
    );
    render(<App />);
    await openSettings('Diagnostics');
    fireEvent.click(await screen.findByRole('button', { name: 'Copy page structure' }));
    expect(await screen.findByText('Copied — paste it to your developer')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('# page: passenger\napp-passenger-input');
    expect(fake.contentCalls).toContainEqual({ type: 'GET_FIELD_DIAGNOSTICS' });
    expect(screen.getByText('labelText')).toBeTruthy();
    expect(assertA11y()).toEqual([]);
  });

  it('Diagnostics: debug log groups one fill (summary + per-item reasons), newest first', async () => {
    const e = (id: number, details: string, outcome: 'success' | 'failure', group?: string) => ({
      id: `t-${id}`,
      timestamp: 1_766_100_000_000 + id * 1000,
      actionType: 'autofill' as const,
      targetPage: 'search',
      outcome,
      details,
      ...(group ? { group } : {}),
    });
    fake.onSW((m) =>
      m.type === 'GET_DIAGNOSTICS'
        ? {
            ok: true,
            data: {
              log: [
                e(1, 'fill search: 4 filled, 0 skipped, 0 failed', 'success', 'fill-search-a-1'),
                e(2, 'popup dialog: dismissed (informational) — buttons: OK', 'success'),
                e(3, 'fill search: 3 filled, 1 skipped, 1 failed', 'failure', 'fill-search-b-2'),
                e(4, 'search.to (To station): failed — noPanel: wanted YPR', 'failure', 'fill-search-b-2'),
                e(5, 'search.quota (Quota): skipped — same', 'success', 'fill-search-b-2'),
              ],
              storage: { usedBytes: 2048, quotaBytes: 10485760, percentUsed: 0.02 },
            },
          }
        : undefined,
    );
    render(<App />);
    await openSettings('Diagnostics');
    const list = await screen.findByRole('list', { name: 'Debug log entries' });
    const groups = Array.from(list.children) as HTMLElement[];
    expect(groups).toHaveLength(3);
    expect(groups[0].textContent).toContain('fill search: 3 filled, 1 skipped, 1 failed');
    const sub = within(groups[0]).getByRole('list', { name: 'Fields not filled' });
    expect(Array.from(sub.children).map((li) => li.textContent)).toEqual([
      'search.to (To station): failed — noPanel: wanted YPR · the suggestion list did not open',
      'search.quota (Quota): skipped — same · already set',
    ]);
    expect(groups[1].textContent).toContain('popup dialog: dismissed');
    expect(groups[2].textContent).toContain('fill search: 4 filled');
    expect(assertA11y()).toEqual([]);
  });
});
