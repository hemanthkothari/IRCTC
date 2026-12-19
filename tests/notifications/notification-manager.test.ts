import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createNotificationManager,
  type NotificationManager,
  type NotificationManagerDeps,
} from '../../src/notifications/notification-manager';

describe('NotificationManager', () => {
  let manager: NotificationManager;
  let audioPlay: ReturnType<typeof vi.fn>;
  let focusTab: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // Reset DOM
    document.body.innerHTML = '';
    document.head.innerHTML = '';

    audioPlay = vi.fn();
    focusTab = vi.fn();

    const deps: NotificationManagerDeps = {
      document,
      audioPlay,
      focusTab,
      getCurrentPage: () => 'https://www.irctc.co.in/nget/train-search',
    };

    manager = createNotificationManager(deps);
  });

  describe('showBanner', () => {
    it('creates an ARIA live region element in the DOM', () => {
      manager.showBanner('Booking confirmed!', 'success');

      const banner = document.getElementById('irctc-ext-notification-banner');
      expect(banner).not.toBeNull();
      expect(banner!.getAttribute('role')).toBe('alert');
      expect(banner!.getAttribute('aria-live')).toBe('assertive');
      expect(banner!.getAttribute('aria-atomic')).toBe('true');
    });

    it('displays the message text', () => {
      manager.showBanner('PNR: ABC123', 'info');

      const banner = document.getElementById('irctc-ext-notification-banner');
      expect(banner!.textContent).toContain('PNR: ABC123');
    });

    it('applies type-based styling for each notification type', () => {
      manager.showBanner('Error occurred', 'error');
      const banner = document.getElementById('irctc-ext-notification-banner');
      expect(banner!.style.background).toBeTruthy();
      expect(banner!.style.position).toBe('fixed');
    });

    it('replaces existing banner when showing a new one', () => {
      manager.showBanner('First', 'info');
      manager.showBanner('Second', 'warning');

      const banners = document.querySelectorAll('#irctc-ext-notification-banner');
      expect(banners.length).toBe(1);
      expect(banners[0].textContent).toContain('Second');
    });

    it('renders action buttons when provided', () => {
      const callback = vi.fn();
      manager.showBanner('Retry?', 'error', [{ label: 'Retry', callback }]);

      const banner = document.getElementById('irctc-ext-notification-banner');
      const buttons = banner!.querySelectorAll('button');
      // One action button + dismiss button
      expect(buttons.length).toBe(2);
      expect(buttons[0].textContent).toBe('Retry');
    });

    it('includes a dismiss button', () => {
      manager.showBanner('Test', 'info');

      const banner = document.getElementById('irctc-ext-notification-banner');
      const dismissBtn = banner!.querySelector('button[aria-label="Dismiss notification"]');
      expect(dismissBtn).not.toBeNull();
    });

    it('adds entry to notification history', () => {
      manager.showBanner('Test message', 'info');

      const history = manager.getHistory();
      expect(history.length).toBe(1);
      expect(history[0].message).toBe('Test message');
      expect(history[0].type).toBe('info');
      expect(history[0].page).toBe('https://www.irctc.co.in/nget/train-search');
      expect(history[0].timestamp).toBeGreaterThan(0);
    });
  });

  describe('showCaptchaAlert', () => {
    it('creates an overlay element in the DOM', () => {
      manager.showCaptchaAlert('image');

      const overlay = document.getElementById('irctc-ext-captcha-overlay');
      expect(overlay).not.toBeNull();
      expect(overlay!.getAttribute('role')).toBe('alert');
      expect(overlay!.getAttribute('aria-live')).toBe('assertive');
    });

    it('displays captcha type in the alert message', () => {
      manager.showCaptchaAlert('text');

      const overlay = document.getElementById('irctc-ext-captcha-overlay');
      expect(overlay!.textContent).toContain('text captcha');
    });

    it('plays audio notification', () => {
      manager.showCaptchaAlert('image');
      expect(audioPlay).toHaveBeenCalledTimes(1);
    });

    it('focuses the browser tab', () => {
      manager.showCaptchaAlert('image');
      expect(focusTab).toHaveBeenCalledTimes(1);
    });

    it('injects pulsing animation keyframes', () => {
      manager.showCaptchaAlert('image');

      const styleEl = document.getElementById('irctc-ext-captcha-keyframes');
      expect(styleEl).not.toBeNull();
      expect(styleEl!.textContent).toContain('irctc-ext-pulse');
    });

    it('replaces existing overlay when called again', () => {
      manager.showCaptchaAlert('image');
      manager.showCaptchaAlert('text');

      const overlays = document.querySelectorAll('#irctc-ext-captcha-overlay');
      expect(overlays.length).toBe(1);
    });

    it('adds entry to notification history', () => {
      manager.showCaptchaAlert('image');

      const history = manager.getHistory();
      expect(history.length).toBe(1);
      expect(history[0].message).toContain('Captcha detected: image');
      expect(history[0].type).toBe('warning');
    });

    it('overlay can be dismissed via close button', () => {
      manager.showCaptchaAlert('image');

      const overlay = document.getElementById('irctc-ext-captcha-overlay');
      const closeBtn = overlay!.querySelector('button');
      expect(closeBtn).not.toBeNull();

      closeBtn!.click();
      expect(document.getElementById('irctc-ext-captcha-overlay')).toBeNull();
    });
  });

  describe('dismissBanner', () => {
    it('removes the banner element from the DOM', () => {
      manager.showBanner('Test', 'info');
      expect(document.getElementById('irctc-ext-notification-banner')).not.toBeNull();

      manager.dismissBanner();
      expect(document.getElementById('irctc-ext-notification-banner')).toBeNull();
    });

    it('is a no-op when no banner exists', () => {
      // Should not throw
      manager.dismissBanner();
      expect(document.getElementById('irctc-ext-notification-banner')).toBeNull();
    });
  });

  describe('notification history', () => {
    it('stores multiple entries in order', () => {
      manager.showBanner('First', 'info');
      manager.showBanner('Second', 'warning');
      manager.showBanner('Third', 'error');

      const history = manager.getHistory();
      expect(history.length).toBe(3);
      expect(history[0].message).toBe('First');
      expect(history[1].message).toBe('Second');
      expect(history[2].message).toBe('Third');
    });

    it('returns a copy of history (not a reference)', () => {
      manager.showBanner('Test', 'info');
      const h1 = manager.getHistory();
      const h2 = manager.getHistory();
      expect(h1).not.toBe(h2);
      expect(h1).toEqual(h2);
    });

    it('clearHistory removes all entries', () => {
      manager.showBanner('A', 'info');
      manager.showBanner('B', 'warning');
      expect(manager.getHistory().length).toBe(2);

      manager.clearHistory();
      expect(manager.getHistory().length).toBe(0);
    });

    it('includes captcha alerts in history', () => {
      manager.showBanner('Banner', 'info');
      manager.showCaptchaAlert('text');

      const history = manager.getHistory();
      expect(history.length).toBe(2);
      expect(history[1].message).toContain('Captcha detected');
    });
  });
});
