// Browser-side test shim for the e2e smoke run (bundled to an IIFE by tests/e2e/smoke.mjs and inlined
// into each fixture page). Installs the PrimeNG behaviour shim and records every click on a button/link
// plus a requestAnimationFrame heartbeat, so the runner can assert "no commit control was clicked" and
// "the page did not freeze". Runs in the page's main world; the extension runs in its isolated world.

import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import { installFakePayment } from '../fixtures/fake-payment';

interface E2EState {
  shim: Shim;
  /** Every click on a button / link / submit input: trimmed text label. */
  clicks: string[];
  /** Per-label click counters for the commit controls we care about. */
  commit: Record<string, number>;
  rafTicks: number;
  rafMaxGapMs: number;
  overlayInsertions: number;
  errors: string[];
  /** Live payment page fixture: clicks per category / option / Back / Pay & Book. */
  payment: Record<string, number> | null;
}

declare global {
  interface Window {
    __e2e?: E2EState;
  }
}

const COMMIT_LABELS: Array<[string, RegExp]> = [
  ['Search', /^search$/i],
  ['Find Trains', /^find trains$/i],
  ['Sign In', /^sign in$/i],
  ['Book Now', /^book now$/i],
  ['Continue', /^continue$/i],
  ['Refresh', /^refresh$/i],
  ['Pay', /pay/i],
];

function boot(): void {
  if (window.__e2e) return;
  const state: E2EState = {
    shim: installFakePrimeng(document, { delayMs: 15 }),
    clicks: [],
    commit: Object.fromEntries(COMMIT_LABELS.map(([k]) => [k, 0])),
    rafTicks: 0,
    rafMaxGapMs: 0,
    overlayInsertions: 0,
    errors: [],
    payment: document.querySelector('app-bank #bank-type') ? installFakePayment(document).clicks : null,
  };
  window.__e2e = state;

  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('button, a, input[type="submit"]');
      if (!el) return;
      const label = (el.textContent ?? '').trim() || el.getAttribute('aria-label') || '';
      state.clicks.push(label);
      for (const [key, re] of COMMIT_LABELS) if (re.test(label)) state.commit[key]++;
    },
    true,
  );
  // Submitting a form would be a commit too; never let it navigate.
  document.addEventListener(
    'submit',
    (e) => {
      // A pop-up fixture's own form (the language pop-up) is labelled separately.
      const fx = (e.target as Element | null)?.closest?.<HTMLElement>('[data-fx-dialog]')?.dataset.fxDialog;
      state.clicks.push(fx ? `[form submit ${fx}]` : '[form submit]');
      e.preventDefault();
    },
    true,
  );

  let last = performance.now();
  const tick = (t: number) => {
    state.rafTicks++;
    state.rafMaxGapMs = Math.max(state.rafMaxGapMs, t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  new MutationObserver((records) => {
    for (const r of records) {
      r.addedNodes.forEach((n) => {
        if (n instanceof Element && n.tagName.toLowerCase() === 'irctc-copilot-root')
          state.overlayInsertions++;
      });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('error', (e) => state.errors.push(String(e.message)));

  // Late rendering, like the live SPA: [data-fx-show-after="ms"] is shown (the login pop-up opening over
  // the train list without a route change); <template data-fx-render-after="ms"> is rendered in place.
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-fx-show-after]')))
    setTimeout(() => (el.style.display = ''), Number(el.dataset.fxShowAfter) || 0);
  for (const t of Array.from(
    document.querySelectorAll<HTMLTemplateElement>('template[data-fx-render-after]'),
  ))
    setTimeout(() => t.replaceWith(t.content.cloneNode(true)), Number(t.dataset.fxRenderAfter) || 0);
}

boot();
