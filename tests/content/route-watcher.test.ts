import { describe, it, expect, afterEach } from 'vitest';
import { createRouteWatcher } from '../../src/content/route-watcher';
import { classifyPage } from '../../src/content/page-router';
import { createOverlay } from '../../src/content/ui/overlay';
import { mount, passengerPage, searchPage, trainListPage } from '../fixtures/nget/pages';

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
afterEach(() => {
  document.body.innerHTML = '';
});

describe('route watcher', () => {
  it('emits on SPA route change (href + router-outlet sibling swap), ignores our overlay', async () => {
    mount(
      `<app-root><router-outlet></router-outlet><div id="view">${searchPage()}</div></app-root>`,
      '/nget/train-search',
    );
    const seen: string[] = [];
    const w = createRouteWatcher({
      win: window,
      doc: document,
      throttleMs: 10,
      classify: () => classifyPage(document, location.href),
      onChange: (s) => seen.push(s.page),
    });
    w.check();
    expect(seen).toEqual(['search']);
    // Angular navigation: URL changes via pushState (no event) and the routed component is swapped
    history.pushState({}, '', '/nget/booking/train-list');
    document.getElementById('view')!.remove();
    const view = document.createElement('div');
    view.innerHTML = trainListPage();
    document.querySelector('app-root')!.appendChild(view);
    await tick();
    expect(seen).toEqual(['search', 'trainList']);
    // our own overlay host insertion does not trigger a re-check
    const o = createOverlay(document);
    o.toast('x', 'hi');
    await tick();
    expect(seen).toHaveLength(2);
    // back button
    history.pushState({}, '', '/nget/booking/psgninput');
    document.body.insertAdjacentHTML('beforeend', passengerPage());
    window.dispatchEvent(new PopStateEvent('popstate'));
    await tick();
    expect(seen.at(-1)).toBe('passenger');
    w.dispose();
    o.destroy();
  });
});
