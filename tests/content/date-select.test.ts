// Train list: after the class tile, select the JOURNEY-DATE availability cell on the preferred train
// (one guarded click), then focus Book Now. Never another date / row, never Book Now, no click when the
// date is unknown, sold out (REGRET), already selected or picked by the user.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import {
  cellStatus,
  dateCellFor,
  dateCellsOf,
  planDateStep,
  readJourneyDate,
  selectJourneyDate,
} from '../../src/content/date-select';
import { findDates, formatDayMonth, parseIrctcDate, withYear } from '../../src/autofill/selectors/train-list';
import type { TrackerOptions } from '../../src/autofill/user-edit-tracker';
import { NEXT_CLASS } from '../../src/content/ui/overlay';
import { DEFAULT_SETTINGS_V2 } from '../../src/types/model';
import type { FillData, Reply } from '../../src/types/messages';
import { createChromeStub, type ChromeStub } from '../fixtures/chrome-stub';
import { installFakePrimeng, type Shim, type ShimOptions } from '../fixtures/fake-primeng';
import { mount, trainListPage, type TrainListOpts } from '../fixtures/nget/pages';

const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
const SETTINGS = {
  ...DEFAULT_SETTINGS_V2,
  fillOnLoad: { login: false, search: false, passenger: false, payment: false },
};
const TODAY = new Date(2026, 11, 19);
let shim: Shim | null;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;
let bookNowClicks: number;
let roots: ShadowRoot[];
const origAttach = Element.prototype.attachShadow;
const onClick = (e: Event) => {
  const el = (e.target as HTMLElement).closest('button');
  if (el && /book\s*now/i.test(el.textContent ?? '')) bookNowClicks++;
};

function start(
  o: {
    page?: TrainListOpts;
    shim?: ShimOptions | false;
    tracker?: TrackerOptions;
    departureDate?: string;
  } = {},
) {
  mount(trainListPage(o.page), '/nget/booking/train-list');
  if (o.shim !== false) shim = installFakePrimeng(document, o.shim ?? {});
  const fill = (): Reply<FillData> => ({
    ok: true,
    data: {
      page: 'trainList',
      preferredTrains: ['12954'],
      preferredClass: '3A',
      ...(o.departureDate ? { departureDate: o.departureDate } : {}),
    },
  });
  chromeStub = createChromeStub({ settings: SETTINGS, fillData: fill as never });
  app = startContentApp({
    win: window,
    doc: document,
    chrome: chromeStub,
    tracker: o.tracker,
    today: () => TODAY,
  });
}

const row = (num: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('app-train-avl-enq')).find((r) =>
    r.textContent!.includes(`(${num})`),
  )!;
const bookNow = (num: string) =>
  Array.from(row(num).querySelectorAll('button')).find((b) => b.textContent === 'Book Now') ?? null;
const cell = (num: string, date: string) =>
  row(num).querySelector<HTMLElement>(`.avl-date[data-date="${date}"]`)!;
const toastText = () => roots.map((r) => r.querySelector('.toast .msg')?.textContent ?? '').join('|');

beforeEach(() => {
  shim = null;
  bookNowClicks = 0;
  roots = [];
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const r = origAttach.call(this, init);
    roots.push(r);
    return r;
  };
  document.addEventListener('click', onClick, true);
});
afterEach(() => {
  // Book Now is never clicked, in every path.
  expect(bookNowClicks).toBe(0);
  expect(shim?.bookNowClicks ?? 0).toBe(0);
  expect(shim?.commitClicks ?? []).toEqual([]);
  app?.teardown();
  app = null;
  shim?.dispose();
  Element.prototype.attachShadow = origAttach;
  document.removeEventListener('click', onClick, true);
  document.body.innerHTML = '';
});

describe('IRCTC date parsing', () => {
  it('reads the IRCTC formats (day + month; year when written)', () => {
    const dm = (t: string) => {
      const d = parseIrctcDate(t);
      return d && [d.day, d.month, d.year];
    };
    expect(dm('Sat, 20 Dec')).toEqual([20, 12, null]);
    expect(dm('20 Dec 2026')).toEqual([20, 12, 2026]);
    expect(dm('Sun, 20 Dec 2026')).toEqual([20, 12, 2026]);
    expect(dm('20-12-2026')).toEqual([20, 12, 2026]);
    expect(dm('20/12/2026')).toEqual([20, 12, 2026]);
    expect(dm('20.12.2026')).toEqual([20, 12, 2026]);
    expect(dm('2026-12-20')).toEqual([20, 12, 2026]);
    expect(dm('20-Dec-2026')).toEqual([20, 12, 2026]);
    expect(dm('Sunday, 20th December')).toEqual([20, 12, null]);
    expect(dm('December 20, 2026')).toEqual([20, 12, 2026]);
    expect(dm('Mon, 1 Jan')).toEqual([1, 1, null]);
    expect(dm('NDLS → MMCT | Sun, 20 Dec | 3 Results')).toEqual([20, 12, null]);
  });

  it('rejects impossible, missing and ambiguous dates', () => {
    expect(parseIrctcDate('31/02/2026')).toBeNull();
    expect(parseIrctcDate('32 Dec')).toBeNull();
    expect(parseIrctcDate('AVAILABLE-0023')).toBeNull();
    expect(parseIrctcDate('WL 14')).toBeNull();
    expect(parseIrctcDate('GNWL12/WL5')).toBeNull();
    expect(parseIrctcDate('Sun, 20 Dec Mon, 21 Dec')).toBeNull(); // two dates
    expect(parseIrctcDate('20 Dec 2026 · 20/12/2026')).toEqual({ day: 20, month: 12, year: 2026 }); // same day
    expect(findDates('Sun, 20 Dec Mon, 21 Dec 22 Dec')).toHaveLength(3);
  });

  it('infers the year (journeys are in the future) and formats "20 Dec"', () => {
    expect(withYear({ day: 20, month: 12, year: null }, TODAY).year).toBe(2026);
    expect(withYear({ day: 18, month: 12, year: null }, TODAY).year).toBe(2026); // yesterday tolerated
    expect(withYear({ day: 2, month: 1, year: null }, TODAY).year).toBe(2027);
    expect(withYear({ day: 2, month: 1, year: 2026 }, TODAY).year).toBe(2026);
    expect(formatDayMonth({ day: 20, month: 12 })).toBe('20 Dec');
  });
});

describe('journey date of the current search', () => {
  it('header first, then the journey-date input, then the saved departure date; null when unknown', () => {
    mount(trainListPage(), '/nget/booking/train-list');
    expect(readJourneyDate(document, '21/12/2026', TODAY)).toEqual({ day: 20, month: 12, year: 2026 });
    mount(trainListPage({ journeyDate: '22 Dec 2026' }), '/nget/booking/train-list');
    expect(readJourneyDate(document, null, TODAY)).toEqual({ day: 22, month: 12, year: 2026 });
    mount(trainListPage({ journeyDate: null }), '/nget/booking/train-list');
    // the date cells inside the rows never count as the journey date
    document.querySelector('.form-group')!.insertAdjacentHTML('beforeend', '<strong>Mon, 21 Dec</strong>');
    expect(readJourneyDate(document, null, TODAY)).toBeNull();
    document
      .querySelector('app-train-list')!
      .insertAdjacentHTML(
        'afterbegin',
        '<p-calendar formcontrolname="journeyDate"><input type="text" value="23/12/2026"></p-calendar>',
      );
    expect(readJourneyDate(document, '21/12/2026', TODAY)).toEqual({ day: 23, month: 12, year: 2026 });
    document.querySelector('p-calendar')!.remove();
    expect(readJourneyDate(document, '21/12/2026', TODAY)).toEqual({ day: 21, month: 12, year: 2026 });
    expect(readJourneyDate(document, 'not a date', TODAY)).toBeNull();
  });

  it('conflicting header dates are ambiguous (no guess)', () => {
    mount(trainListPage({ journeyDate: null }), '/nget/booking/train-list');
    document
      .querySelector('.train-list-header')!
      .insertAdjacentHTML(
        'beforeend',
        '<span class="date-a">Sun, 20 Dec</span><span class="date-b">Mon, 21 Dec</span>',
      );
    expect(readJourneyDate(document, null, TODAY)).toBeNull();
  });
});

describe('date cells of a train row', () => {
  it('finds one innermost cell per date with its status', () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    const cells = dateCellsOf(row('12954'));
    expect(cells.map((c) => c.dataset.date)).toEqual(['20 Dec', '21 Dec', '22 Dec', '23 Dec']);
    expect(cells.map(cellStatus)).toEqual(['AVAILABLE-0023', 'WL 14', 'REGRET', 'RAC 5']);
    expect(dateCellFor(row('12954'), { day: 22, month: 12 })?.dataset.date).toBe('22 Dec');
    expect(dateCellFor(row('12954'), { day: 24, month: 12 })).toBeNull();
  });

  it('plans: unknown date, no cell, no seats, already selected, user choice, click', () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    const r = row('12954');
    expect(planDateStep(r, null)).toEqual({ kind: 'unknown-date' });
    expect(planDateStep(r, { day: 24, month: 12 })).toEqual({ kind: 'no-cell' });
    expect(planDateStep(r, { day: 22, month: 12 })).toMatchObject({ kind: 'no-seats', status: 'REGRET' });
    expect(planDateStep(r, { day: 20, month: 12 })).toMatchObject({
      kind: 'click',
      status: 'AVAILABLE-0023',
    });
    expect(planDateStep(r, { day: 20, month: 12 }, { isDatePicked: () => true })).toEqual({
      kind: 'user-choice',
    });
    cell('12954', '21 Dec').classList.add('selected'); // another date is selected
    expect(planDateStep(r, { day: 20, month: 12 })).toEqual({ kind: 'user-choice' });
    cell('12954', '21 Dec').classList.remove('selected');
    cell('12954', '20 Dec').classList.add('selected');
    expect(planDateStep(r, { day: 20, month: 12 })).toMatchObject({ kind: 'already-selected' });
  });

  it('selectJourneyDate clicks once and waits for Book Now to be enabled (≤ 3 s)', async () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    shim = installFakePrimeng(document);
    const step = await selectJourneyDate(row('12954'), '12954', { day: 20, month: 12 });
    expect(step).toMatchObject({ kind: 'clicked', status: 'AVAILABLE-0023' });
    expect(step.kind === 'clicked' && step.bookNow).toBe(bookNow('12954'));
    expect(shim.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    // a wrong train number never clicks
    expect(await selectJourneyDate(row('12952'), '12954', { day: 20, month: 12 })).toMatchObject({
      kind: 'refused',
    });
    expect(shim.dateCellClicks).toBe(1);
  });
});

describe('train list: select the journey date after the class', () => {
  it('picks the journey-date cell once — never other dates or rows — and focuses Book Now', async () => {
    // availability already shown in EVERY row: only the preferred row's 20 Dec cell may be clicked
    start({ page: { availability: '3A', selected: '3A' } });
    await tick(400);
    expect(shim!.classTileClicks).toEqual([]);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(cell('12954', '20 Dec').classList.contains('selected')).toBe(true);
    for (const d of ['21 Dec', '22 Dec', '23 Dec'])
      expect(cell('12954', d).classList).not.toContain('selected');
    const book = bookNow('12954')!;
    expect(book.disabled).toBe(false);
    expect(document.activeElement).toBe(book);
    expect(book.classList.contains(NEXT_CLASS)).toBe(true);
    expect(bookNow('12952')!.disabled).toBe(true);
    expect(toastText()).toContain('Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023). Press Book Now.');
    // DOM churn does not add clicks
    document.querySelector('.train-list')!.appendChild(document.createElement('div'));
    await tick(400);
    expect(shim!.dateCellClicks).toBe(1);
  });

  it('class tile → availability renders → journey-date cell (one click each)', async () => {
    start();
    await tick(500);
    expect(shim!.classTileClicks).toEqual(['12954:3A']);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(document.activeElement).toBe(bookNow('12954'));
  });

  it('REGRET on the journey date: no date click, tells the user', async () => {
    start({ page: { journeyDate: 'Tue, 22 Dec' } });
    await tick(500);
    expect(shim!.classTileClicks).toEqual(['12954:3A']);
    expect(shim!.dateCellClicks).toBe(0);
    expect(toastText()).toContain('No seats on 22 Dec in 3A — choose another class or train.');
    expect(bookNow('12954')!.disabled).toBe(true);
    expect(document.activeElement).not.toBe(bookNow('12954'));
  });

  it('unknown journey date: no date click, asks the user to pick the date', async () => {
    start({ page: { journeyDate: null } });
    await tick(500);
    expect(shim!.classTileClicks).toEqual(['12954:3A']);
    expect(shim!.dateCellClicks).toBe(0);
    expect(toastText()).toContain('Pick your date, then press Book Now.');
    expect(bookNow('12954')!.classList.contains(NEXT_CLASS)).toBe(true);
  });

  it('journey date not in the header: falls back to the saved departure date', async () => {
    start({ page: { journeyDate: null }, departureDate: '21/12/2026' });
    await tick(500);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:21 Dec': 1 });
    expect(toastText()).toContain('Selected 3A on 21 Dec for train 12954 (WL 14). Press Book Now.');
    expect(document.activeElement).toBe(bookNow('12954'));
  });

  it('journey date not listed in the row: no click', async () => {
    start({ page: { journeyDate: 'Thu, 24 Dec' } });
    await tick(500);
    expect(shim!.dateCellClicks).toBe(0);
    expect(toastText()).toContain('Pick your date, then press Book Now.');
  });

  it('journey-date cell already selected: no click, Book Now focused', async () => {
    start({ page: { availability: '3A', selected: '3A', avl: { selectedDate: 'Sun, 20 Dec' } } });
    await tick(400);
    expect(shim!.classTileClicks).toEqual([]);
    expect(shim!.dateCellClicks).toBe(0);
    expect(document.activeElement).toBe(bookNow('12954'));
    expect(toastText()).toContain('Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023). Press Book Now.');
  });

  it('the user already picked a date in that row (trusted click): no click', async () => {
    let user = false;
    start({ page: { availability: '3A', selected: '3A' }, tracker: { isTrusted: () => user } });
    const list = document.querySelector('.train-list')!;
    const rows = list.innerHTML;
    list.innerHTML = '';
    await tick(300);
    list.innerHTML = rows;
    user = true;
    cell('12954', '21 Dec').dispatchEvent(new Event('click', { bubbles: true }));
    user = false;
    await tick(500);
    expect(document.querySelector('.irctc-copilot-preferred')).not.toBeNull();
    expect(shim!.dateCellClicksBy).toEqual({ '12954:21 Dec': 1 }); // the user's own click only
    expect(cell('12954', '20 Dec').classList.contains('selected')).toBe(false);
  });

  it('another date already selected in the row (user choice): no click', async () => {
    start({ page: { availability: '3A', selected: '3A', avl: { selectedDate: 'Wed, 23 Dec' } } });
    await tick(400);
    expect(shim!.dateCellClicks).toBe(0);
    expect(document.activeElement).toBe(bookNow('12954'));
  });

  it('Book Now never becomes enabled: clicked once, Book Now not focused, no retry', async () => {
    start({ page: { availability: '3A', selected: '3A' }, shim: { bookNowEnableDelayMs: 60_000 } });
    await tick(3600);
    expect(shim!.dateCellClicks).toBe(1);
    expect(document.activeElement).not.toBe(bookNow('12954'));
    expect(toastText()).toContain('Press Book Now once it is enabled.');
    await tick(300);
    expect(shim!.dateCellClicks).toBe(1);
  }, 10_000);

  it('JUMP after the automatic date click: no second click while the date stays selected', async () => {
    start({ page: { availability: '3A', selected: '3A' } });
    await tick(400);
    expect(shim!.dateCellClicks).toBe(1);
    (document.querySelector('app-train-list > button') as HTMLElement).focus();
    await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' });
    await tick(300);
    expect(shim!.dateCellClicks).toBe(1);
    expect(document.activeElement).toBe(bookNow('12954'));
  });
});
