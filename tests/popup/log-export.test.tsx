import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, type FakeChrome } from './chrome-mock';
import { assertA11y } from './a11y';
import {
  buildLogJson,
  buildLogText,
  localIso,
  logFilename,
  settingsSummary,
  shortBrowser,
} from '../../src/popup/lib/log-export';
import { DEFAULT_SETTINGS_V2, type DebugLogEntry } from '../../src/types/model';

let fake: FakeChrome;

function readBlob(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });
}

const T0 = new Date(2026, 11, 19, 9, 5, 7).getTime(); // local time
const e = (id: number, details: string, outcome: 'success' | 'failure', group?: string): DebugLogEntry => ({
  id: `t-${id}`,
  timestamp: T0 + id * 60_000,
  actionType: 'autofill',
  targetPage: 'passenger',
  outcome,
  details,
  ...(group ? { group } : {}),
});

/** Seeded log: already-redacted entries, plus raw values that must not survive the export. */
const LOG: DebugLogEntry[] = [
  e(1, 'fill passenger: 4 filled, 0 skipped, 0 failed', 'success', 'fill-passenger-a'),
  e(2, 'popup dialog: dismissed (informational) — buttons: OK', 'success'),
  e(3, 'fill passenger: 3 filled, 1 skipped, 1 failed', 'failure', 'fill-passenger-b'),
  e(4, 'passenger.0.name (Name): failed — noPanel: name=[REDACTED]', 'failure', 'fill-passenger-b'),
  // Defence in depth: these raw values must be redacted again by the export.
  e(
    5,
    'passenger.0.idNumber: skipped — same, id=ABCDE1234F aadhaar 1234 5678 9012',
    'success',
    'fill-passenger-b',
  ),
  e(6, 'contact: mobile 9876543210 email asha@example.com', 'success', 'fill-passenger-b'),
];
const RAW_SECRETS = ['ABCDE1234F', '1234 5678 9012', '9876543210', 'asha@example.com'];

const META = {
  version: '2.0.0',
  browser: 'Chrome 131 (Macintosh)',
  settings: { ...DEFAULT_SETTINGS_V2, tatkal: { ...DEFAULT_SETTINGS_V2.tatkal, remindersEnabled: true } },
  now: new Date(2026, 11, 19, 14, 3, 0),
};

describe('log export (pure)', () => {
  it('filename is irctc-copilot-log-YYYY-MM-DD-HHmm.txt in local time', () => {
    expect(logFilename(new Date(2026, 0, 5, 7, 9))).toBe('irctc-copilot-log-2026-01-05-0709.txt');
    expect(logFilename(META.now, 'json')).toBe('irctc-copilot-log-2026-12-19-1403.json');
    expect(logFilename(META.now)).toMatch(/^irctc-copilot-log-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
  });

  it('localIso is local time with the UTC offset', () => {
    expect(localIso(T0)).toMatch(/^2026-12-19T09:05:07[+-]\d{2}:\d{2}$/);
  });

  it('shortBrowser never returns the full user agent', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.86 Safari/537.36';
    expect(shortBrowser(ua)).toBe('Chrome 131 (Macintosh)');
    expect(shortBrowser('curl/8')).toBe('Unknown browser');
  });

  it('settings summary has on/off switches only (no free text)', () => {
    const s = settingsSummary(DEFAULT_SETTINGS_V2);
    expect(Object.values(s).every((v) => typeof v === 'boolean')).toBe(true);
    expect(Object.keys(s)).not.toContain('languageChoice');
  });

  it('text: header, then one block per fill newest first with item lines and reason hints', () => {
    const text = buildLogText(LOG, META);
    const lines = text.split('\n');
    expect(lines[0]).toBe('IRCTC Booking Co-pilot debug log');
    expect(text).toContain('Extension version: 2.0.0');
    expect(text).toContain('Browser: Chrome 131 (Macintosh)');
    expect(text).toMatch(/Settings: debugLogging=on, showFillPreview=on, .*tatkalReminders=on/);
    expect(text).toContain('Entries: 6 in 3 groups (newest first)');
    const blocks = text.split('\n\n').slice(1).filter(Boolean);
    expect(blocks).toHaveLength(3);
    expect(blocks[0].split('\n')[0]).toMatch(
      /^2026-12-19T09:08:07[+-]\d\d:\d\d autofill passenger failure: fill passenger: 3 filled, 1 skipped, 1 failed$/,
    );
    expect(blocks[0]).toContain(
      'passenger failure: passenger.0.name (Name): failed — noPanel: name=[REDACTED] (the suggestion list did not open)',
    );
    expect(
      blocks[0]
        .split('\n')
        .slice(1)
        .every((l) => l.startsWith('  - ')),
    ).toBe(true);
    expect(blocks[1]).toContain('popup dialog: dismissed');
    expect(blocks[2]).toContain('fill passenger: 4 filled');
  });

  it('text and JSON never contain ID numbers, phone numbers, emails or the IRCTC password', () => {
    const settings = { ...META.settings } as Record<string, unknown>;
    settings.irctcPassword = 'Zx9!irctc-Pw'; // must never be copied from settings
    for (const out of [
      buildLogText(LOG, { ...META, settings: settings as never }),
      buildLogJson(LOG, { ...META, settings: settings as never }),
    ]) {
      for (const secret of [...RAW_SECRETS, 'Zx9!irctc-Pw']) expect(out).not.toContain(secret);
      expect(out).toContain('[REDACTED]');
    }
  });

  it('JSON variant: same grouping, parseable', () => {
    const j = JSON.parse(buildLogJson(LOG, META));
    expect(j).toMatchObject({ format: 'irctc-copilot-log', version: '2.0.0' });
    expect(j.groups).toHaveLength(3);
    expect(j.groups[0][0].details).toBe('fill passenger: 3 filled, 1 skipped, 1 failed');
    expect(j.groups[0][1].reason).toBe('the suggestion list did not open');
  });
});

describe('Diagnostics → Download log', () => {
  let blobs: Blob[];
  beforeEach(() => {
    fake = installChrome();
    blobs = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return `blob:log-${blobs.length}`;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  async function openDiagnostics() {
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Diagnostics/ }));
  }

  it('empty log: Download log / Download JSON disabled with a hint', async () => {
    render(<App />);
    await openDiagnostics();
    const btn = (await screen.findByRole('button', { name: 'Download log' })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Download JSON' }) as HTMLButtonElement).disabled).toBe(true);
    const hint = screen.getByText(/Nothing to download yet/);
    expect(btn.getAttribute('aria-describedby')).toBe(hint.id);
    fireEvent.click(btn);
    expect(blobs).toHaveLength(0);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(assertA11y()).toEqual([]);
  });

  it('builds a redacted text file and offers it as a "Save …" download link (no programmatic click)', async () => {
    fake.onSW((m) =>
      m.type === 'GET_DIAGNOSTICS'
        ? {
            ok: true,
            data: { log: LOG, storage: { usedBytes: 2048, quotaBytes: 10485760, percentUsed: 0.02 } },
          }
        : undefined,
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    render(<App />);
    await openDiagnostics();
    fireEvent.click(await screen.findByRole('button', { name: 'Download log' }));
    const link = (await screen.findByRole('link', { name: /^Save irctc-copilot-log-/ })) as HTMLAnchorElement;
    expect(link.getAttribute('download')).toMatch(/^irctc-copilot-log-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
    expect(link.getAttribute('href')).toBe('blob:log-1');
    expect(clickSpy).not.toHaveBeenCalled();
    expect(blobs[0].type).toBe('text/plain;charset=utf-8');
    const text = await readBlob(blobs[0]);
    expect(text).toContain('Extension version: 2.0.0');
    expect(text).toMatch(/autofill passenger failure: fill passenger: 3 filled, 1 skipped, 1 failed/);
    for (const secret of RAW_SECRETS) expect(text).not.toContain(secret);
    // The on-screen list is unchanged.
    const list = screen.getByRole('list', { name: 'Debug log entries' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }));
    const jsonLink = (await screen.findByRole('link', { name: /\.json$/ })) as HTMLAnchorElement;
    expect(jsonLink.getAttribute('download')).toMatch(/^irctc-copilot-log-.*\.json$/);
    expect(JSON.parse(await readBlob(blobs[1])).groups).toHaveLength(3);
    expect(assertA11y()).toEqual([]);
  });
});
