// Unit tests for DOM interaction module
// Requirements: 12.3, 3.6

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  typeText,
  selectDropdownOption,
  clickElement,
  setSelectValue,
  markAutoFilled,
  waitForElement,
  waitForAutocomplete,
  AUTOFILL_CLASS,
  AUTOFILL_BORDER_STYLE,
} from '../../src/autofill/dom-interaction';

beforeEach(() => {
  document.body.innerHTML = '';
});

// ============================================================
// typeText — event sequence per character
// ============================================================

describe('typeText', () => {
  it('dispatches correct event sequence per character', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    const events: string[] = [];
    const track = (name: string) => () => events.push(name);

    input.addEventListener('focus', track('focus'));
    input.addEventListener('keydown', track('keydown'));
    input.addEventListener('input', track('input'));
    input.addEventListener('keyup', track('keyup'));
    input.addEventListener('change', track('change'));
    input.addEventListener('blur', track('blur'));

    await typeText(input, 'AB', [0, 0]);

    // Expected: focus, keydown, input, keyup (A), keydown, input, keyup (B), change, blur
    expect(events).toEqual([
      'focus',
      'keydown', 'input', 'keyup',
      'keydown', 'input', 'keyup',
      'change', 'blur',
    ]);
  });

  it('sets element value incrementally per character', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    const values: string[] = [];
    input.addEventListener('input', () => values.push(input.value));

    await typeText(input, 'Hi', [0, 0]);

    expect(values).toEqual(['H', 'Hi']);
    expect(input.value).toBe('Hi');
  });

  it('dispatches input event with bubbles:true for Angular', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    let inputBubbles = false;
    // Listen on parent to verify bubbling
    document.body.addEventListener('input', () => {
      inputBubbles = true;
    });

    await typeText(input, 'x', [0, 0]);
    expect(inputBubbles).toBe(true);
  });

  it('dispatches keydown/keyup with correct key', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    const keys: string[] = [];
    input.addEventListener('keydown', (e) => keys.push(`down:${e.key}`));
    input.addEventListener('keyup', (e) => keys.push(`up:${e.key}`));

    await typeText(input, 'ab', [0, 0]);

    expect(keys).toEqual(['down:a', 'up:a', 'down:b', 'up:b']);
  });

  it('handles empty text without errors', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    const events: string[] = [];
    input.addEventListener('focus', () => events.push('focus'));
    input.addEventListener('change', () => events.push('change'));
    input.addEventListener('blur', () => events.push('blur'));

    await typeText(input, '', [0, 0]);

    // Should still dispatch focus, change, blur even for empty text
    expect(events).toEqual(['focus', 'change', 'blur']);
  });
});

// ============================================================
// selectDropdownOption
// ============================================================

describe('selectDropdownOption', () => {
  it('finds and clicks matching entry in dropdown', async () => {
    const dropdown = document.createElement('ul');
    const li1 = document.createElement('li');
    li1.textContent = 'NEW DELHI - NDLS';
    const li2 = document.createElement('li');
    li2.textContent = 'MUMBAI CENTRAL - MMCT';
    dropdown.appendChild(li1);
    dropdown.appendChild(li2);
    document.body.appendChild(dropdown);

    let clicked = false;
    li1.addEventListener('click', () => { clicked = true; });

    const result = await selectDropdownOption(dropdown, 'NEW DELHI - NDLS');
    expect(result).toBe(true);
    expect(clicked).toBe(true);
  });

  it('returns false when no matching option exists', async () => {
    const dropdown = document.createElement('ul');
    const li = document.createElement('li');
    li.textContent = 'CHENNAI - MAS';
    dropdown.appendChild(li);
    document.body.appendChild(dropdown);

    const result = await selectDropdownOption(dropdown, 'KOLKATA');
    expect(result).toBe(false);
  });

  it('matches case-insensitively', async () => {
    const dropdown = document.createElement('ul');
    const li = document.createElement('li');
    li.textContent = 'New Delhi - NDLS';
    dropdown.appendChild(li);
    document.body.appendChild(dropdown);

    let clicked = false;
    li.addEventListener('click', () => { clicked = true; });

    const result = await selectDropdownOption(dropdown, 'new delhi - ndls');
    expect(result).toBe(true);
    expect(clicked).toBe(true);
  });

  it('works with role="option" elements', async () => {
    const dropdown = document.createElement('div');
    const opt = document.createElement('div');
    opt.setAttribute('role', 'option');
    opt.textContent = 'BANGALORE - SBC';
    dropdown.appendChild(opt);
    document.body.appendChild(dropdown);

    let clicked = false;
    opt.addEventListener('click', () => { clicked = true; });

    const result = await selectDropdownOption(dropdown, 'BANGALORE - SBC');
    expect(result).toBe(true);
    expect(clicked).toBe(true);
  });
});

// ============================================================
// clickElement
// ============================================================

describe('clickElement', () => {
  it('dispatches mousedown, mouseup, and click events', async () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    const events: string[] = [];
    btn.addEventListener('mousedown', () => events.push('mousedown'));
    btn.addEventListener('mouseup', () => events.push('mouseup'));
    btn.addEventListener('click', () => events.push('click'));

    await clickElement(btn);

    expect(events).toEqual(['mousedown', 'mouseup', 'click']);
  });
});

// ============================================================
// setSelectValue
// ============================================================

describe('setSelectValue', () => {
  it('sets value and dispatches input + change events', async () => {
    const select = document.createElement('select');
    const opt1 = document.createElement('option');
    opt1.value = '2A';
    opt1.textContent = 'AC 2 Tier';
    const opt2 = document.createElement('option');
    opt2.value = 'SL';
    opt2.textContent = 'Sleeper';
    select.appendChild(opt1);
    select.appendChild(opt2);
    document.body.appendChild(select);

    const events: string[] = [];
    select.addEventListener('input', () => events.push('input'));
    select.addEventListener('change', () => events.push('change'));

    await setSelectValue(select, 'SL');

    expect(select.value).toBe('SL');
    expect(events).toEqual(['input', 'change']);
  });
});

// ============================================================
// markAutoFilled
// ============================================================

describe('markAutoFilled', () => {
  it('applies CSS class to auto-filled field', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    markAutoFilled(input);

    expect(input.classList.contains(AUTOFILL_CLASS)).toBe(true);
  });

  it('applies distinct border style to auto-filled field', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    markAutoFilled(input);

    // jsdom converts hex colors to rgb, so check the class was applied
    // and that the border style property was set (not exact string match)
    expect(input.style.borderWidth).toBe('2px');
    expect(input.style.borderStyle).toBe('solid');
  });
});

// ============================================================
// waitForElement
// ============================================================

describe('waitForElement', () => {
  it('resolves immediately when element already exists', async () => {
    const div = document.createElement('div');
    div.id = 'existing';
    document.body.appendChild(div);

    const result = await waitForElement('#existing', 1000);
    expect(result).toBe(div);
  });

  it('resolves when element appears after a delay', async () => {
    // Add element after 50ms
    setTimeout(() => {
      const div = document.createElement('div');
      div.id = 'delayed';
      document.body.appendChild(div);
    }, 50);

    const result = await waitForElement('#delayed', 2000);
    expect(result).not.toBeNull();
    expect(result!.id).toBe('delayed');
  });

  it('returns null on timeout when element never appears', async () => {
    const result = await waitForElement('#nonexistent', 100);
    expect(result).toBeNull();
  });
});

// ============================================================
// waitForAutocomplete
// ============================================================

describe('waitForAutocomplete', () => {
  it('resolves when autocomplete dropdown appears', async () => {
    setTimeout(() => {
      const panel = document.createElement('div');
      panel.classList.add('ui-autocomplete');
      document.body.appendChild(panel);
    }, 50);

    const result = await waitForAutocomplete(2000);
    expect(result).not.toBeNull();
    expect(result!.classList.contains('ui-autocomplete')).toBe(true);
  });

  it('resolves immediately if autocomplete already exists', async () => {
    const panel = document.createElement('div');
    panel.setAttribute('role', 'listbox');
    document.body.appendChild(panel);

    const result = await waitForAutocomplete(1000);
    expect(result).toBe(panel);
  });

  it('returns null on timeout when no autocomplete appears', async () => {
    const result = await waitForAutocomplete(100);
    expect(result).toBeNull();
  });
});
