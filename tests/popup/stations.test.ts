import { describe, it, expect } from 'vitest';
import { STATIONS, matchStations, parseFreeStation } from '../../src/data/stations';

describe('station data', () => {
  it('has unique, well-formed codes', () => {
    const codes = STATIONS.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{1,5}$/);
    expect(STATIONS.length).toBeGreaterThan(150);
  });

  it('ranks code prefix first, then name/alias word prefix', () => {
    expect(matchStations('NDLS')[0].code).toBe('NDLS');
    expect(matchStations('mum').map((s) => s.code)).toContain('MMCT');
    expect(matchStations('allahabad')[0].code).toBe('PRYJ');
    expect(matchStations('bangalore').map((s) => s.code)).toContain('SBC');
  });

  it('accepts free-typed codes with optional name', () => {
    expect(parseFreeStation('xyz')).toEqual({ code: 'XYZ', name: 'XYZ' });
    expect(parseFreeStation('ABC - Some Halt')).toEqual({ code: 'ABC', name: 'SOME HALT' });
    expect(parseFreeStation('toolongcode')).toBeNull();
  });
});
