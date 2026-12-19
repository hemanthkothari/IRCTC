import { describe, it, expect, afterEach } from 'vitest';
import { createOverlay, FILLED_CLASS, HOST_TAG } from '../../src/content/ui/overlay';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('overlay', () => {
  it('single shadow host; toasts by id are not re-created; text is textContent only', () => {
    const o = createOverlay(document);
    o.toast('a', '<img src=x onerror=alert(1)>', 'info');
    o.toast('a', 'updated', 'info');
    o.toast('b', 'second', 'warning');
    expect(document.querySelectorAll(HOST_TAG)).toHaveLength(1);
    expect(o.insertions).toBe(1);
    expect(o.root!.querySelectorAll('.toast')).toHaveLength(2);
    expect(o.root!.querySelector('img')).toBeNull();
    expect(o.root!.querySelector('[role="status"] .msg')!.textContent).toBe('updated');
    o.destroy();
    expect(document.querySelector(HOST_TAG)).toBeNull();
  });

  it('result panel lists not-filled items and offers Undo; highlight uses a class not inline border', () => {
    const o = createOverlay(document);
    let undone = 0;
    o.showReport(
      {
        page: 'passenger',
        filled: 2,
        skipped: 1,
        failed: 1,
        durationMs: 5,
        undoAvailable: true,
        items: [
          { key: 'a', label: 'P1 name', status: 'filled' },
          { key: 'b', label: 'P1 age', status: 'filled' },
          { key: 'c', label: 'Mobile number', status: 'skipped', reason: 'nonEmpty' },
          { key: 'd', label: 'P1 food', status: 'failed', reason: 'noMatch', detail: '4 options' },
        ],
      },
      () => undone++,
    );
    const panel = o.root!.querySelector('.panel')!;
    expect(panel.getAttribute('aria-live')).toBe('polite');
    expect(panel.querySelectorAll('li')).toHaveLength(2);
    const lis = Array.from(panel.querySelectorAll('li')).map((l) => l.textContent);
    expect(lis).toEqual([
      'Mobile number: skipped — already has a value',
      'P1 food: not filled — no matching option in the list (4 options)',
    ]);
    const undo = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Undo')!;
    undo.click();
    expect(undone).toBe(1);
    const input = document.createElement('input');
    input.className = 'ng-invalid';
    document.body.appendChild(input);
    o.highlight(input);
    expect(input.classList.contains(FILLED_CLASS)).toBe(true);
    expect(input.getAttribute('style')).toBeNull();
    o.clearHighlights();
    expect(input.classList.contains(FILLED_CLASS)).toBe(false);
    o.destroy();
  });
});
