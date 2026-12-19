// Fake behaviour for the live payment page fixture (liveBankPaymentPage in ./nget/pages.ts):
//  - clicking a .bank-type makes it .bank-type-active and (after `renderDelayMs`) renders that category's
//    option list into app-bank #bank-type with DOM APIs, exactly like the live structure
//    (div > div.focusguard > table > tr > span > td > div.link > div.bank-text > span; div#focusguardLast);
//  - clicking an option (.link) adds `selectedClass` (default 'bank-text-active') to it; with
//    `selectedClass: null` nothing visibly changes (the "unverified" path);
//  - every click on a category, an option, "Back" and "Pay & Book" is counted.
import { LIVE_PAY_OPTIONS, type LivePayCategory } from './nget/pages';

export interface FakePaymentOptions {
  selectedClass?: string | null;
  renderDelayMs?: number;
}

export interface FakePayment {
  /** Clicks per category / option text, plus 'Back' and 'Pay & Book'. */
  clicks: Record<string, number>;
  dispose(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function renderOptions(doc: Document, category: string): void {
  const box = doc.querySelector('app-bank #bank-type');
  if (!box) return;
  box.replaceChildren();
  const names = LIVE_PAY_OPTIONS[category as LivePayCategory] ?? [];
  const wrap = el(doc, 'div');
  const guard = el(doc, 'div', 'focusguard');
  for (const name of names) {
    const table = el(doc, 'table');
    const tr = el(doc, 'tr');
    const span = el(doc, 'span');
    const td = el(doc, 'td', 'col-lg-12 col-md-12 col-pad');
    const link = el(doc, 'div', 'border-all col-xs-12 link');
    const text = el(doc, 'div', 'col-pad col-xs-12 bank-text');
    text.append(el(doc, 'span', 'col-pad', name));
    link.append(text);
    td.append(link);
    span.append(td);
    tr.append(span);
    table.append(tr);
    guard.append(table);
  }
  wrap.append(guard);
  const last = el(doc, 'div', 'focusguard');
  last.id = 'focusguardLast';
  box.append(wrap, last);
}

export function installFakePayment(doc: Document = document, opts: FakePaymentOptions = {}): FakePayment {
  const selectedClass = opts.selectedClass === undefined ? 'bank-text-active' : opts.selectedClass;
  const delay = opts.renderDelayMs ?? 20;
  const clicks: Record<string, number> = {};
  const count = (k: string) => (clicks[k] = (clicks[k] ?? 0) + 1);
  const timers: ReturnType<typeof setTimeout>[] = [];

  const active = doc.querySelector('#pay-type .bank-type-active');
  if (active) renderOptions(doc, (active.textContent ?? '').trim());

  const onClick = (e: Event) => {
    const t = e.target as Element | null;
    if (!t?.closest) return;
    const btn = t.closest('button');
    if (btn) {
      const label = (btn.textContent ?? '').trim();
      if (/^back$/i.test(label)) count('Back');
      if (/^pay\s*&\s*book$/i.test(label)) count('Pay & Book');
      return;
    }
    const tile = t.closest('#pay-type .bank-type');
    if (tile) {
      const name = (tile.textContent ?? '').trim();
      count(name);
      doc
        .querySelectorAll('#pay-type .bank-type')
        .forEach((b) => b.classList.toggle('bank-type-active', b === tile));
      doc.querySelector('app-bank #bank-type')?.replaceChildren();
      timers.push(setTimeout(() => renderOptions(doc, name), delay));
      return;
    }
    const link = t.closest('app-bank #bank-type .link');
    if (link) {
      count((link.textContent ?? '').trim());
      if (selectedClass)
        doc
          .querySelectorAll('app-bank #bank-type .link')
          .forEach((l) => l.classList.toggle(selectedClass, l === link));
    }
  };
  doc.addEventListener('click', onClick);
  return {
    clicks,
    dispose() {
      doc.removeEventListener('click', onClick);
      timers.forEach(clearTimeout);
    },
  };
}
