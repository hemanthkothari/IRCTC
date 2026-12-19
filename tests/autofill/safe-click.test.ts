import { describe, it, expect, afterEach } from 'vitest';
import {
  ALLOWED_PURPOSES,
  canSafeClick,
  isCommitControl,
  safeClick,
  type ClickPurpose,
} from '../../src/autofill/safe-click';
import { classLabelMatches } from '../../src/autofill/selectors/train-list';
import { ALL_FIXTURES, mount, popupFixture, searchPage, trainListPage } from '../fixtures/nget/pages';

const PURPOSES = [...ALLOWED_PURPOSES] as ClickPurpose[];

afterEach(() => {
  document.body.innerHTML = '';
});

describe('safeClick commit denylist', () => {
  it.each(Object.entries(ALL_FIXTURES))(
    'refuses every commit control in fixture %s for every purpose',
    (_name, html) => {
      mount(html);
      const commits = Array.from(
        document.querySelectorAll<HTMLElement>('button, a, input[type="submit"], input[type="button"]'),
      ).filter(isCommitControl);
      expect(commits.length).toBeGreaterThan(0);
      let clicks = 0;
      const count = () => clicks++;
      document.addEventListener('click', count, true);
      for (const el of commits) {
        for (const p of PURPOSES) {
          expect(safeClick(el, p), `${p} on "${el.textContent?.trim()}"`).toBe(false);
        }
      }
      document.removeEventListener('click', count, true);
      expect(clicks).toBe(0);
    },
  );

  it('flags the IRCTC commit labels', () => {
    for (const label of [
      'SIGN IN',
      'Login',
      'Search',
      'Find Trains',
      'Book Now',
      'Continue',
      'Pay & Book',
      'Make Payment',
      'Submit',
      'Proceed',
      'Confirm',
      'Yes',
      ' OK ',
      'Next',
    ]) {
      const b = document.createElement('a');
      b.textContent = label;
      document.body.appendChild(b);
      expect(isCommitControl(b), label).toBe(true);
    }
    const s = document.createElement('button');
    s.textContent = 'Lower';
    expect(isCommitControl(s)).toBe(true); // <button> without type=button submits
  });

  it('refuses unknown purposes and elements outside their expected container', () => {
    document.body.innerHTML = `<div class="x"><li id="stray">NEW DELHI - NDLS</li></div>
      <div class="p-autocomplete-panel"><ul><li id="ok">PAYYANUR - PAY</li></ul></div>
      <p-checkbox><div class="p-checkbox-box" id="box"></div></p-checkbox>
      <app-passenger-input><a id="nav" href="/nget/booking/train-list"><span>+ Add Passenger</span></a>
      <a id="add" href="javascript:void(0)"><span>+ Add Passenger</span></a></app-passenger-input>`;
    const stray = document.getElementById('stray')!;
    expect(canSafeClick(stray, 'autocomplete-option')).toBe(false);
    expect(canSafeClick(stray, 'dropdown-option')).toBe(false);
    expect(canSafeClick(document.getElementById('ok'), 'not-a-purpose')).toBe(false);
    // option text that contains "PAY" is data, allowed inside the panel
    expect(canSafeClick(document.getElementById('ok'), 'autocomplete-option')).toBe(true);
    expect(canSafeClick(document.getElementById('box'), 'checkbox')).toBe(true);
    expect(canSafeClick(document.getElementById('box'), 'radio')).toBe(false);
    // a link that would navigate is refused even with the add-passenger text
    expect(canSafeClick(document.getElementById('nav'), 'add-passenger')).toBe(false);
    expect(canSafeClick(document.getElementById('add'), 'add-passenger')).toBe(true);
    expect(canSafeClick(document.getElementById('add'), 'dropdown-open')).toBe(false);
  });

  it('refuses disabled and detached elements', () => {
    document.body.innerHTML = `<div class="p-dropdown-panel"><li id="d" class="p-disabled">X</li></div>`;
    expect(canSafeClick(document.getElementById('d'), 'dropdown-option')).toBe(false);
    const detached = document.createElement('li');
    expect(canSafeClick(detached, 'dropdown-option')).toBe(false);
  });
});

describe("safeClick 'class-tile' (preferred class on the preferred train)", () => {
  const CTX = { train: '12954', cls: '3A' };
  const row = (num: string) =>
    Array.from(document.querySelectorAll('app-train-avl-enq')).find((r) => r.textContent!.includes(num))!;
  const tile = (num: string, cls: string) => row(num).querySelector(`.pre-avl[data-class="${cls}"]`)!;

  it('allows only the exact class tile in the row of the preferred train', () => {
    mount(trainListPage(), '/nget/booking/train-list');
    expect(canSafeClick(tile('12954', '3A'), 'class-tile', CTX)).toBe(true);
    expect(canSafeClick(tile('12954', '3A'), 'class-tile', { train: '12954', cls: ' 3a ' })).toBe(true);
    // other rows, other classes, 3E vs 3A
    expect(canSafeClick(tile('12952', '3A'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(tile('12904', '3A'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(tile('12954', 'SL'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(tile('12904', '3E'), 'class-tile', { train: '12904', cls: '3A' })).toBe(false);
    expect(canSafeClick(tile('12904', '3A'), 'class-tile', { train: '12904', cls: '3A' })).toBe(true);
    // missing / malformed context, partial train numbers
    expect(canSafeClick(tile('12954', '3A'), 'class-tile')).toBe(false);
    expect(canSafeClick(tile('12954', '3A'), 'class-tile', { train: '1295', cls: '3A' })).toBe(false);
    expect(canSafeClick(tile('12954', '3A'), 'class-tile', { train: '12954', cls: '' })).toBe(false);
    // the inner label, the whole cell row and the row itself are not the tile
    expect(canSafeClick(tile('12954', '3A').querySelector('strong'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(row('12954').querySelector('tr'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(row('12954'), 'class-tile', CTX)).toBe(false);
    // the class-tile purpose is not a back door for other purposes
    expect(canSafeClick(tile('12954', '3A'), 'radio', CTX)).toBe(false);
    expect(canSafeClick(tile('12954', '3A'), 'dropdown-option', CTX)).toBe(false);
  });

  it('refuses Book Now, Refresh, date / availability cells and every row control', () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    const r = row('12954');
    const controls = Array.from(r.querySelectorAll('button, a'));
    expect(controls.map((c) => c.textContent)).toEqual(['Book Now', 'Refresh']);
    for (const c of controls) {
      expect(isCommitControl(c), c.textContent!).toBe(true);
      expect(canSafeClick(c, 'class-tile', CTX), c.textContent!).toBe(false);
    }
    const dates = Array.from(r.querySelectorAll('.avl-block .pre-avl, .avl-block td'));
    expect(dates.length).toBeGreaterThan(0);
    for (const d of dates) {
      expect(canSafeClick(d, 'class-tile', CTX), d.textContent!).toBe(false);
      expect(canSafeClick(d, 'class-tile', { ...CTX, cls: 'SL' })).toBe(false);
    }
    // a cell that wraps a button, or a tile that is itself a button, is refused
    document.body.insertAdjacentHTML(
      'beforeend',
      `<app-train-avl-enq><div class="train-heading"><strong>X (12954)</strong></div>
       <table><tr><td id="wrap"><div>AC 3 Tier (3A)</div><button type="button">Book Now</button></td>
       <td><button type="button" class="pre-avl" id="btn">AC 3 Tier (3A)</button></td>
       <td><div class="pre-avl" id="multi">AC 3 Tier (3A) Sleeper (SL)</div></td></tr></table></app-train-avl-enq>`,
    );
    expect(canSafeClick(document.getElementById('wrap'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(document.getElementById('btn'), 'class-tile', CTX)).toBe(false);
    expect(canSafeClick(document.getElementById('multi'), 'class-tile', CTX)).toBe(false);
    let clicks = 0;
    document.addEventListener('click', () => clicks++, true);
    for (const el of Array.from(document.querySelectorAll('app-train-avl-enq *'))) {
      const ok = el === tile('12954', '3A') || el === tile('12954', '3A').closest('td');
      if (!ok) expect(safeClick(el, 'class-tile', CTX), el.outerHTML.slice(0, 60)).toBe(false);
    }
    expect(clicks).toBe(0);
  });

  it('matches class labels by exact code', () => {
    expect(classLabelMatches('AC 3 Tier (3A)', '3A')).toBe(true);
    expect(classLabelMatches('(3A)', '3A')).toBe(true);
    expect(classLabelMatches('3A', '3a')).toBe(true);
    expect(classLabelMatches('AC 3 Economy (3E)', '3A')).toBe(false);
    expect(classLabelMatches('AC 3 Tier (3A) Sleeper (SL)', '3A')).toBe(false);
    expect(classLabelMatches('AC 3 Tier', '3A')).toBe(false);
    expect(classLabelMatches('Sleeper (SL)', 'S')).toBe(false);
  });
});

describe("safeClick 'date-cell' (journey-date availability cell on the preferred train)", () => {
  const CTX = { train: '12954', date: { day: 20, month: 12 } };
  const row = (num: string) =>
    Array.from(document.querySelectorAll('app-train-avl-enq')).find((r) => r.textContent!.includes(num))!;
  const cell = (num: string, date: string) => row(num).querySelector(`.avl-date[data-date="${date}"]`)!;

  it('allows only the journey-date cell in the row of the preferred train', () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    expect(canSafeClick(cell('12954', '20 Dec'), 'date-cell', CTX)).toBe(true);
    expect(canSafeClick(cell('12954', '20 Dec').closest('td'), 'date-cell', CTX)).toBe(true); // same cell
    // other dates in the row, the same date in other rows
    expect(canSafeClick(cell('12954', '21 Dec'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(cell('12954', '23 Dec'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(cell('12952', '20 Dec'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(cell('12904', '20 Dec'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(cell('12952', '20 Dec'), 'date-cell', { ...CTX, train: '12952' })).toBe(true);
    // missing / malformed context
    expect(canSafeClick(cell('12954', '20 Dec'), 'date-cell')).toBe(false);
    expect(canSafeClick(cell('12954', '20 Dec'), 'date-cell', { train: '12954' })).toBe(false);
    expect(canSafeClick(cell('12954', '20 Dec'), 'date-cell', { ...CTX, train: '1295' })).toBe(false);
    expect(
      canSafeClick(cell('12954', '20 Dec'), 'date-cell', { train: '12954', date: { day: 20, month: 11 } }),
    ).toBe(false);
    // REGRET / NOT AVAILABLE / TRAIN DEPARTED are never clicked, even for the journey date
    expect(
      canSafeClick(cell('12954', '22 Dec'), 'date-cell', { train: '12954', date: { day: 22, month: 12 } }),
    ).toBe(false);
    // the whole availability row, the block, class tiles and the row itself are not a date cell
    expect(canSafeClick(row('12954').querySelector('.avl-block tr'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(row('12954').querySelector('.avl-block'), 'date-cell', CTX)).toBe(false);
    expect(canSafeClick(row('12954').querySelector('.pre-avl[data-class="3A"]'), 'date-cell', CTX)).toBe(
      false,
    );
    expect(canSafeClick(row('12954'), 'date-cell', CTX)).toBe(false);
    // the date-cell purpose is not a back door for class tiles or other purposes
    expect(canSafeClick(cell('12954', '20 Dec'), 'class-tile', { train: '12954', cls: '3A' })).toBe(false);
    expect(canSafeClick(cell('12954', '20 Dec'), 'radio', CTX)).toBe(false);
  });

  it('refuses Book Now, Refresh, sold-out dates and cells that hold controls', () => {
    mount(
      trainListPage({
        availability: '3A',
        avl: {
          dates: [
            ['Sun, 20 Dec', 'NOT AVAILABLE'],
            ['Mon, 21 Dec', 'TRAIN DEPARTED'],
            ['Tue, 22 Dec', 'REGRET/WL'],
          ],
        },
      }),
      '/nget/booking/train-list',
    );
    for (const [d, day] of [
      ['20 Dec', 20],
      ['21 Dec', 21],
      ['22 Dec', 22],
    ] as const)
      expect(canSafeClick(cell('12954', d), 'date-cell', { train: '12954', date: { day, month: 12 } })).toBe(
        false,
      );
    for (const c of Array.from(row('12954').querySelectorAll('button, a')))
      expect(canSafeClick(c, 'date-cell', CTX), c.textContent!).toBe(false);
    document.body.insertAdjacentHTML(
      'beforeend',
      `<app-train-avl-enq><div class="train-heading"><strong>X (12954)</strong></div>
       <table><tr><td id="withBtn"><div>Sun, 20 Dec AVAILABLE-0001</div><button type="button">Book Now</button></td>
       <td id="withLink"><a href="javascript:void(0)">Sun, 20 Dec AVAILABLE-0001</a></td>
       <td><div class="pre-avl" id="inLink"><a href="#">Sun, 20 Dec</a></div></td>
       <td><button type="button" class="pre-avl" id="isBtn">Sun, 20 Dec AVAILABLE-0001</button></td>
       <td id="cont"><div>Sun, 20 Dec Continue</div></td></tr></table></app-train-avl-enq>`,
    );
    for (const id of ['withBtn', 'withLink', 'inLink', 'isBtn', 'cont'])
      expect(canSafeClick(document.getElementById(id), 'date-cell', CTX), id).toBe(false);
    let clicks = 0;
    document.addEventListener('click', () => clicks++, true);
    for (const el of Array.from(document.querySelectorAll('app-train-avl-enq *')))
      expect(safeClick(el, 'date-cell', CTX), el.outerHTML.slice(0, 60)).toBe(false);
    expect(clicks).toBe(0);
  });
});

describe("safeClick 'dismiss-popup'", () => {
  const btn = (scope: string, text: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(`${scope} button, ${scope} [role="button"]`)).find(
      (b) => (b.textContent ?? '').trim() === text,
    )!;

  it("allows only the close controls of an informational pop-up; 'OK' stays refused for every other purpose", () => {
    mount(`${searchPage()}${popupFixture('info')}${popupFixture('ad')}`);
    const ok = btn('[data-fx-dialog="info"]', 'OK');
    expect(canSafeClick(ok, 'dismiss-popup')).toBe(true);
    expect(canSafeClick(document.querySelector('.p-dialog-header-close'), 'dismiss-popup')).toBe(true);
    expect(canSafeClick(btn('[data-fx-dialog="ad"]', '×'), 'dismiss-popup')).toBe(true);
    for (const p of PURPOSES.filter((x) => x !== 'dismiss-popup')) expect(canSafeClick(ok, p), p).toBe(false);
    // not inside a pop-up, or not a close control: refused
    expect(canSafeClick(document.querySelector('.search_btn'), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(document.querySelector('#ad-banner-overlay a'), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(document.querySelector('[data-fx-dialog="info"] p'), 'dismiss-popup')).toBe(false);
  });

  it('refuses decision dialogs, links that navigate and submit buttons inside a form', () => {
    mount(
      `${searchPage()}${popupFixture('yesno')}${popupFixture('proceed')}
       <div role="dialog" id="nav"><p>Read the notice.</p><a href="/nget/notice" class="close">Close</a></div>
       <div role="dialog" id="frm"><form><p>Service notice.</p><button>OK</button></form></div>`,
    );
    for (const el of Array.from(document.querySelectorAll('[data-fx-dialog] button')))
      expect(canSafeClick(el, 'dismiss-popup'), el.textContent ?? '').toBe(false);
    expect(canSafeClick(document.querySelector('#nav a'), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(document.querySelector('#frm button'), 'dismiss-popup')).toBe(false);
  });

  it('refuses a close label that names a decision and non-close texts', () => {
    mount(
      `${searchPage()}<div role="dialog" id="a"><p>Notice</p><button type="button" aria-label="Close and confirm">×</button></div>
       <div role="dialog" id="b"><p>Notice</p><button type="button">Okay then</button></div>`,
    );
    expect(canSafeClick(document.querySelector('#a button'), 'dismiss-popup')).toBe(false);
    expect(canSafeClick(document.querySelector('#b button'), 'dismiss-popup')).toBe(false);
  });
});
