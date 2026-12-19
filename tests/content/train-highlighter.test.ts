import { describe, it, expect, afterEach } from 'vitest';
import {
  BADGE_CLASS,
  createTrainHighlighter,
  PREFERRED_CLASS,
  trainNumberOf,
} from '../../src/content/train-highlighter';
import { mount, trainListPage } from '../fixtures/nget/pages';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('train highlighter', () => {
  it('marks preferred rows with a badge, idempotently, without click listeners', () => {
    mount(trainListPage({ availability: '3A' }), '/nget/booking/train-list');
    let clicks = 0;
    document.addEventListener('click', () => clicks++, true);
    const h = createTrainHighlighter(document);
    expect(trainNumberOf(document.querySelector('app-train-avl-enq')!)).toBe('12952');
    expect(h.apply(['12954', '99999'])).toBe(1);
    expect(h.apply(['12954'])).toBe(1);
    const marked = document.querySelectorAll(`.${PREFERRED_CLASS}`);
    expect(marked).toHaveLength(1);
    expect(marked[0].querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(1);
    expect(marked[0].querySelector(`.${BADGE_CLASS}`)!.textContent).toBe('★ Preferred');
    const jump = h.jumpToFirst('3A')!;
    expect(jump.train).toBe('12954');
    expect(jump.row).toBe(marked[0]);
    // focus goes to the preferred class tile (made focusable with tabindex=-1), never clicked
    expect(jump.tile!.textContent).toContain('(3A)');
    expect(jump.tile!.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(jump.tile);
    expect(jump.bookNow!.textContent).toBe('Book Now');
    // no class tile for the wanted class ⇒ the row itself is focused
    expect(h.jumpToFirst('1A')!.tile).toBeNull();
    expect(document.activeElement).toBe(marked[0]);
    expect(clicks).toBe(0);
    h.clear();
    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(0);
    expect(h.jumpToFirst()).toBeNull();
  });
});
