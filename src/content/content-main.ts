// ============================================================
// Content Main — Content Script Orchestrator
// Detects NGET → acquires lock → fetches profile/settings →
// starts smart handler. All page-specific logic lives in
// smart-handler.ts.
// Requirements: 2.1, 7.2-7.4, 7.9, 7.10, 8.1-8.3, 8.5-8.7,
//   10.1-10.7, 12.7, 12.8, 18.1-18.5, 19.1-19.4
// ============================================================

import type {
  BookingProfile,
  AutoFillSettings,
  ExtensionSettings,
  PageType,
  CaptchaType,
  FillResult,
  NotificationType,
  NotificationAction,
} from '../types/index';
import { createSmartHandler } from './smart-handler';

// --- Dependency interfaces for testability ---

export interface PageDetectorDeps {
  isNGETUI(): boolean;
  detectLanguage(): 'en' | 'hi' | 'other';
  getPageType(): PageType;
  observeCaptcha(callback: (type: CaptchaType) => void): { disconnect(): void };
}

export interface TabLockManagerDeps {
  acquireLock(): Promise<boolean>;
  releaseLock(): void;
  isLockHeld(): boolean;
  transferLock(toTabId: number): Promise<void>;
  onLockLost(callback: () => void): void;
  onLockAvailable(callback: () => void): void;
  destroy(): void;
}

export interface AutoFillEngineDeps {
  fillLoginUsername(username: string, password?: string): Promise<FillResult>;
  fillSearchForm(profile: BookingProfile, settings: AutoFillSettings): Promise<FillResult>;
  fillPassengerForm(profile: BookingProfile, settings: AutoFillSettings): Promise<FillResult>;
  selectPaymentMethod(method: string): Promise<FillResult>;
}

export interface NotificationManagerDeps {
  showBanner(message: string, type: NotificationType, actions?: NotificationAction[]): void;
  showCaptchaAlert(captchaType: CaptchaType): void;
  dismissBanner(): void;
}

export interface RetryHandlerDeps {
  executeWithRetry<T>(
    action: () => Promise<T>,
    options?: { maxRetries?: number; delayMs?: number; actionKey?: string },
  ): Promise<{ success: boolean; data?: T; attempts: number; lastError?: Error }>;
  isTransientError(error: Error): boolean;
  resetRetryState(actionKey: string): void;
}

export interface DebugLoggerDeps {
  log(entry: {
    actionType: string;
    targetPage: string;
    outcome: string;
    details: string;
    durationMs?: number;
  }): void;
}

export interface TrainHighlighterDeps {
  highlightPreferredTrains(
    preferredTrains: string[],
    settings: { trainHighlighting: boolean },
    notifications: { showBanner(msg: string, type: string): void },
    preferredClass?: string,
    doc?: Document,
  ): void;
}

export interface MessagingDeps {
  sendMessage(message: { type: string; payload?: unknown }): Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
  }>;
  onMessage(callback: (message: unknown, sender: unknown, sendResponse: (r: unknown) => void) => void): void;
}

export interface ContentMainDeps {
  pageDetector: PageDetectorDeps;
  tabLock: TabLockManagerDeps;
  autoFill: AutoFillEngineDeps;
  notifications: NotificationManagerDeps;
  retryHandler: RetryHandlerDeps;
  logger: DebugLoggerDeps;
  trainHighlighter: TrainHighlighterDeps;
  messaging: MessagingDeps;
  document: Document;
}

export interface ContentMain {
  initialize(): Promise<void>;
  destroy(): void;
}

// --- Factory function ---

export function createContentMain(deps: ContentMainDeps): ContentMain {
  let captchaObserver: { disconnect(): void } | null = null;
  let smartHandler: { destroy(): void } | null = null;
  let destroyed = false;

  // --- Helper: get settings from service worker ---
  async function getSettings(): Promise<ExtensionSettings | null> {
    try {
      const response = await deps.messaging.sendMessage({ type: 'GET_SETTINGS' });
      if (response.success && response.data) {
        return response.data as ExtensionSettings;
      }
    } catch {
      deps.logger.log({
        actionType: 'error',
        targetPage: 'content-main',
        outcome: 'failure',
        details: 'Failed to fetch settings from service worker',
      });
    }
    return null;
  }

  // --- Helper: get default profile from service worker ---
  async function getDefaultProfile(): Promise<BookingProfile | null> {
    try {
      const response = await deps.messaging.sendMessage({ type: 'GET_DEFAULT_PROFILE' });
      if (response.success && response.data) {
        return response.data as BookingProfile;
      }
    } catch {
      deps.logger.log({
        actionType: 'error',
        targetPage: 'content-main',
        outcome: 'failure',
        details: 'Failed to fetch default profile from service worker',
      });
    }
    return null;
  }

  // --- Helper: build AutoFillSettings from ExtensionSettings ---
  function buildAutoFillSettings(settings: ExtensionSettings, profile?: BookingProfile): AutoFillSettings {
    const isTatkal = profile?.journey.preferredQuota === 'Tatkal' || profile?.journey.preferredQuota === 'Premium Tatkal' || settings.tatkalMode?.enabled;
    return {
      keystrokeDelayMin: settings.interactionDelay?.keystrokeMin ?? 80,
      keystrokeDelayMax: settings.interactionDelay?.keystrokeMax ?? 180,
      fieldDelayMin: settings.interactionDelay?.fieldMin ?? 400,
      fieldDelayMax: settings.interactionDelay?.fieldMax ?? 800,
      typingSpeedPreset: settings.typingSpeedPreset ?? 'medium',
      tatkalMode: isTatkal,
      autocompleteTimeout: 3000,
    };
  }

  // --- Helper: merge profile with global defaults from settings ---
  function mergeWithGlobals(profile: BookingProfile, settings: ExtensionSettings): BookingProfile {
    return {
      ...profile,
      contact: {
        mobile: profile.contact.mobile || settings.globalMobile || '',
        email: profile.contact.email || settings.globalEmail || '',
      },
      payment: {
        method: profile.payment.method || settings.globalPaymentMethod || 'UPI',
      },
      bookingOptions: {
        autoUpgradation: profile.bookingOptions?.autoUpgradation ?? settings.globalAutoUpgradation ?? true,
        confirmBerthsOnly: profile.bookingOptions?.confirmBerthsOnly ?? settings.globalConfirmBerthsOnly ?? false,
      },
    };
  }

  // --- Manual trigger handler (from popup) — delegates to smart handler ---
  function setupMessageListener(
    profile: BookingProfile,
    settings: ExtensionSettings,
    autoFillSettings: AutoFillSettings,
  ): void {
    deps.messaging.onMessage((message: unknown) => {
      const msg = message as { type?: string; payload?: unknown };
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'TRIGGER_AUTOFILL') {
        // Destroy and recreate smart handler to re-scan the page
        if (smartHandler) smartHandler.destroy();
        smartHandler = createSmartHandler(
          { document: deps.document, autoFill: deps.autoFill, logger: deps.logger, notifications: deps.notifications },
          { profile, settings, autoFillSettings },
        );
      }

      if (msg.type === 'TRANSFER_SESSION') {
        deps.tabLock.acquireLock().then((acquired) => {
          if (acquired) {
            deps.notifications.dismissBanner();
            // Restart smart handler on the new tab
            if (smartHandler) smartHandler.destroy();
            smartHandler = createSmartHandler(
              { document: deps.document, autoFill: deps.autoFill, logger: deps.logger, notifications: deps.notifications },
              { profile, settings, autoFillSettings },
            );
          }
        });
      }
    });
  }

  // --- Initialize (Req 19.1-19.4, 18.1-18.5, 10.5-10.7) ---
  async function initialize(): Promise<void> {
    if (destroyed) return;

    // Step 1: Detect NGET UI (Req 19.2, 19.3)
    if (!deps.pageDetector.isNGETUI()) {
      deps.notifications.showBanner(
        'This extension supports only the new IRCTC website (NGET). Please visit https://www.irctc.co.in/nget/train-search',
        'warning',
      );
      deps.logger.log({
        actionType: 'dom_detection',
        targetPage: 'unknown',
        outcome: 'failure',
        details: 'Non-NGET UI detected. Aborting content script initialization.',
      });
      return;
    }

    // Step 2: Detect language (Req 19.4)
    const language = deps.pageDetector.detectLanguage();
    if (language !== 'en') {
      deps.notifications.showBanner(
        'For reliable auto-fill, please switch the IRCTC website to English.',
        'warning',
      );
      deps.logger.log({
        actionType: 'dom_detection',
        targetPage: 'content-main',
        outcome: 'success',
        details: `Non-English language detected: ${language}`,
      });
    }

    // Step 3: Acquire tab lock (Req 18.1-18.5)
    const lockAcquired = await deps.tabLock.acquireLock();
    if (!lockAcquired) {
      deps.notifications.showBanner(
        'The IRCTC extension is active in another tab.',
        'info',
        [{
          label: 'Transfer Session Here',
          callback: () => {
            deps.messaging.sendMessage({ type: 'TRANSFER_SESSION' });
          },
        }],
      );
      deps.logger.log({
        actionType: 'lock',
        targetPage: 'content-main',
        outcome: 'failure',
        details: 'Tab lock acquisition failed — another tab holds the lock.',
      });

      deps.tabLock.onLockAvailable(() => {
        deps.notifications.dismissBanner();
        initialize();
      });
      return;
    }

    // Handle lock lost
    deps.tabLock.onLockLost(() => {
      deps.notifications.showBanner(
        'Extension session was transferred to another tab.',
        'info',
      );
      deps.logger.log({
        actionType: 'lock',
        targetPage: 'content-main',
        outcome: 'failure',
        details: 'Tab lock lost — session transferred.',
      });
    });

    // Step 4: Detect page type for logging
    const pageType = deps.pageDetector.getPageType();

    deps.logger.log({
      actionType: 'dom_detection',
      targetPage: pageType,
      outcome: 'success',
      details: `Page type detected: ${pageType}`,
    });

    // Log DOM structure for debugging
    if (pageType === 'search' || pageType === 'passenger') {
      const inputs = deps.document.querySelectorAll('input, select, p-dropdown, p-autocomplete, p-calendar, textarea');
      const summary = Array.from(inputs).slice(0, 40).map((el) => {
        const tag = el.tagName.toLowerCase();
        const id = el.getAttribute('id') ?? '';
        const fc = el.getAttribute('formcontrolname') ?? '';
        const ph = el.getAttribute('placeholder') ?? '';
        const al = el.getAttribute('aria-label') ?? '';
        const type = el.getAttribute('type') ?? '';
        const name = el.getAttribute('name') ?? '';
        return `<${tag} id="${id}" fc="${fc}" name="${name}" type="${type}" ph="${ph}" al="${al}">`;
      }).join('\n');
      deps.logger.log({
        actionType: 'dom_detection',
        targetPage: pageType,
        outcome: 'success',
        details: `[DOM Dump] Found ${inputs.length} form elements:\n${summary}`,
      });
    }

    // Step 5: Start captcha MutationObserver (Req 10.1-10.3, 10.5, 10.6)
    captchaObserver = deps.pageDetector.observeCaptcha((captchaType: CaptchaType) => {
      deps.notifications.showCaptchaAlert(captchaType);
      deps.logger.log({
        actionType: 'notification',
        targetPage: pageType,
        outcome: 'success',
        details: `Captcha detected: ${captchaType}`,
      });
    });

    // Step 6: Fetch settings and profile
    const settings = await getSettings();
    if (!settings) {
      deps.logger.log({
        actionType: 'error',
        targetPage: pageType,
        outcome: 'failure',
        details: 'Could not load extension settings',
      });
      return;
    }

    const profile = await getDefaultProfile();
    if (!profile) {
      deps.logger.log({
        actionType: 'error',
        targetPage: pageType,
        outcome: 'failure',
        details: 'No default profile found',
      });
      return;
    }

    const autoFillSettings = buildAutoFillSettings(settings, profile);
    const mergedProfile = mergeWithGlobals(profile, settings);

    // Step 7: Start smart handler (handles all page-specific logic)
    // Skip if profile has auto-fill disabled
    if (mergedProfile.autoFillEnabled === false) {
      deps.logger.log({
        actionType: 'autofill',
        targetPage: pageType,
        outcome: 'success',
        details: 'Auto-fill skipped — disabled for this profile',
      });
    } else {
      smartHandler = createSmartHandler(
        { document: deps.document, autoFill: deps.autoFill, logger: deps.logger, notifications: deps.notifications },
        { profile: mergedProfile, settings, autoFillSettings },
      );
    }

    // Step 8: Listen for manual trigger messages from popup (Req 5.8)
    setupMessageListener(mergedProfile, settings, autoFillSettings);
  }

  // --- Destroy (Req 18.2) ---
  function destroy(): void {
    destroyed = true;

    // Release tab lock
    deps.tabLock.releaseLock();

    // Disconnect captcha observer
    if (captchaObserver) {
      captchaObserver.disconnect();
      captchaObserver = null;
    }

    // Stop smart handler
    if (smartHandler) {
      smartHandler.destroy();
      smartHandler = null;
    }

    deps.logger.log({
      actionType: 'lock',
      targetPage: 'content-main',
      outcome: 'success',
      details: 'Content script destroyed — lock released, observers disconnected.',
    });
  }

  return { initialize, destroy };
}
