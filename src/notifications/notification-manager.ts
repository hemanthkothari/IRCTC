import type {
  NotificationType,
  NotificationAction,
  NotificationEntry,
  CaptchaType,
} from '../types/index';

export interface NotificationManager {
  showBanner(message: string, type: NotificationType, actions?: NotificationAction[]): void;
  showCaptchaAlert(captchaType: CaptchaType): void;
  dismissBanner(): void;
  getHistory(): NotificationEntry[];
  clearHistory(): void;
}

const BANNER_ID = 'irctc-ext-notification-banner';
const CAPTCHA_OVERLAY_ID = 'irctc-ext-captcha-overlay';

const TYPE_STYLES: Record<NotificationType, { bg: string; border: string; color: string }> = {
  info:    { bg: '#e3f2fd', border: '#1976d2', color: '#0d47a1' },
  warning: { bg: '#fff3e0', border: '#f57c00', color: '#e65100' },
  error:   { bg: '#ffebee', border: '#d32f2f', color: '#b71c1c' },
  success: { bg: '#e8f5e9', border: '#388e3c', color: '#1b5e20' },
};

export interface NotificationManagerDeps {
  document: Document;
  audioPlay?: () => void;
  focusTab?: () => void;
  getCurrentPage?: () => string;
}

export function createNotificationManager(deps: NotificationManagerDeps): NotificationManager {
  const doc = deps.document;
  const history: NotificationEntry[] = [];

  function getCurrentPage(): string {
    if (deps.getCurrentPage) return deps.getCurrentPage();
    try {
      return doc.location?.href ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }

  function addToHistory(message: string, type: NotificationType): void {
    history.push({
      timestamp: Date.now(),
      message,
      type,
      page: getCurrentPage(),
    });
  }

  function showBanner(
    message: string,
    type: NotificationType,
    actions?: NotificationAction[]
  ): void {
    // Remove existing banner first
    dismissBanner();

    const styles = TYPE_STYLES[type];
    const banner = doc.createElement('div');
    banner.id = BANNER_ID;
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'assertive');
    banner.setAttribute('aria-atomic', 'true');

    banner.style.cssText = [
      'position: fixed',
      'top: 0',
      'left: 0',
      'right: 0',
      'z-index: 2147483647',
      `background: ${styles.bg}`,
      `border-bottom: 3px solid ${styles.border}`,
      `color: ${styles.color}`,
      'padding: 12px 16px',
      'font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      'font-size: 14px',
      'display: flex',
      'align-items: center',
      'justify-content: space-between',
      'box-shadow: 0 2px 8px rgba(0,0,0,0.15)',
    ].join('; ');

    // Message text
    const msgSpan = doc.createElement('span');
    msgSpan.textContent = message;
    banner.appendChild(msgSpan);

    // Actions container
    if (actions && actions.length > 0) {
      const actionsDiv = doc.createElement('div');
      actionsDiv.style.cssText = 'display: flex; gap: 8px; margin-left: 16px;';
      for (const action of actions) {
        const btn = doc.createElement('button');
        btn.textContent = action.label;
        btn.style.cssText = [
          `background: ${styles.border}`,
          'color: white',
          'border: none',
          'padding: 4px 12px',
          'border-radius: 4px',
          'cursor: pointer',
          'font-size: 13px',
        ].join('; ');
        btn.addEventListener('click', action.callback);
        actionsDiv.appendChild(btn);
      }
      banner.appendChild(actionsDiv);
    }

    // Dismiss button
    const dismissBtn = doc.createElement('button');
    dismissBtn.textContent = '×';
    dismissBtn.setAttribute('aria-label', 'Dismiss notification');
    dismissBtn.style.cssText = [
      'background: none',
      'border: none',
      `color: ${styles.color}`,
      'font-size: 20px',
      'cursor: pointer',
      'margin-left: 12px',
      'padding: 0 4px',
      'line-height: 1',
    ].join('; ');
    dismissBtn.addEventListener('click', () => dismissBanner());
    banner.appendChild(dismissBtn);

    doc.body.appendChild(banner);
    addToHistory(message, type);
  }

  function showCaptchaAlert(captchaType: CaptchaType): void {
    // Remove existing overlay
    const existing = doc.getElementById(CAPTCHA_OVERLAY_ID);
    if (existing) existing.remove();

    const overlay = doc.createElement('div');
    overlay.id = CAPTCHA_OVERLAY_ID;
    overlay.setAttribute('role', 'alert');
    overlay.setAttribute('aria-live', 'assertive');

    overlay.style.cssText = [
      'position: fixed',
      'top: 0',
      'left: 0',
      'right: 0',
      'bottom: 0',
      'z-index: 2147483647',
      'background: rgba(0, 0, 0, 0.7)',
      'display: flex',
      'align-items: center',
      'justify-content: center',
      'animation: irctc-ext-pulse 1s ease-in-out infinite',
    ].join('; ');

    // Inject keyframes if not already present
    if (!doc.getElementById('irctc-ext-captcha-keyframes')) {
      const style = doc.createElement('style');
      style.id = 'irctc-ext-captcha-keyframes';
      style.textContent = `
        @keyframes irctc-ext-pulse {
          0%, 100% { background: rgba(0, 0, 0, 0.7); }
          50% { background: rgba(0, 0, 0, 0.5); }
        }
      `;
      doc.head.appendChild(style);
    }

    const alertBox = doc.createElement('div');
    alertBox.style.cssText = [
      'background: #fff3e0',
      'border: 3px solid #f57c00',
      'border-radius: 12px',
      'padding: 32px 48px',
      'text-align: center',
      'max-width: 400px',
      'box-shadow: 0 8px 32px rgba(0,0,0,0.3)',
    ].join('; ');

    const title = doc.createElement('h2');
    title.textContent = '⚠️ Captcha Detected!';
    title.style.cssText = 'margin: 0 0 12px; color: #e65100; font-size: 22px;';

    const desc = doc.createElement('p');
    desc.textContent = `A ${captchaType} captcha requires your attention. Please solve it to continue.`;
    desc.style.cssText = 'margin: 0 0 20px; color: #333; font-size: 15px;';

    const closeBtn = doc.createElement('button');
    closeBtn.textContent = 'I\'ll solve it';
    closeBtn.style.cssText = [
      'background: #f57c00',
      'color: white',
      'border: none',
      'padding: 10px 24px',
      'border-radius: 6px',
      'cursor: pointer',
      'font-size: 15px',
    ].join('; ');
    closeBtn.addEventListener('click', () => overlay.remove());

    alertBox.appendChild(title);
    alertBox.appendChild(desc);
    alertBox.appendChild(closeBtn);
    overlay.appendChild(alertBox);
    doc.body.appendChild(overlay);

    // Audio notification
    if (deps.audioPlay) {
      deps.audioPlay();
    }

    // Focus tab
    if (deps.focusTab) {
      deps.focusTab();
    }

    addToHistory(`Captcha detected: ${captchaType}`, 'warning');
  }

  function dismissBanner(): void {
    const banner = doc.getElementById(BANNER_ID);
    if (banner) {
      banner.remove();
    }
  }

  function getHistory(): NotificationEntry[] {
    return [...history];
  }

  function clearHistory(): void {
    history.length = 0;
  }

  return { showBanner, showCaptchaAlert, dismissBanner, getHistory, clearHistory };
}
