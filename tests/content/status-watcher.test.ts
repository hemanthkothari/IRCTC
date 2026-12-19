import { describe, it, expect, afterEach, vi } from 'vitest';
import { captchaVisible, createStatusWatcher, readPnr, scanMessages } from '../../src/content/status-watcher';
import { createOverlay } from '../../src/content/ui/overlay';
import { confirmationPage, mount, reviewPage, searchPage } from '../fixtures/nget/pages';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const tick = (ms = 300) => new Promise((r) => setTimeout(r, ms));

describe('status watcher', () => {
  it('captcha toast is edge-triggered: one overlay insertion under continuous mutations, no loop', async () => {
    mount(searchPage({ loginVisible: true }));
    const overlay = createOverlay(document);
    let changes = 0;
    const w = createStatusWatcher(
      document,
      {
        onCaptchaChange(v) {
          changes++;
          if (v) overlay.toast('captcha', 'Captcha shown — solve it yourself', 'warning');
          else overlay.dismiss('captcha');
        },
        onMessage() {},
      },
      20,
    );
    w.check();
    expect(overlay.insertions).toBe(1);
    // the page keeps mutating (e.g. a captcha refresh re-renders the image)
    for (let i = 0; i < 20; i++) {
      document.querySelector('.captcha-img')!.setAttribute('src', `data:image/png;base64,${i}`);
      document.body.appendChild(document.createElement('span'));
      await tick(5);
    }
    await tick(60);
    expect(changes).toBe(1);
    expect(overlay.insertions).toBe(1);
    expect(overlay.root!.querySelectorAll('.toast').length).toBe(1);
    // captcha input is untouched
    expect((document.getElementById('captcha') as HTMLInputElement).value).toBe('');
    // captcha goes away → toast dismissed; comes back → one new toast, still one host insertion
    (document.querySelector('app-login .p-dialog') as HTMLElement).style.display = 'none';
    await tick(60);
    expect(overlay.hasToast('captcha')).toBe(false);
    (document.querySelector('app-login .p-dialog') as HTMLElement).style.display = '';
    await tick(60);
    expect(changes).toBe(3);
    expect(overlay.insertions).toBe(1);
    w.dispose();
    overlay.destroy();
  });

  it('error/session detection is scoped to toast/alert containers', () => {
    mount(`${searchPage()}<div class="faq">Q: What if my session expired? A: log in again.</div>`);
    expect(scanMessages(document)).toBeNull();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<p-toast><div class="p-toast-message">Your session has expired</div></p-toast>',
    );
    expect(scanMessages(document)).toBe('session');
  });

  it('reads the PNR on the confirmation page; captcha detection on review', () => {
    mount(confirmationPage('4521837690'));
    expect(readPnr(document)).toBe('4521837690');
    mount(reviewPage());
    expect(captchaVisible(document)).toBe(true);
  });
});
