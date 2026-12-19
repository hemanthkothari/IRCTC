// Tiny deterministic PrimeNG behaviour shim for jsdom fixtures. Each component renders its OWN panel
// (appended to <body>, like appendTo="body") from its own dataset, so cross-talk between components
// shows up as wrong values. Uses plain event listeners; the shim's own DOM work is test-side only.

import { COMMIT_DENYLIST } from '../../src/autofill/safe-click';
import { availabilityBlock } from './nget/pages';

export interface ShimOptions {
  /** ms before panels / rows appear (deterministic). */
  delayMs?: number;
  /** Leave autocomplete/dropdown panels visible after a selection (stale-panel scenario). */
  stalePanels?: boolean;
  /** ms before a train row's availability block appears after a class-tile click (deterministic). */
  availabilityDelayMs?: number;
  /** ms before Book Now becomes enabled after a date cell was selected (deterministic). */
  bookNowEnableDelayMs?: number;
  /** Date cells rendered after a class-tile click. */
  availabilityDates?: Array<[string, string]>;
}

export interface Shim {
  /** Clicks that landed on commit-like controls (must stay empty). */
  commitClicks: string[];
  panelsCreated: number;
  /** Dropdown panels closed by a second click on their own trigger. */
  dropdownToggleCloses: number;
  /** Train-list class-tile clicks as "<train>:<class>". */
  classTileClicks: string[];
  /** Clicks on availability / date cells (all of them). */
  dateCellClicks: number;
  /** Date-cell clicks per cell, keyed "<train>:<date>" (e.g. "12954:20 Dec"). */
  dateCellClicksBy: Record<string, number>;
  /** Clicks on Book Now (must stay 0). */
  bookNowClicks: number;
  /** Clicks that added a passenger / infant row. */
  addRowClicks: number;
  /** Clicks on live-like payment tiles ([data-tile]), by tile text. */
  tileClicks: string[];
  /** Clicks inside pop-up fixtures ([data-fx-dialog]), keyed by the fixture id. */
  dialogClicks: Record<string, number>;
  /** Clicks per pop-up button, keyed "<fixture id>:<button text>" (e.g. "station:Yes"). */
  dialogButtonClicks: Record<string, number>;
  /** Form submits inside pop-up fixtures (prevented, like Angular's ngSubmit), by fixture id. */
  dialogSubmits: Record<string, number>;
  dispose(): void;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
let seq = 0;

export function installFakePrimeng(doc: Document = document, opts: ShimOptions = {}): Shim {
  const delay = opts.delayMs ?? 15;
  const avlDelay = opts.availabilityDelayMs ?? 40;
  const shim: Shim = {
    commitClicks: [],
    panelsCreated: 0,
    dropdownToggleCloses: 0,
    classTileClicks: [],
    dateCellClicks: 0,
    dateCellClicksBy: {},
    bookNowClicks: 0,
    addRowClicks: 0,
    tileClicks: [],
    dialogClicks: {},
    dialogButtonClicks: {},
    dialogSubmits: {},
    dispose,
  };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms = delay) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };

  // ---------- p-autocomplete ----------
  // Per-host variants (attributes on <p-autocomplete>), modelled on the live IRCTC search page:
  //   data-ac-no-aria      the input never gets aria-controls;
  //   data-ac-precreate    every such host's panel already sits (hidden) in <body> before anyone types;
  //   data-ac-linger       after a pick the panel stays visible until the input is blurred;
  //   data-ac-ignore-first the first input event is ignored (no panel) — the adapter must retry.
  const panelId = (host: HTMLElement) => `${host.id || host.getAttribute('formcontrolname') || 'ac'}-list`;
  const ensurePanel = (host: HTMLElement): HTMLElement => {
    let panel = doc.getElementById(panelId(host));
    if (!panel) {
      panel = doc.createElement('div');
      panel.id = panelId(host);
      panel.className = 'p-autocomplete-panel p-component';
      doc.body.appendChild(panel);
      shim.panelsCreated++;
    }
    return panel;
  };
  const precreate = () => {
    for (const h of Array.from(doc.querySelectorAll<HTMLElement>('p-autocomplete[data-ac-precreate]'))) {
      if (doc.getElementById(panelId(h))) continue;
      ensurePanel(h).style.display = 'none';
    }
  };
  const ignored = new WeakSet<HTMLElement>();
  const onInput = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const host = input.closest<HTMLElement>('p-autocomplete[data-stations]');
    if (!host) return;
    precreate();
    if (host.hasAttribute('data-ac-ignore-first') && !ignored.has(host)) {
      ignored.add(host);
      return;
    }
    const stations: string[] = JSON.parse(host.getAttribute('data-stations') ?? '[]');
    const q = input.value.trim();
    const keep = host.hasAttribute('data-ac-precreate');
    later(() => {
      if (!q) {
        const p = doc.getElementById(panelId(host));
        if (p && keep) p.style.display = 'none';
        else p?.remove();
        return;
      }
      const panel = ensurePanel(host);
      panel.style.display = '';
      if (!host.hasAttribute('data-ac-no-aria')) input.setAttribute('aria-controls', panel.id);
      const ul = doc.createElement('ul');
      ul.className = 'p-autocomplete-items';
      ul.setAttribute('role', 'listbox');
      // IRCTC returns many partial matches; we return the whole dataset (order matters for tests).
      for (const s of stations) {
        const li = doc.createElement('li');
        li.className = 'p-autocomplete-item';
        li.setAttribute('role', 'option');
        li.textContent = s;
        li.addEventListener('click', () => {
          input.value = s;
          if (!opts.stalePanels && !host.hasAttribute('data-ac-linger')) panel.style.display = 'none';
        });
        ul.appendChild(li);
      }
      panel.replaceChildren(ul);
    });
  };
  /** PrimeNG hides an autocomplete's panel when its input loses focus. */
  const onBlur = (e: Event) => {
    const input = e.target as Element | null;
    const host = input?.closest?.<HTMLElement>('p-autocomplete[data-ac-linger]');
    if (!host) return;
    const panel = doc.getElementById(panelId(host));
    if (panel) panel.style.display = 'none';
  };

  // ---------- p-dropdown ----------
  // PrimeNG toggles: clicking the trigger of an open dropdown closes its panel.
  const openPanels = new WeakMap<HTMLElement, HTMLElement>();
  const toggleDropdown = (host: HTMLElement) => {
    const open = openPanels.get(host);
    if (open) {
      openPanels.delete(host);
      open.remove();
      shim.dropdownToggleCloses++;
      return;
    }
    openDropdown(host);
  };
  const openDropdown = (host: HTMLElement) => {
    const options: string[] = JSON.parse(host.getAttribute('data-options') ?? '[]');
    const label = host.querySelector('.p-dropdown-label')!;
    later(() => {
      const panel = doc.createElement('div');
      panel.className = 'p-dropdown-panel p-component';
      panel.id = `dd-${++seq}`;
      if (host.hasAttribute('data-aria-controls'))
        host.querySelector('[role="combobox"]')?.setAttribute('aria-controls', panel.id);
      const ul = doc.createElement('ul');
      ul.className = 'p-dropdown-items';
      ul.setAttribute('role', 'listbox');
      for (const o of options) {
        const li = doc.createElement('li');
        li.className = 'p-dropdown-item';
        li.setAttribute('role', 'option');
        li.setAttribute('aria-label', o);
        li.textContent = o;
        li.addEventListener('click', () => {
          label.textContent = o;
          openPanels.delete(host); // logically closed even when the stale DOM stays
          if (!opts.stalePanels) panel.remove();
        });
        ul.appendChild(li);
      }
      panel.appendChild(ul);
      doc.body.appendChild(panel);
      shim.panelsCreated++;
      openPanels.set(host, panel);
    });
  };

  // ---------- p-calendar (picker mode) ----------
  const renderPicker = (host: HTMLElement, input: HTMLInputElement, month: number, year: number) => {
    let picker = host.querySelector<HTMLElement>('.p-datepicker');
    if (!picker) {
      picker = doc.createElement('div');
      picker.className = 'p-datepicker p-component';
      host.appendChild(picker);
    }
    picker.replaceChildren();
    const header = doc.createElement('div');
    header.className = 'p-datepicker-header';
    const prev = doc.createElement('button');
    prev.type = 'button';
    prev.className = 'p-datepicker-prev';
    prev.setAttribute('aria-label', 'Previous Month');
    const next = doc.createElement('button');
    next.type = 'button';
    next.className = 'p-datepicker-next';
    next.setAttribute('aria-label', 'Next Month');
    const title = doc.createElement('div');
    title.className = 'p-datepicker-title';
    title.innerHTML = `<span class="p-datepicker-month">${MONTHS[month]}</span> <span class="p-datepicker-year">${year}</span>`;
    header.append(prev, title, next);
    const table = doc.createElement('table');
    const tr = doc.createElement('tr');
    // one "other month" cell first to make sure it is ignored
    const other = doc.createElement('td');
    other.className = 'p-datepicker-other-month';
    other.innerHTML = '<span>15</span>';
    tr.appendChild(other);
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const td = doc.createElement('td');
      const span = doc.createElement('span');
      span.textContent = String(d);
      span.addEventListener('click', () => {
        input.value = `${String(d).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`;
        picker!.remove();
      });
      td.appendChild(span);
      tr.appendChild(td);
    }
    table.appendChild(tr);
    picker.append(header, table);
    prev.addEventListener('click', () =>
      later(() => renderPicker(host, input, (month + 11) % 12, month === 0 ? year - 1 : year), 5),
    );
    next.addEventListener('click', () =>
      later(() => renderPicker(host, input, (month + 1) % 12, month === 11 ? year + 1 : year), 5),
    );
  };
  const onFocus = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const host = input.closest?.<HTMLElement>('p-calendar[data-mode="picker"]');
    if (!host || host.querySelector('.p-datepicker')) return;
    const [m, y] = (host.getAttribute('data-start') ?? '12/2026').split('/').map(Number);
    later(() => renderPicker(host, input, m - 1, y));
  };

  // ---------- clicks: dropdown open, checkbox, radio, tiles, add rows, commit detection ----------
  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const control = t.closest('button, a, input[type="submit"]');
    // Pop-up fixtures: count every click per pop-up; a [data-closes] control hides the pop-up (like
    // IRCTC's own close handler). Counted here instead of commitClicks so tests can assert per pop-up.
    const popup = t.closest<HTMLElement>('[data-fx-dialog]');
    if (popup) {
      const id = popup.dataset.fxDialog ?? '?';
      shim.dialogClicks[id] = (shim.dialogClicks[id] ?? 0) + 1;
      const btn = t.closest('button, a, [role="button"]');
      if (btn) {
        const key = `${id}:${(btn.textContent ?? '').trim() || '[icon]'}`;
        shim.dialogButtonClicks[key] = (shim.dialogButtonClicks[key] ?? 0) + 1;
      }
      if (t.closest('[data-closes]')) popup.style.display = 'none';
      return;
    }
    // A Book Now click shows the page's station-change confirmation, if the fixture has one.
    if (control && /^\s*book\s*now\s*$/i.test(control.textContent ?? '')) {
      const confirm = doc.querySelector<HTMLElement>('[data-fx-on-book-now]');
      if (confirm) later(() => (confirm.style.display = ''), 50);
    }
    if (control) {
      const text = `${control.textContent ?? ''} ${(control as HTMLInputElement).value ?? ''} ${control.getAttribute('aria-label') ?? ''}`;
      if (COMMIT_DENYLIST.test(text) && !control.matches('.p-datepicker-prev, .p-datepicker-next')) {
        shim.commitClicks.push(text.trim());
      }
    }
    const dd = t.closest<HTMLElement>('p-dropdown[data-options]');
    if (dd && t.closest('.p-dropdown')) toggleDropdown(dd);
    const box = t.closest<HTMLElement>('.p-checkbox-box');
    if (box) {
      const input = box.closest('p-checkbox')?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const now = !(box.getAttribute('aria-checked') === 'true');
      box.setAttribute('aria-checked', String(now));
      box.classList.toggle('p-highlight', now);
      if (input) input.checked = now;
    }
    const rbox = t.closest<HTMLElement>('.p-radiobutton-box');
    if (rbox) {
      const group = rbox.closest('p-radiobutton')!;
      const input = group.querySelector<HTMLInputElement>('input[type="radio"]')!;
      doc.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${input.name}"]`).forEach((r) => {
        r.checked = r === input;
        r.closest('p-radiobutton')
          ?.querySelector('.p-radiobutton-box')
          ?.classList.toggle('p-highlight', r === input);
      });
    }
    const tile = t.closest<HTMLElement>('.bank-type');
    if (tile) {
      doc.querySelectorAll('.bank-type').forEach((b) => b.classList.toggle('bank-type-active', b === tile));
    }
    const liveTile = t.closest<HTMLElement>('[data-tile]');
    if (liveTile) {
      doc.querySelectorAll('[data-tile]').forEach((b) => b.classList.toggle('active', b === liveTile));
      shim.tileClicks.push((liveTile.textContent ?? '').trim());
    }
    // ---------- train list: class tile → availability block (date cells + Book Now) ----------
    const row = t.closest<HTMLElement>('app-train-avl-enq');
    if (row) {
      if (control && /^\s*book\s*now\s*$/i.test(control.textContent ?? '')) shim.bookNowClicks++;
      const cell = t.closest<HTMLElement>('.pre-avl');
      const num = /\((\d{5})\)/.exec(row.querySelector('.train-heading')?.textContent ?? '')?.[1] ?? '?';
      const block = cell?.closest<HTMLElement>('.avl-block');
      if (cell && block) {
        // Selecting a date cell: highlight it; Book Now is enabled unless there are no seats.
        shim.dateCellClicks++;
        const key = `${num}:${cell.dataset.date ?? '?'}`;
        shim.dateCellClicksBy[key] = (shim.dateCellClicksBy[key] ?? 0) + 1;
        block.querySelectorAll('.avl-date').forEach((c) => c.classList.toggle('selected', c === cell));
        const book = Array.from(block.querySelectorAll('button')).find((b) =>
          /^\s*book\s*now\s*$/i.test(b.textContent ?? ''),
        );
        const noSeats = /regret|not\s*available|departed/i.test(cell.textContent ?? '');
        if (book) later(() => (book.disabled = noSeats), opts.bookNowEnableDelayMs ?? 20);
      } else if (cell && cell.dataset.class) {
        const cls = cell.dataset.class;
        shim.classTileClicks.push(`${num}:${cls}`);
        row
          .querySelectorAll('.class-tiles .pre-avl')
          .forEach((p) => p.classList.toggle('selected', p === cell));
        later(() => {
          row.querySelector('.avl-block')?.remove();
          const box = doc.createElement('div');
          box.innerHTML = availabilityBlock(cls, { dates: opts.availabilityDates });
          row.querySelector('.form-group')!.appendChild(box.firstElementChild!);
        }, avlDelay);
      }
    }
    // "+ Add Passenger" / "+ Add Infant": the nearest element carrying the text (a, span, div[role=button]…)
    const link = t.closest('a, button, [role="button"], span, div, li, label');
    if (link) {
      const txt = (link.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (/^\+?\s*add passenger$/i.test(txt)) {
        shim.addRowClicks++;
        later(() => {
          const tpl = doc.getElementById('psgn-row-template') as HTMLTemplateElement;
          doc.querySelector('.psgn-rows')!.appendChild(tpl.content.cloneNode(true));
        });
      }
      if (/^\+?\s*add infant$/i.test(txt)) {
        shim.addRowClicks++;
        later(() => {
          const tpl = doc.getElementById('infant-row-template') as HTMLTemplateElement;
          doc.querySelector('.infant-rows')!.appendChild(tpl.content.cloneNode(true));
        });
      }
    }
  };
  // A form inside a pop-up fixture (the language pop-up) is handled by the page (Angular ngSubmit):
  // count it and never let it navigate.
  const onSubmit = (e: Event) => {
    const popup = (e.target as Element | null)?.closest?.<HTMLElement>('[data-fx-dialog]');
    if (!popup) return;
    e.preventDefault();
    const id = popup.dataset.fxDialog ?? '?';
    shim.dialogSubmits[id] = (shim.dialogSubmits[id] ?? 0) + 1;
  };

  doc.addEventListener('input', onInput, true);
  doc.addEventListener('focus', onFocus, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('focusout', onBlur, true);
  doc.addEventListener('submit', onSubmit, true);

  function dispose() {
    doc.removeEventListener('input', onInput, true);
    doc.removeEventListener('focus', onFocus, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('focusout', onBlur, true);
    doc.removeEventListener('submit', onSubmit, true);
    for (const t of timers) clearTimeout(t);
    timers.clear();
  }
  return shim;
}
