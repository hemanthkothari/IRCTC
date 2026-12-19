// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DiagnosticsLog, knownValuesFrom, DIAGNOSTICS_MAX } from '../../src/logging/diagnostics';
import { createDebugLogger } from '../../src/logging/debug-logger';
import { emptyVaultData } from '../../src/vault/vault-data';
import { FakeArea, FakeClock } from '../helpers/fake-chrome';
import { passenger } from '../profiles/fixtures';

describe('DiagnosticsLog', () => {
  it('keeps a well-formed fill group id and drops a malformed one', async () => {
    const a = new FakeArea();
    const d = new DiagnosticsLog(a, new FakeClock(), async () => true);
    const base = { actionType: 'fill' as const, targetPage: 'search', outcome: 'failure' as const };
    await d.add({
      ...base,
      details: 'search.to (To station): failed — noPanel: wanted YPR',
      group: 'fill-search-k3-1',
    });
    await d.add({ ...base, details: 'y', group: 'has spaces / Asha Rao' });
    const [one, two] = await d.get();
    expect(one).toMatchObject({
      group: 'fill-search-k3-1',
      details: 'search.to (To station): failed — noPanel: wanted YPR',
    });
    expect(two.group).toBeUndefined();
  });

  it('writes nothing when disabled', async () => {
    const a = new FakeArea();
    const d = new DiagnosticsLog(a, new FakeClock(), async () => false);
    await d.add({ actionType: 'fill', targetPage: 'passenger', outcome: 'success', details: 'x' });
    expect(a.raw('diagnostics')).toBeUndefined();
  });

  it('redacts known values + patterns, maps action types, ring buffer of 500', async () => {
    const a = new FakeArea();
    const d = new DiagnosticsLog(a, new FakeClock(), async () => true);
    const v = emptyVaultData();
    v.passengers.p1 = passenger({ name: 'Meena Iyer', idProof: { type: 'PAN Card', number: 'ABCDE1234F' } });
    v.globals.irctcUsername = 'meena_i';
    d.setKnownValues(knownValuesFrom(v));
    await d.add({
      actionType: 'vault',
      targetPage: 'login',
      outcome: 'success',
      details: 'Filled Meena (meena_i) ABCDE1234F 9876543210',
    });
    const [e] = await d.get();
    expect(e.actionType).toBe('encryption');
    expect(e.details).not.toMatch(/Meena|meena_i|ABCDE1234F|9876543210/);
    for (let i = 0; i < DIAGNOSTICS_MAX + 20; i++)
      await d.add({ actionType: 'detect', targetPage: 'x', outcome: 'success', details: `n${i}` });
    const log = await d.get();
    expect(log).toHaveLength(DIAGNOSTICS_MAX);
    expect(log.at(-1)!.details).toBe(`n${DIAGNOSTICS_MAX + 19}`);
    await d.clear();
    expect(await d.get()).toEqual([]);
  });

  it('legacy createDebugLogger is off by default', () => {
    const l = createDebugLogger();
    l.log({ actionType: 'error', targetPage: 'x', outcome: 'failure', details: 'y' });
    expect(l.getEntries()).toEqual([]);
  });
});
