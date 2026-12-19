// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  IST_OFFSET_MS,
  computeNextOpenings,
  nextOpeningAt,
  nextOpeningFor,
  toLocalTime,
} from '../../src/tatkal/tatkal-timer';

const ist = (y: number, mo: number, d: number, h: number, mi = 0, s = 0) =>
  Date.UTC(y, mo - 1, d, h, mi, s) - IST_OFFSET_MS;

describe('nextOpeningAt', () => {
  it('before 10:00 IST → today 10:00', () => {
    expect(nextOpeningAt(10, ist(2026, 12, 19, 9, 59, 59))).toBe(ist(2026, 12, 19, 10));
  });
  it('exactly at / after opening rolls over to tomorrow', () => {
    expect(nextOpeningAt(10, ist(2026, 12, 19, 10))).toBe(ist(2026, 12, 20, 10));
    expect(nextOpeningAt(11, ist(2026, 12, 19, 10, 30))).toBe(ist(2026, 12, 19, 11));
  });
  it('handles IST date ≠ UTC date (e.g. 23:30 UTC = 05:00 IST next day)', () => {
    const utc2330 = Date.UTC(2026, 11, 31, 23, 30);
    expect(nextOpeningAt(10, utc2330)).toBe(ist(2027, 1, 1, 10));
  });
  it('year / leap-day boundaries', () => {
    expect(nextOpeningAt(11, ist(2028, 2, 28, 12))).toBe(ist(2028, 2, 29, 11));
    expect(nextOpeningAt(10, ist(2026, 12, 31, 18))).toBe(ist(2027, 1, 1, 10));
  });
  it('property: result is in (now, now+24h] and lands on the hour in IST', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) }),
        fc.constantFrom(10, 11),
        (now, h) => {
          const at = nextOpeningAt(h, now);
          expect(at).toBeGreaterThan(now);
          expect(at - now).toBeLessThanOrEqual(24 * 3600_000);
          const d = new Date(at + IST_OFFSET_MS);
          expect([d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]).toEqual([h, 0, 0]);
        },
      ),
    );
  });
});

describe('computeNextOpenings with clock offset (at = SERVER clock)', () => {
  it('server ahead by 2 min: AC already open on the server ⇒ rolls to tomorrow; at is NOT offset-corrected', () => {
    const local = ist(2026, 12, 19, 9, 59, 0);
    const o = computeNextOpenings(local, 120_000);
    expect(o.find((x) => x.kind === 'Tatkal-AC')!.at).toBe(ist(2026, 12, 20, 10));
    expect(o.find((x) => x.kind === 'PremiumTatkal-NonAC')!.at).toBe(ist(2026, 12, 19, 11));
    expect(o[0].at).toBeLessThanOrEqual(o[3].at);
    expect(nextOpeningFor('AC', ist(2026, 12, 19, 9), null)).toBe(ist(2026, 12, 19, 10));
  });

  it.each([90_000, -90_000])(
    'offset %i ms: at is the exact IST opening; countdown = at − (local + offset)',
    (off) => {
      const local = ist(2026, 12, 19, 9, 50, 0);
      const o = computeNextOpenings(local, off);
      const ac = o.find((x) => x.kind === 'Tatkal-AC')!.at;
      const nonAc = o.find((x) => x.kind === 'Tatkal-NonAC')!.at;
      expect(ac).toBe(ist(2026, 12, 19, 10)); // exact server-clock opening, no offset applied
      expect(nonAc).toBe(ist(2026, 12, 19, 11));
      expect(ac - (local + off)).toBe(10 * 60_000 - off); // server is `off` closer to (or further from) 10:00
      expect(nextOpeningFor('AC', local, off)).toBe(ac);
      expect(toLocalTime(ac, off)).toBe(ac - off);
      expect(toLocalTime(ac, null)).toBe(ac);
    },
  );

  it('offset −90 s right after the local opening: server has not opened yet ⇒ still today', () => {
    const local = ist(2026, 12, 19, 10, 0, 30); // server = 09:59:00
    expect(nextOpeningFor('AC', local, -90_000)).toBe(ist(2026, 12, 19, 10));
    expect(nextOpeningFor('AC', local, 0)).toBe(ist(2026, 12, 20, 10));
  });
});
