// Train list: the one allowed train-list click — the saved class tile on the first preferred train.
// Asserts: exactly one tile click per route visit (+ at most one from JUMP), never Book Now / Refresh,
// focus ends on Book Now once availability renders, and the user's own choice wins. The journey-date
// cell step that follows is covered in date-select.test.ts.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { startContentApp, type ContentApp } from '../../src/content/bootstrap';
import { selectPreferredClass } from '../../src/content/class-select';
import { classTileOf } from '../../src/content/train-highlighter';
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
let shim: Shim | null;
let chromeStub: ChromeStub;
let app: ContentApp | null = null;
let clicks: string[];
let roots: ShadowRoot[];
const origAttach = Element.prototype.attachShadow;
const onClick = (e: Event) => {
  const el = e.target as HTMLElement;
  clicks.push(el.closest('button')?.textContent ?? el.textContent?.trim() ?? '');
};

function start(
  o: {
    trains?: string[];
    cls?: string;
    page?: TrainListOpts;
    shim?: ShimOptions | false;
    tracker?: TrackerOptions;
    settings?: unknown;
  } = {},
) {
  mount(trainListPage(o.page), '/nget/booking/train-list');
  if (o.shim !== false) shim = installFakePrimeng(document, o.shim ?? {});
  const fill = (): Reply<FillData> => ({
    ok: true,
    data: { page: 'trainList', preferredTrains: o.trains ?? ['12954'], preferredClass: o.cls ?? '3A' },
  });
  chromeStub = createChromeStub({ settings: o.settings ?? SETTINGS, fillData: fill as never });
  app = startContentApp({ win: window, doc: document, chrome: chromeStub, tracker: o.tracker });
}

const row = (num: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('app-train-avl-enq')).find((r) =>
    r.textContent!.includes(`(${num})`),
  )!;
const tile = (num: string, cls: string) =>
  row(num).querySelector<HTMLElement>(`.pre-avl[data-class="${cls}"]`)!;
const bookNow = (num: string) =>
  Array.from(row(num).querySelectorAll('button')).find((b) => b.textContent === 'Book Now') ?? null;
const dateCell = (num: string, date: string) =>
  row(num).querySelector<HTMLElement>(`.avl-date[data-date="${date}"]`)!;
const toastText = () => roots.map((r) => r.querySelector('.toast .msg')?.textContent ?? '').join('|');
/** Angular re-render of a row: fresh, unselected tiles, no availability. */
function rerender(num: string) {
  const r = row(num);
  r.querySelector('.avl-block')?.remove();
  r.querySelectorAll('.pre-avl').forEach((p) => p.classList.remove('selected'));
  r.querySelector('.class-tiles')!.replaceWith(r.querySelector('.class-tiles')!.cloneNode(true));
}

beforeEach(() => {
  shim = null;
  clicks = [];
  roots = [];
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const r = origAttach.call(this, init);
    roots.push(r);
    return r;
  };
  document.addEventListener('click', onClick, true);
});
afterEach(() => {
  app?.teardown();
  app = null;
  shim?.dispose();
  Element.prototype.attachShadow = origAttach;
  document.removeEventListener('click', onClick, true);
  document.body.innerHTML = '';
});

describe('train list: select the saved class on the preferred train', () => {
  it('clicks the 3A tile, then the journey-date cell, once each; focuses (never clicks) Book Now', async () => {
    start();
    await tick(400);
    expect(shim!.classTileClicks).toEqual(['12954:3A']);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(clicks).toHaveLength(2);
    expect(clicks[0]).toBe('AC 3 Tier (3A)');
    expect(clicks[1]).toContain('20 Dec');
    const book = bookNow('12954')!;
    expect(book).not.toBeNull();
    expect(book.disabled).toBe(false);
    expect(document.activeElement).toBe(book);
    expect(book.classList.contains(NEXT_CLASS)).toBe(true);
    expect(dateCell('12954', '20 Dec').classList.contains(NEXT_CLASS)).toBe(true);
    expect(toastText()).toContain('Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023). Press Book Now.');
    expect(shim!.bookNowClicks).toBe(0);
    expect(shim!.commitClicks).toEqual([]);
    // other rows untouched: no availability rendered there
    expect(bookNow('12952')).toBeNull();
    expect(bookNow('12904')).toBeNull();
  });

  it('only the FIRST preferred row, only the exact class (3A, never 3E)', async () => {
    start({ trains: ['12904', '12952'] });
    await tick(400);
    // 12952 is listed first on the page; 12904 shows 3E before 3A
    expect(shim!.classTileClicks).toEqual(['12952:3A']);
    app!.teardown();
    shim!.dispose();
    app = null;
    clicks = [];
    start({ trains: ['12904'] });
    await tick(400);
    expect(shim!.classTileClicks).toEqual(['12904:3A']);
    expect(tile('12904', '3E').classList.contains('selected')).toBe(false);
  });

  it('tile already selected (availability shown): no tile click; one journey-date click; Book Now focused', async () => {
    start({ page: { selected: '3A', availability: '3A' } });
    await tick(400);
    expect(shim!.classTileClicks).toEqual([]);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:20 Dec': 1 });
    expect(clicks).toHaveLength(1);
    expect(document.activeElement).toBe(bookNow('12954'));
    expect(toastText()).toContain('Selected 3A on 20 Dec for train 12954 (AVAILABLE-0023).');
    expect(shim!.bookNowClicks).toBe(0);
  });

  it('class not offered on the train: no click, tells the user to pick a class', async () => {
    start({ cls: '2A' });
    await tick(400);
    expect(shim!.classTileClicks).toEqual([]);
    expect(clicks).toEqual([]);
    expect(toastText()).toContain("2A isn't offered on train 12954 — pick a class yourself.");
  });

  it('the user already picked a different class tile in that row: hands off', async () => {
    start({ page: { selected: 'SL' } });
    await tick(400);
    expect(shim!.classTileClicks).toEqual([]);
    expect(clicks).toEqual([]);
  });

  it('a trusted user click on a class tile in that row (user-edit tracker) wins: no click', async () => {
    let user = false;
    start({ shim: false, tracker: { isTrusted: () => user } });
    // the list opens empty; rows render later and the user clicks SL before the co-pilot's step runs
    const list = document.querySelector('.train-list')!;
    const rows = list.innerHTML;
    list.innerHTML = '';
    await tick(300);
    list.innerHTML = rows;
    user = true;
    tile('12954', 'SL').dispatchEvent(new Event('click', { bubbles: true }));
    user = false;
    clicks = [];
    await tick(600);
    expect(document.querySelector('.irctc-copilot-preferred')).not.toBeNull();
    expect(clicks).toEqual([]);
  });

  it('no second click on DOM mutations / re-render of the same route; JUMP adds at most one more', async () => {
    start();
    await tick(400);
    expect(shim!.classTileClicks).toHaveLength(1);
    // IRCTC re-renders the row (tiles unselected, availability gone) and other DOM churn
    rerender('12954');
    document.querySelector('.train-list')!.appendChild(document.createElement('div'));
    await tick(600);
    expect(shim!.classTileClicks).toHaveLength(1);
    // explicit JUMP: one more click allowed…
    expect(await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' })).toEqual({
      ok: true,
      data: { jumped: true },
    });
    await tick(300);
    expect(shim!.classTileClicks).toEqual(['12954:3A', '12954:3A']);
    expect(shim!.dateCellClicksBy).toEqual({ '12954:20 Dec': 2 });
    expect(document.activeElement).toBe(bookNow('12954'));
    // …but not a third, even after another re-render
    rerender('12954');
    await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' });
    await tick(300);
    expect(shim!.classTileClicks).toHaveLength(2);
    expect(shim!.dateCellClicks).toBe(2);
    expect(document.activeElement?.textContent).toContain('(3A)');
    expect(shim!.bookNowClicks).toBe(0);
  });

  it('JUMP after the user focused elsewhere on load: one click from the JUMP budget', async () => {
    mount(trainListPage(), '/nget/booking/train-list');
    shim = installFakePrimeng(document);
    document.querySelector<HTMLElement>('app-train-list > button')!.focus(); // Modify Search
    const fill = (): Reply<FillData> => ({
      ok: true,
      data: { page: 'trainList', preferredTrains: ['12954'], preferredClass: '3A' },
    });
    chromeStub = createChromeStub({ settings: SETTINGS, fillData: fill as never });
    app = startContentApp({ win: window, doc: document, chrome: chromeStub });
    await tick(400);
    expect(shim.classTileClicks).toEqual([]);
    await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' });
    await tick(300);
    expect(shim.classTileClicks).toEqual(['12954:3A']);
    expect(document.activeElement).toBe(bookNow('12954'));
  });

  it('highlighting off: no click at all', async () => {
    start({ settings: { ...SETTINGS, highlightPreferredTrains: false } });
    await tick(400);
    await chromeStub.dispatch({ type: 'JUMP_TO_PREFERRED_TRAIN' });
    await tick(300);
    expect(shim!.classTileClicks).toEqual([]);
    expect(clicks).toEqual([]);
  });

  it('availability never renders: focus stays on the class tile, hint shown, no retry', async () => {
    start({ shim: { availabilityDelayMs: 60_000 } });
    await tick(5600);
    expect(shim!.classTileClicks).toHaveLength(1);
    expect(document.activeElement).toBe(tile('12954', '3A'));
    expect(toastText()).toContain('Selected 3A on train 12954. Check availability, then press Book Now.');
    await tick(300);
    expect(shim!.classTileClicks).toHaveLength(1);
  }, 10_000);
});

describe('selectPreferredClass (unit)', () => {
  it('resolves clicked + Book Now after availability renders; clicked + null on timeout', async () => {
    mount(trainListPage(), '/nget/booking/train-list');
    shim = installFakePrimeng(document);
    const r = row('12954');
    const step = await selectPreferredClass(r, '12954', '3A');
    expect(step).toMatchObject({ kind: 'clicked' });
    expect(step.kind === 'clicked' && step.bookNow?.textContent).toBe('Book Now');
    shim.dispose();
    shim = installFakePrimeng(document, { availabilityDelayMs: 60_000 });
    const r2 = row('12952');
    const slow = await selectPreferredClass(r2, '12952', '3A', { timeoutMs: 100 });
    expect(slow).toMatchObject({ kind: 'clicked', bookNow: null });
    expect(await selectPreferredClass(r2, '12952', '2A')).toEqual({ kind: 'absent' });
    expect(classTileOf(row('12904'), '3A')!.dataset.class).toBe('3A');
    expect(classTileOf(row('12904'), '3E')!.dataset.class).toBe('3E');
    expect(shim.bookNowClicks + shim.dateCellClicks).toBe(0); // the unit helper never clicks a date
  });
});
