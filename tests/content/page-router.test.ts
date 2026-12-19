import { describe, it, expect, afterEach } from 'vitest';
import { classifyPage, detectLoggedIn, pageFromPath } from '../../src/content/page-router';
import { detectLanguage } from '../../src/content/language';
import {
  confirmationPage,
  mount,
  passengerPage,
  paymentPage,
  reviewPage,
  searchPage,
  trainListPage,
} from '../fixtures/nget/pages';

const U = (p: string) => `https://www.irctc.co.in${p}`;
afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.setAttribute('lang', 'en');
});

describe('page router', () => {
  it.each([
    ['/nget/train-search', 'search'],
    ['/nget/', 'search'],
    ['/nget/booking/train-list', 'trainList'],
    ['/nget/booking/psgninput', 'passenger'],
    ['/nget/booking/reviewBooking', 'review'],
    ['/nget/payment/bkgPaymentOptions', 'payment'],
    ['/nget/booking/payment-confirmation', 'confirmation'],
    ['/nget/booking/jp-booking-confirm', 'confirmation'],
    ['/nget/profile/user-registration', 'unknown'],
    ['/eticketing/x', 'unknown'],
  ])('path %s → %s', (path, page) => {
    expect(pageFromPath(path)).toBe(page);
  });

  it('a hidden login dialog on the search page is a decoy → search', () => {
    mount(searchPage({ loginVisible: false }));
    expect(classifyPage(document, U('/nget/train-search'))).toBe('search');
  });

  it('a visible login dialog wins over the URL → login', () => {
    mount(searchPage({ loginVisible: true }));
    expect(classifyPage(document, U('/nget/train-search'))).toBe('login');
  });

  it('app-login without a username input is not login', () => {
    mount(`<app-login><div class="p-dialog">Loading…</div></app-login>${searchPage()}`);
    expect(classifyPage(document, U('/nget/train-search'))).toBe('search');
  });

  it.each([
    [trainListPage(), 'trainList'],
    [passengerPage(), 'passenger'],
    [reviewPage(), 'review'],
    [paymentPage(), 'payment'],
    [confirmationPage(), 'confirmation'],
  ])('falls back to anchor components when the path is unknown', (html, page) => {
    mount(html);
    expect(classifyPage(document, U('/nget/unknown-route'))).toBe(page);
  });

  it('logged-in detection from the header', () => {
    mount(searchPage());
    expect(detectLoggedIn(document)).toBe(false);
    mount(passengerPage());
    expect(detectLoggedIn(document)).toBe(true);
  });

  it.each([
    ['out', false],
    ['in', true],
    ['welcome', true],
    ['unknown', null],
  ] as const)('header %s ⇒ loggedIn %s', (header, want) => {
    mount(searchPage({ header }));
    expect(detectLoggedIn(document)).toBe(want);
  });

  it('only VISIBLE header signals count; the login dialog and page body are ignored', () => {
    // hidden Logout menu item + visible LOGIN ⇒ signed out
    mount(searchPage());
    document
      .querySelector('.h_container')!
      .insertAdjacentHTML('beforeend', '<ul hidden><li><a href="#">Logout</a></li></ul>');
    expect(detectLoggedIn(document)).toBe(false);
    // the login dialog's SIGN IN never counts; no header at all ⇒ unknown
    mount(searchPage({ header: 'unknown', loginVisible: true }));
    expect(detectLoggedIn(document)).toBeNull();
    mount('<main><a href="#">Logout</a></main>');
    expect(detectLoggedIn(document)).toBeNull();
    // "Welcome to IRCTC" is not a user name; aria-label Logout is
    mount('<app-header><span>Welcome to IRCTC</span><a href="#">LOGIN</a></app-header>');
    expect(detectLoggedIn(document)).toBe(false);
    mount('<app-header><a href="#" aria-label="Logout"><i class="fa fa-power-off"></i></a></app-header>');
    expect(detectLoggedIn(document)).toBe(true);
  });
});

describe('language detection', () => {
  it('"हिंदी" toggle on an English UI is not Hindi', () => {
    mount(searchPage());
    expect(document.body.textContent).toContain('हिंदी');
    expect(detectLanguage(document)).toBe('en');
  });
  it('html[lang=hi] or an "English" toggle means Hindi', () => {
    mount(searchPage());
    document.documentElement.setAttribute('lang', 'hi');
    expect(detectLanguage(document)).toBe('hi');
    document.documentElement.setAttribute('lang', 'en');
    document.querySelector('.language-toggle')!.textContent = 'English';
    expect(detectLanguage(document)).toBe('hi');
  });
});
