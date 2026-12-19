// ============================================================
// DOM Interaction Module — Human-like DOM event simulation
// ============================================================

import { randomDelay } from './delay-calculator';

/**
 * CSS class applied to auto-filled fields for visual identification.
 */
export const AUTOFILL_CLASS = 'irctc-ext-autofilled';

/**
 * Border style applied to auto-filled fields.
 */
export const AUTOFILL_BORDER_STYLE = '2px solid #4CAF50';

/**
 * Types text into an input element character-by-character with randomized delays,
 * dispatching a realistic DOM event sequence per character for Angular compatibility.
 *
 * Event sequence per character:
 *   focus (first char only) → keydown → set value → input(bubbles:true) → keyup
 * After final character: change → blur
 */
export async function typeText(
  element: HTMLInputElement,
  text: string,
  delayRange: [number, number],
  skipBlur = false,
): Promise<void> {
  element.focus();

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    // keydown
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: char, bubbles: true })
    );

    // Set value incrementally
    element.value = text.substring(0, i + 1);

    // Dispatch input event with bubbles:true for Angular change detection
    element.dispatchEvent(new Event('input', { bubbles: true }));

    // keyup
    element.dispatchEvent(
      new KeyboardEvent('keyup', { key: char, bubbles: true })
    );

    // Randomized delay between keystrokes
    const delay = randomDelay(delayRange[0], delayRange[1]);
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  // After final character: change + blur (unless skipBlur for autocomplete fields)
  if (!skipBlur) {
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('blur', { bubbles: true }));
  }
}

/**
 * Finds and clicks a matching option within a dropdown element.
 * Searches child elements for text content matching the given value (case-insensitive).
 *
 * @returns true if a matching option was found and clicked, false otherwise.
 */
export async function selectDropdownOption(
  dropdown: HTMLElement,
  value: string
): Promise<boolean> {
  const options = dropdown.querySelectorAll('li, option, [role="option"], .ui-menu-item, span');
  const normalizedValue = value.toLowerCase().trim();

  for (const option of Array.from(options)) {
    const text = (option as HTMLElement).textContent?.toLowerCase().trim() ?? '';
    if (text === normalizedValue || text.includes(normalizedValue)) {
      await clickElement(option as HTMLElement);
      return true;
    }
  }

  return false;
}

/**
 * Dispatches a full mouse click event sequence on an element:
 * mousedown → mouseup → click
 */
export async function clickElement(element: HTMLElement): Promise<void> {
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/**
 * Sets a <select> element's value by matching option text or value (case-insensitive).
 * Dispatches change event for Angular compatibility.
 * Falls back to partial text matching if exact match not found.
 */
export async function setSelectValue(
  select: HTMLSelectElement | HTMLElement,
  value: string
): Promise<void> {
  // If not a native <select>, skip
  if (select.tagName.toLowerCase() !== 'select') return;

  const sel = select as HTMLSelectElement;
  const valueLower = value.toLowerCase().trim();
  const options = Array.from(sel.options);

  // Strategy 1: exact value match
  for (const opt of options) {
    if (opt.value.toLowerCase() === valueLower) {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  // Strategy 2: exact text match
  for (const opt of options) {
    if ((opt.textContent ?? '').trim().toLowerCase() === valueLower) {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  // Strategy 3: partial text match (value appears in option text or vice versa)
  for (const opt of options) {
    const optText = (opt.textContent ?? '').trim().toLowerCase();
    if (optText.includes(valueLower) || valueLower.includes(optText)) {
      if (opt.value === '') continue; // skip placeholder options
      sel.value = opt.value;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  // Strategy 4: first-letter match (e.g. "Male" → "M", "Female" → "F")
  const firstChar = valueLower.charAt(0);
  for (const opt of options) {
    if (opt.value.toLowerCase() === firstChar && opt.value !== '') {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  // Fallback: set value directly (may not work if value doesn't match any option)
  sel.value = value;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Marks an element as auto-filled by applying a distinct CSS class and border style.
 */
export function markAutoFilled(element: HTMLElement): void {
  element.classList.add(AUTOFILL_CLASS);
  element.style.border = AUTOFILL_BORDER_STYLE;
}

/**
 * Waits for an element matching the given CSS selector to appear in the DOM.
 * Uses MutationObserver for efficient detection.
 *
 * @returns The found element, or null if the timeout is reached.
 */
export function waitForElement(
  selector: string,
  timeoutMs: number
): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    // Check if element already exists
    const existing = document.querySelector<HTMLElement>(selector);
    if (existing) {
      resolve(existing);
      return;
    }

    let resolved = false;

    const observer = new MutationObserver(() => {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && !resolved) {
        resolved = true;
        observer.disconnect();
        resolve(el);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        observer.disconnect();
        resolve(null);
      }
    }, timeoutMs);
  });
}

/**
 * Waits for an autocomplete dropdown to appear in the DOM.
 * Looks for common IRCTC autocomplete selectors.
 *
 * @returns The autocomplete container element, or null on timeout.
 */
export function waitForAutocomplete(
  timeoutMs: number
): Promise<HTMLElement | null> {
  const autocompleteSelectors = [
    '.ui-autocomplete-panel',
    '.ui-autocomplete-list',
    '.ui-autocomplete',
    '.ui-menu',
    '[role="listbox"]',
    '.p-autocomplete-panel',
    '.p-autocomplete-items',
    '.autocomplete-dropdown',
  ];

  return new Promise((resolve) => {
    // Check if any autocomplete element already exists
    for (const sel of autocompleteSelectors) {
      const existing = document.querySelector<HTMLElement>(sel);
      if (existing) {
        resolve(existing);
        return;
      }
    }

    let resolved = false;

    const observer = new MutationObserver(() => {
      for (const sel of autocompleteSelectors) {
        const el = document.querySelector<HTMLElement>(sel);
        if (el && !resolved) {
          resolved = true;
          observer.disconnect();
          resolve(el);
          return;
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        observer.disconnect();
        resolve(null);
      }
    }, timeoutMs);
  });
}
