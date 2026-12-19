import { describe, it, expect } from 'vitest';
import {
  REASON_CODES,
  REASON_TEXT,
  reasonText,
  safeCode,
  sanitizeDetail,
  stationCodeOf,
} from '../../src/autofill/reasons';
import { fillLogLines, itemLine, newFillGroup } from '../../src/content/fill-log';
import { groupLog, reasonHint } from '../../src/popup/lib/log-groups';
import { redactPII } from '../../src/logging/pii-redactor';
import { LOG_GROUP_RE } from '../../src/logging/diagnostics';
import type { DebugLogEntry, FillReport } from '../../src/types/model';

describe('reason codes', () => {
  it('has friendly text for every code', () => {
    expect(REASON_CODES).toEqual([
      'notFound',
      'same',
      'nonEmpty',
      'userEdited',
      'unsupported',
      'noPanel',
      'noMatch',
      'verifyFailed',
      'timeout',
      'aborted',
      'refused',
      'unverified',
    ]);
    for (const c of REASON_CODES) expect(REASON_TEXT[c]).toMatch(/\w/);
    expect(reasonText('noMatch', 'wanted YPR, 8 suggestions')).toBe(
      'no matching option in the list (wanted YPR, 8 suggestions)',
    );
    expect(reasonText(undefined)).toBe('');
  });

  it('station codes: from IRCTC items, bare codes; anything else is "?"', () => {
    expect(stationCodeOf('YESVANTPUR JN - YPR (BENGALURU)')).toBe('YPR');
    expect(stationCodeOf('KSR BENGALURU - SBC (BENGALURU)')).toBe('SBC');
    expect(stationCodeOf('ypr')).toBe('YPR');
    expect(stationCodeOf('Asha Rao')).toBeNull();
    expect(safeCode('MMCT')).toBe('MMCT');
    expect(safeCode('Asha Rao')).toBe('?');
    expect(safeCode(undefined)).toBe('?');
  });

  it('sanitizeDetail drops emails, long numbers and odd characters', () => {
    expect(sanitizeDetail('mail asha@example.in, id 123412341234 <b>')).toBe('mail … id … b');
    expect(sanitizeDetail('x'.repeat(300))).toHaveLength(120);
  });
});

const report = (items: FillReport['items']): FillReport => ({
  page: 'search',
  filled: items.filter((i) => i.status === 'filled').length,
  skipped: items.filter((i) => i.status === 'skipped').length,
  failed: items.filter((i) => i.status === 'failed' || i.status === 'verifyFailed').length,
  items,
  durationMs: 12,
  undoAvailable: true,
});

describe('fill log lines', () => {
  it('one summary + one line per skipped / failed / verifyFailed item, with reason codes and details', () => {
    const lines = fillLogLines(
      'search',
      report([
        { key: 'search.from', label: 'From station', status: 'filled' },
        { key: 'search.to', label: 'To station', status: 'failed', reason: 'noPanel', detail: 'wanted YPR' },
        {
          key: 'search.class',
          label: 'Class',
          status: 'verifyFailed',
          reason: 'verifyFailed',
          detail: 'shows "All Classes"',
        },
        { key: 'search.quota', label: 'Quota', status: 'skipped', reason: 'same' },
      ]),
      'request',
    );
    expect(lines).toEqual([
      { outcome: 'failure', details: 'fill search: 1 filled, 1 skipped, 2 failed', durationMs: 12 },
      { outcome: 'failure', details: 'search.to (To station): failed — noPanel: wanted YPR' },
      {
        outcome: 'failure',
        details: 'search.class (Class): verifyFailed — verifyFailed: shows "All Classes"',
      },
      { outcome: 'success', details: 'search.quota (Quota): skipped — same' },
    ]);
    expect(fillLogLines('search', report([]), 'load')[0].details).toBe(
      'fill search: 0 filled, 0 skipped, 0 failed (on page load)',
    );
  });

  it('lines survive the service worker redactor intact (no false positives) and carry no values', () => {
    const lines = [
      itemLine({
        key: 'passenger[0].name',
        label: 'P1 name',
        status: 'failed',
        reason: 'notFound',
      }),
      itemLine({ key: 'contact.email', label: 'Email', status: 'skipped', reason: 'nonEmpty' }),
      itemLine({
        key: 'search.to',
        label: 'To station',
        status: 'failed',
        reason: 'noMatch',
        detail: 'wanted YPR, 8 suggestions',
      }),
      itemLine({
        key: 'search.to',
        label: 'To station',
        status: 'verifyFailed',
        reason: 'verifyFailed',
        detail: 'wanted YPR, input shows "SBC"',
      }),
    ];
    for (const l of lines) expect(redactPII(l, ['Asha Rao', '9123456780'])).toBe(l);
    // A detail that somehow carried a value is cleaned before it is logged.
    expect(
      itemLine({ key: 'x', label: 'X', status: 'failed', reason: 'noMatch', detail: 'a 9123456780 b@c.in' }),
    ).toBe('x (X): failed — noMatch: a … …');
  });

  it('group ids are short and match the SW validator', () => {
    const g = newFillGroup('confirmation', 1_766_100_000_000);
    expect(g).toMatch(LOG_GROUP_RE);
    expect(g.startsWith('fill-confirmation-')).toBe(true);
    expect(newFillGroup('search')).not.toBe(newFillGroup('search'));
  });
});

describe('debug log viewer grouping', () => {
  const e = (id: number, details: string, group?: string): DebugLogEntry => ({
    id: String(id),
    timestamp: id,
    actionType: 'autofill',
    targetPage: 'search',
    outcome: 'success',
    details,
    ...(group ? { group } : {}),
  });
  it('groups by fill, newest first; lone entries stay single', () => {
    const g = groupLog([e(1, 'a', 'g1'), e(2, 'b'), e(3, 'c', 'g2'), e(4, 'd', 'g2'), e(5, 'e', 'g1')]);
    expect(g.map((x) => x.map((y) => y.details))).toEqual([['c', 'd'], ['b'], ['a', 'e']]);
    expect(groupLog([e(1, 'a'), e(2, 'b'), e(3, 'c')], 2).map((x) => x[0].details)).toEqual(['c', 'b']);
  });
  it('reasonHint explains the reason code of a per-item line', () => {
    expect(reasonHint('search.to (To station): failed — noPanel: wanted YPR')).toBe(
      'the suggestion list did not open',
    );
    expect(reasonHint('fill search: 3 filled')).toBeNull();
    expect(reasonHint('x (X): failed — whatever')).toBeNull();
  });
});
