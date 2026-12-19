// Page Detector — detects IRCTC NGET UI, page type, captcha, form fields, and station matching
// Requirements: 10.5, 10.6, 10.7, 19.1, 19.2, 19.3, 19.4

import type { PageType, CaptchaType, DetectedFields, Station } from '../types';

// --- Expected form fields per page type ---

const PAGE_FIELD_SELECTORS: Record<string, Record<string, string>> = {
  login: {
    username: 'input[formcontrolname="userid"], input[name="userid"], #userId',
    password: 'input[formcontrolname="password"], input[name="password"], #pwd',
    captcha: 'input[id*="captcha"], input[name*="captcha"], input[id*="nlpAnswer"]',
  },
  search: {
    source: 'input[id*="origin"], input[aria-label*="From"], p-autocomplete[id*="origin"] input, p-autocomplete[formcontrolname="journeyFrom"] input, app-train-search input[placeholder*="From"], .ui-autocomplete input[aria-label*="From"], input.ng-tns-c57-0, input[role="searchbox"]',
    destination: 'input[id*="destination"], input[aria-label*="To"], p-autocomplete[id*="destination"] input, p-autocomplete[formcontrolname="journeyTo"] input, app-train-search input[placeholder*="To"], .ui-autocomplete input[aria-label*="To"]',
    classSelect: '[formcontrolname="journeyClass"], p-dropdown[formcontrolname="journeyClass"], select[formcontrolname="journeyClass"], #journeyClass, .class-dropdown, p-dropdown[id*="class"]',
    quotaSelect: '[formcontrolname="journeyQuota"], p-dropdown[formcontrolname="journeyQuota"], select[formcontrolname="journeyQuota"], #journeyQuota, .quota-dropdown, p-dropdown[id*="quota"]',
    date: 'input[id*="jDate"], input[formcontrolname="jDate"], p-calendar input, input[formcontrolname="dateOfJourney"], input[placeholder*="Date"], .p-calendar input',
  },
  passenger: {
    passengerName: 'input[id*="psgn-name"], input[formcontrolname*="passengerName"], input[placeholder*="Name"], app-passenger input[type="text"]',
    passengerAge: 'input[id*="psgn-age"], input[formcontrolname*="passengerAge"], input[placeholder*="Age"], input[type="number"]',
    passengerGender: 'select[id*="psgn-gender"], select[formcontrolname*="passengerGender"], p-dropdown[formcontrolname*="passengerGender"], [formcontrolname*="gender"]',
    mobile: 'input[id*="mobileNumber"], input[formcontrolname="mobileNumber"], input[formcontrolname="mobile"], input[placeholder*="Mobile"]',
    email: 'input[id*="email"], input[formcontrolname="email"], input[placeholder*="Email"], input[type="email"]',
  },
  payment: {
    paymentTab: '.payment-type, .bank-type, [class*="pay-opt"]',
  },
  confirmation: {
    pnr: '.pnr-num, [class*="pnr"], .booking-pnr',
  },
};

// --- Known captcha selectors ---

const CAPTCHA_IMAGE_SELECTORS = [
  'img[id*="captcha"]',
  'img[class*="captcha"]',
  'img[src*="captcha"]',
  '.captcha-img',
  '#captchaImage',
];

const CAPTCHA_TEXT_SELECTORS = [
  'input[id*="nlpAnswer"]',
  'input[id*="captcha"]',
  'input[name*="captcha"]',
  '.captcha-text',
  '#nlpAnswer',
];

// --- URL patterns for page type detection ---

const PAGE_URL_PATTERNS: Array<{ pattern: RegExp; type: PageType }> = [
  { pattern: /\/nget\/login/i, type: 'login' },
  { pattern: /\/nget\/train-search/i, type: 'search' },
  { pattern: /\/nget\/train-list/i, type: 'search' },
  { pattern: /\/nget\/booking\/train-list/i, type: 'search' },
  { pattern: /\/nget\/psgninput/i, type: 'passenger' },
  { pattern: /\/nget\/booking\/psgninput/i, type: 'passenger' },
  { pattern: /\/nget\/payment/i, type: 'payment' },
  { pattern: /\/nget\/booking\/payment/i, type: 'payment' },
  { pattern: /\/nget\/confirm/i, type: 'confirmation' },
  { pattern: /\/nget\/booking\/confirm/i, type: 'confirmation' },
];

// --- PageDetector implementation ---

/**
 * Checks if the current page is the Angular-based NGET UI.
 * Looks for Angular DOM markers: ng-version attribute or app-root element.
 */
export function isNGETUI(): boolean {
  const hasNgVersion = document.querySelector('[ng-version]') !== null;
  const hasAppRoot = document.querySelector('app-root') !== null;
  return hasNgVersion || hasAppRoot;
}

/**
 * Detects the language of the current IRCTC page.
 * Checks the html lang attribute and DOM text content for Hindi markers.
 */
export function detectLanguage(): 'en' | 'hi' | 'other' {
  const htmlLang = document.documentElement.lang?.toLowerCase() ?? '';
  if (htmlLang.startsWith('hi')) return 'hi';
  if (htmlLang.startsWith('en')) return 'en';

  // Check for Hindi-specific content in the page
  const bodyText = document.body?.textContent ?? '';
  // Hindi Unicode range: \u0900-\u097F (Devanagari)
  const hindiPattern = /[\u0900-\u097F]/;
  if (hindiPattern.test(bodyText)) return 'hi';

  // Default to English if no specific language detected
  return 'en';
}

/**
 * Identifies the current page type from URL patterns and DOM markers.
 */
export function getPageType(): PageType {
  const url = window.location.href;

  for (const { pattern, type } of PAGE_URL_PATTERNS) {
    if (pattern.test(url)) return type;
  }

  // Fallback: check DOM markers for page type
  if (document.querySelector('form[id*="login"], .login-form, app-login')) return 'login';
  if (document.querySelector('.search-form, app-train-search, [class*="train-search"]')) return 'search';
  if (document.querySelector('.passenger-form, app-psgninput, [class*="psgn"]')) return 'passenger';
  if (document.querySelector('.payment-form, app-payment, [class*="payment"]')) return 'payment';
  if (document.querySelector('.confirm-page, app-confirm, [class*="confirm"]')) return 'confirmation';

  return 'unknown';
}

/**
 * Observes the DOM for captcha elements using MutationObserver.
 * Fires callback within 500ms of captcha element appearing.
 */
export function observeCaptcha(callback: (type: CaptchaType) => void): MutationObserver {
  // Check for existing captcha elements immediately
  checkForCaptcha(callback);

  const observer = new MutationObserver(() => {
    checkForCaptcha(callback);
  });

  observer.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true,
  });

  return observer;
}

function checkForCaptcha(callback: (type: CaptchaType) => void): void {
  for (const selector of CAPTCHA_IMAGE_SELECTORS) {
    if (document.querySelector(selector)) {
      callback('image');
      return;
    }
  }
  for (const selector of CAPTCHA_TEXT_SELECTORS) {
    if (document.querySelector(selector)) {
      callback('text');
      return;
    }
  }
}

/**
 * Detects form fields for the given page type.
 * Returns a map of found fields and a list of missing field names.
 */
export function detectFormFields(pageType: PageType): DetectedFields {
  const found = new Map<string, HTMLElement>();
  const missing: string[] = [];

  const selectors = PAGE_FIELD_SELECTORS[pageType];
  if (!selectors) {
    return { found, missing };
  }

  for (const [fieldName, selectorStr] of Object.entries(selectors)) {
    const element = document.querySelector<HTMLElement>(selectorStr);
    if (element) {
      found.set(fieldName, element);
    } else {
      missing.push(fieldName);
    }
  }

  return { found, missing };
}

/**
 * Matches a station entry from a list of dropdown HTMLElements.
 * Matches by station code (case-insensitive) or station name (case-insensitive).
 * Returns the matching element or null if no match found.
 */
export function matchStationEntry(
  entries: HTMLElement[],
  station: { name: string; code: string },
): HTMLElement | null {
  const codeLower = station.code.toLowerCase();
  const nameLower = station.name.toLowerCase();

  for (const entry of entries) {
    const text = (entry.textContent ?? '').trim().toLowerCase();

    // Check for exact code match (e.g., "NDLS" in "NEW DELHI - NDLS")
    // Split by common separators and check each token
    const tokens = text.split(/[\s\-–—,()]+/).filter(Boolean);
    for (const token of tokens) {
      if (token === codeLower) return entry;
    }

    // Check for exact name match
    if (text === nameLower) return entry;

    // Check if text contains the full station name
    if (text.includes(nameLower)) return entry;
  }

  return null;
}
