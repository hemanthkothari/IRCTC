// Feature: irctc-booking-extension, Property 12: Station autocomplete matching correctness
// **Validates: Requirements 17.2**

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { matchStationEntry } from '../../src/content/page-detector';

// --- Helpers ---

/** Create an HTMLElement with given text content */
function makeEntry(text: string): HTMLElement {
  const el = document.createElement('li');
  el.textContent = text;
  return el;
}

/** Arbitrary for station codes: 2-5 uppercase alpha chars */
const arbStationCode = fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')), {
  minLength: 2,
  maxLength: 5,
});

/** Arbitrary for station names: non-empty alpha strings with spaces */
const arbStationName = fc
  .array(
    fc.stringOf(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ '.split('')), {
      minLength: 2,
      maxLength: 12,
    }),
    { minLength: 1, maxLength: 3 },
  )
  .map((parts) => parts.join(' ').trim())
  .filter((s) => s.length >= 2);

/** Arbitrary for a Station object */
const arbStation = fc.record({
  name: arbStationName,
  code: arbStationCode,
});

describe('Property 12: Station autocomplete matching correctness', () => {
  it('returns the entry matching by exact station code (case-insensitive)', () => {
    fc.assert(
      fc.property(arbStation, (station) => {
        // Create a dropdown entry that contains the station code
        const entryText = `${station.name} - ${station.code}`;
        const matchingEntry = makeEntry(entryText);
        const otherEntry = makeEntry('SOME OTHER STATION - ZZZ');
        const entries = [otherEntry, matchingEntry];

        const result = matchStationEntry(entries, station);
        expect(result).toBe(matchingEntry);
      }),
      { numRuns: 100 },
    );
  });

  it('returns the entry matching by exact station name (case-insensitive)', () => {
    fc.assert(
      fc.property(arbStation, (station) => {
        // Create a dropdown entry that contains only the station name
        const matchingEntry = makeEntry(station.name);
        const otherEntry = makeEntry('COMPLETELY DIFFERENT');
        const entries = [otherEntry, matchingEntry];

        const result = matchStationEntry(entries, station);
        expect(result).toBe(matchingEntry);
      }),
      { numRuns: 100 },
    );
  });

  it('returns null when no entry matches the station', () => {
    fc.assert(
      fc.property(arbStation, (station) => {
        // Create entries that definitely don't match
        const entries = [
          makeEntry('XYZNONEXISTENT - QQQ'),
          makeEntry('ANOTHER FAKE - RRR'),
        ];

        const result = matchStationEntry(entries, station);
        expect(result).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('matches code regardless of case in dropdown text', () => {
    fc.assert(
      fc.property(arbStation, (station) => {
        // Create entry with lowercase code
        const entryText = `${station.name.toLowerCase()} - ${station.code.toLowerCase()}`;
        const matchingEntry = makeEntry(entryText);
        const entries = [matchingEntry];

        const result = matchStationEntry(entries, station);
        expect(result).toBe(matchingEntry);
      }),
      { numRuns: 100 },
    );
  });

  it('never returns a non-matching entry', () => {
    fc.assert(
      fc.property(arbStation, arbStation, (targetStation, otherStation) => {
        // Ensure the other station is truly different
        fc.pre(
          otherStation.code.toLowerCase() !== targetStation.code.toLowerCase() &&
          otherStation.name.toLowerCase() !== targetStation.name.toLowerCase() &&
          !otherStation.name.toLowerCase().includes(targetStation.name.toLowerCase()) &&
          !targetStation.name.toLowerCase().includes(otherStation.name.toLowerCase()),
        );

        const otherEntry = makeEntry(`${otherStation.name} - ${otherStation.code}`);
        const entries = [otherEntry];

        const result = matchStationEntry(entries, targetStation);
        expect(result).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
