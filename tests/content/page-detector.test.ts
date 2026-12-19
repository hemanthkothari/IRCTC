// Unit tests for page detector
// Requirements: 19.2, 19.3, 10.5, 10.6

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  isNGETUI,
  detectLanguage,
  getPageType,
  observeCaptcha,
  detectFormFields,
  matchStationEntry,
} from '../../src/content/page-detector';

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  // Reset location to a default
  Object.defineProperty(window, 'location', {
    value: { href: 'https://www.irctc.co.in/nget/train-search' },
    writable: true,
    configurable: true,
  });
});

// ============================================================
// isNGETUI — Angular marker detection
// ============================================================

describe('isNGETUI', () => {
  it('returns true when ng-version attribute is present', () => {
    const el = document.createElement('div');
    el.setAttribute('ng-version', '15.2.0');
    document.body.appendChild(el);

    expect(isNGETUI()).toBe(true);
  });

  it('returns true when app-root element is present', () => {
    const el = document.createElement('app-root');
    document.body.appendChild(el);

    expect(isNGETUI()).toBe(true);
  });

  it('returns true when both markers are present', () => {
    const appRoot = document.createElement('app-root');
    appRoot.setAttribute('ng-version', '15.2.0');
    document.body.appendChild(appRoot);

    expect(isNGETUI()).toBe(true);
  });

  it('returns false when no Angular markers are present', () => {
    document.body.innerHTML = '<div id="old-ui">Old IRCTC</div>';

    expect(isNGETUI()).toBe(false);
  });
});

// ============================================================
// detectLanguage
// ============================================================

describe('detectLanguage', () => {
  it('returns "en" when html lang is "en"', () => {
    document.documentElement.lang = 'en';
    expect(detectLanguage()).toBe('en');
  });

  it('returns "hi" when html lang is "hi"', () => {
    document.documentElement.lang = 'hi';
    expect(detectLanguage()).toBe('hi');
  });

  it('returns "hi" when body contains Hindi (Devanagari) text', () => {
    document.documentElement.lang = '';
    document.body.textContent = 'यात्रा विवरण';
    expect(detectLanguage()).toBe('hi');
  });

  it('returns "en" when no specific language markers found', () => {
    document.documentElement.lang = '';
    document.body.textContent = 'Train Search';
    expect(detectLanguage()).toBe('en');
  });
});

// ============================================================
// getPageType — URL pattern detection
// ============================================================

describe('getPageType', () => {
  it('detects login page from URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/login' };
    expect(getPageType()).toBe('login');
  });

  it('detects search page from URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/train-search' };
    expect(getPageType()).toBe('search');
  });

  it('detects passenger page from URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/booking/psgninput' };
    expect(getPageType()).toBe('passenger');
  });

  it('detects payment page from URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/payment' };
    expect(getPageType()).toBe('payment');
  });

  it('detects confirmation page from URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/booking/confirm' };
    expect(getPageType()).toBe('confirmation');
  });

  it('returns "unknown" for unrecognized URL', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/some-other-page' };
    expect(getPageType()).toBe('unknown');
  });

  it('falls back to DOM markers when URL does not match', () => {
    (window as any).location = { href: 'https://www.irctc.co.in/nget/unknown' };
    const form = document.createElement('div');
    form.className = 'login-form';
    document.body.appendChild(form);
    expect(getPageType()).toBe('login');
  });
});

// ============================================================
// observeCaptcha — MutationObserver for captcha elements
// ============================================================

describe('observeCaptcha', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fires callback for image captcha element', async () => {
    const callback = vi.fn();
    const observer = observeCaptcha(callback);

    // Add an image captcha element
    const img = document.createElement('img');
    img.id = 'captchaImage';
    document.body.appendChild(img);

    // Wait for MutationObserver to fire
    await new Promise((r) => setTimeout(r, 100));

    expect(callback).toHaveBeenCalledWith('image');
    observer.disconnect();
  });

  it('fires callback for text captcha element', async () => {
    const callback = vi.fn();
    const observer = observeCaptcha(callback);

    // Add a text captcha input
    const input = document.createElement('input');
    input.id = 'nlpAnswer';
    document.body.appendChild(input);

    // Wait for MutationObserver to fire
    await new Promise((r) => setTimeout(r, 100));

    expect(callback).toHaveBeenCalledWith('text');
    observer.disconnect();
  });

  it('fires callback immediately if captcha already exists', () => {
    // Pre-add captcha element
    const img = document.createElement('img');
    img.id = 'captchaImage';
    document.body.appendChild(img);

    const callback = vi.fn();
    const observer = observeCaptcha(callback);

    // Should fire immediately (synchronously) for existing elements
    expect(callback).toHaveBeenCalledWith('image');
    observer.disconnect();
  });

  it('does not fire callback when no captcha elements exist', async () => {
    const callback = vi.fn();
    const observer = observeCaptcha(callback);

    // Add a non-captcha element
    const div = document.createElement('div');
    div.id = 'someOtherElement';
    document.body.appendChild(div);

    await new Promise((r) => setTimeout(r, 100));

    expect(callback).not.toHaveBeenCalled();
    observer.disconnect();
  });
});

// ============================================================
// detectFormFields — found/missing field maps
// ============================================================

describe('detectFormFields', () => {
  it('returns found fields for login page', () => {
    const usernameInput = document.createElement('input');
    usernameInput.id = 'userId';
    document.body.appendChild(usernameInput);

    const passwordInput = document.createElement('input');
    passwordInput.setAttribute('name', 'password');
    document.body.appendChild(passwordInput);

    const result = detectFormFields('login');

    expect(result.found.get('username')).toBe(usernameInput);
    expect(result.found.get('password')).toBe(passwordInput);
    expect(result.missing).toContain('captcha');
  });

  it('returns all missing fields when no elements exist', () => {
    const result = detectFormFields('search');

    expect(result.found.size).toBe(0);
    expect(result.missing).toContain('source');
    expect(result.missing).toContain('destination');
    expect(result.missing).toContain('classSelect');
    expect(result.missing).toContain('quotaSelect');
    expect(result.missing).toContain('date');
  });

  it('returns empty results for unknown page type', () => {
    const result = detectFormFields('unknown');

    expect(result.found.size).toBe(0);
    expect(result.missing.length).toBe(0);
  });

  it('detects passenger form fields correctly', () => {
    const nameInput = document.createElement('input');
    nameInput.id = 'psgn-name-0';
    document.body.appendChild(nameInput);

    const ageInput = document.createElement('input');
    ageInput.id = 'psgn-age-0';
    document.body.appendChild(ageInput);

    const result = detectFormFields('passenger');

    expect(result.found.has('passengerName')).toBe(true);
    expect(result.found.has('passengerAge')).toBe(true);
    expect(result.missing).toContain('passengerGender');
    expect(result.missing).toContain('mobile');
    expect(result.missing).toContain('email');
  });
});

// ============================================================
// matchStationEntry — station autocomplete matching
// ============================================================

describe('matchStationEntry', () => {
  function makeEntry(text: string): HTMLElement {
    const el = document.createElement('li');
    el.textContent = text;
    return el;
  }

  it('matches by station code in dropdown text', () => {
    const entry = makeEntry('NEW DELHI - NDLS');
    const result = matchStationEntry([entry], { name: 'NEW DELHI', code: 'NDLS' });
    expect(result).toBe(entry);
  });

  it('matches by station name', () => {
    const entry = makeEntry('NEW DELHI');
    const result = matchStationEntry([entry], { name: 'NEW DELHI', code: 'NDLS' });
    expect(result).toBe(entry);
  });

  it('matches case-insensitively', () => {
    const entry = makeEntry('new delhi - ndls');
    const result = matchStationEntry([entry], { name: 'NEW DELHI', code: 'NDLS' });
    expect(result).toBe(entry);
  });

  it('returns null when no match found', () => {
    const entry = makeEntry('MUMBAI CENTRAL - MMCT');
    const result = matchStationEntry([entry], { name: 'NEW DELHI', code: 'NDLS' });
    expect(result).toBeNull();
  });

  it('returns first matching entry from multiple', () => {
    const entry1 = makeEntry('MUMBAI CENTRAL - MMCT');
    const entry2 = makeEntry('NEW DELHI - NDLS');
    const entry3 = makeEntry('CHENNAI - MAS');
    const result = matchStationEntry([entry1, entry2, entry3], { name: 'NEW DELHI', code: 'NDLS' });
    expect(result).toBe(entry2);
  });
});
