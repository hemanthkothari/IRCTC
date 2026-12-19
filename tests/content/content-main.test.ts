import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createContentMain,
  type ContentMainDeps,
  type PageDetectorDeps,
  type TabLockManagerDeps,
  type AutoFillEngineDeps,
  type NotificationManagerDeps,
  type RetryHandlerDeps,
  type DebugLoggerDeps,
  type TrainHighlighterDeps,
  type MessagingDeps,
} from '../../src/content/content-main';

// --- Mock factory helpers ---

function createMockPageDetector(overrides: Partial<PageDetectorDeps> = {}): PageDetectorDeps {
  return {
    isNGETUI: vi.fn().mockReturnValue(true),
    detectLanguage: vi.fn().mockReturnValue('en'),
    getPageType: vi.fn().mockReturnValue('search' as const),
    observeCaptcha: vi.fn().mockReturnValue({ disconnect: vi.fn() }),
    ...overrides,
  };
}

function createMockTabLock(overrides: Partial<TabLockManagerDeps> = {}): TabLockManagerDeps {
  return {
    acquireLock: vi.fn().mockResolvedValue(true),
    releaseLock: vi.fn(),
    isLockHeld: vi.fn().mockReturnValue(true),
    transferLock: vi.fn().mockResolvedValue(undefined),
    onLockLost: vi.fn(),
    onLockAvailable: vi.fn(),
    destroy: vi.fn(),
    ...overrides,
  };
}

function createMockAutoFill(overrides: Partial<AutoFillEngineDeps> = {}): AutoFillEngineDeps {
  const defaultResult = { success: true, filledFields: [], skippedFields: [], durationMs: 100, warnings: [] };
  return {
    fillLoginUsername: vi.fn().mockResolvedValue(defaultResult),
    fillSearchForm: vi.fn().mockResolvedValue(defaultResult),
    fillPassengerForm: vi.fn().mockResolvedValue(defaultResult),
    selectPaymentMethod: vi.fn().mockResolvedValue(defaultResult),
    ...overrides,
  };
}

function createMockNotifications(overrides: Partial<NotificationManagerDeps> = {}): NotificationManagerDeps {
  return {
    showBanner: vi.fn(),
    showCaptchaAlert: vi.fn(),
    dismissBanner: vi.fn(),
    ...overrides,
  };
}

function createMockRetryHandler(overrides: Partial<RetryHandlerDeps> = {}): RetryHandlerDeps {
  return {
    executeWithRetry: vi.fn().mockImplementation(async (action) => {
      try {
        const data = await action();
        return { success: true, data, attempts: 1 };
      } catch (err) {
        return { success: false, attempts: 1, lastError: err };
      }
    }),
    isTransientError: vi.fn().mockReturnValue(false),
    resetRetryState: vi.fn(),
    ...overrides,
  };
}

function createMockLogger(): DebugLoggerDeps {
  return { log: vi.fn() };
}

function createMockTrainHighlighter(): TrainHighlighterDeps {
  return { highlightPreferredTrains: vi.fn() };
}


const DEFAULT_SETTINGS = {
  encryptionEnabled: false,
  autoFillSearch: true,
  autoFillPassenger: true,
  autoFillPayment: true,
  notificationsEnabled: true,
  captchaAudioEnabled: true,
  debugLoggingEnabled: false,
  trainHighlighting: true,
  typingSpeedPreset: 'medium' as const,
  interactionDelay: { keystrokeMin: 80, keystrokeMax: 180, fieldMin: 400, fieldMax: 800 },
  tatkalMode: { enabled: false, quotaType: 'Tatkal' as const, classType: 'AC' as const },
};

const DEFAULT_PROFILE = {
  id: 'profile-1',
  name: 'Test Profile',
  isDefault: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  passengers: [
    {
      name: 'John Doe',
      age: 30,
      gender: 'Male' as const,
      berthPreference: 'Lower' as const,
      foodChoice: 'Veg' as const,
      idProof: { type: 'Aadhaar' as const, number: '1234-5678-9012' },
    },
  ],
  journey: {
    sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
    destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
    preferredClass: '3A' as const,
    preferredQuota: 'General' as const,
  },
  preferredTrains: ['12952', '12301'],
  contact: { mobile: '9876543210', email: 'test@example.com' },
  payment: { method: 'UPI' as const },
  irctcUsername: 'testuser',
};

function createMockMessaging(
  settingsData = DEFAULT_SETTINGS,
  profileData = DEFAULT_PROFILE,
): MessagingDeps {
  return {
    sendMessage: vi.fn().mockImplementation(async (msg: { type: string }) => {
      if (msg.type === 'GET_SETTINGS') return { success: true, data: settingsData };
      if (msg.type === 'GET_DEFAULT_PROFILE') return { success: true, data: profileData };
      return { success: true };
    }),
    onMessage: vi.fn(),
  };
}

function createDeps(overrides: Partial<ContentMainDeps> = {}): ContentMainDeps {
  return {
    pageDetector: createMockPageDetector(),
    tabLock: createMockTabLock(),
    autoFill: createMockAutoFill(),
    notifications: createMockNotifications(),
    retryHandler: createMockRetryHandler(),
    logger: createMockLogger(),
    trainHighlighter: createMockTrainHighlighter(),
    messaging: createMockMessaging(),
    document: document,
    ...overrides,
  };
}

describe('ContentMain', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  describe('initialize — NGET UI detection (Req 19.2, 19.3)', () => {
    it('aborts if not NGET UI and shows warning with link', async () => {
      const pageDetector = createMockPageDetector({ isNGETUI: vi.fn().mockReturnValue(false) });
      const notifications = createMockNotifications();
      const deps = createDeps({ pageDetector, notifications });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(notifications.showBanner).toHaveBeenCalledWith(
        expect.stringContaining('NGET'),
        'warning',
      );
      expect(deps.tabLock.acquireLock).not.toHaveBeenCalled();
    });
  });

  describe('initialize — language detection (Req 19.4)', () => {
    it('warns if non-English language detected', async () => {
      const pageDetector = createMockPageDetector({ detectLanguage: vi.fn().mockReturnValue('hi') });
      const notifications = createMockNotifications();
      const deps = createDeps({ pageDetector, notifications });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(notifications.showBanner).toHaveBeenCalledWith(
        expect.stringContaining('English'),
        'warning',
      );
    });

    it('does not warn for English', async () => {
      const notifications = createMockNotifications();
      const deps = createDeps({ notifications });

      const cm = createContentMain(deps);
      await cm.initialize();

      const calls = (notifications.showBanner as ReturnType<typeof vi.fn>).mock.calls;
      const langWarning = calls.find((c: unknown[]) => (c[0] as string).includes('English'));
      expect(langWarning).toBeUndefined();
    });
  });

  describe('initialize — tab lock (Req 18.1-18.5)', () => {
    it('acquires tab lock and proceeds', async () => {
      const tabLock = createMockTabLock();
      const deps = createDeps({ tabLock });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(tabLock.acquireLock).toHaveBeenCalled();
    });

    it('shows notification with transfer button if lock fails', async () => {
      const tabLock = createMockTabLock({ acquireLock: vi.fn().mockResolvedValue(false) });
      const notifications = createMockNotifications();
      const deps = createDeps({ tabLock, notifications });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(notifications.showBanner).toHaveBeenCalledWith(
        expect.stringContaining('another tab'),
        'info',
        expect.arrayContaining([
          expect.objectContaining({ label: 'Transfer Session Here' }),
        ]),
      );
    });

    it('registers onLockAvailable callback when lock fails', async () => {
      const tabLock = createMockTabLock({ acquireLock: vi.fn().mockResolvedValue(false) });
      const deps = createDeps({ tabLock });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(tabLock.onLockAvailable).toHaveBeenCalled();
    });
  });

  describe('initialize — captcha observer (Req 10.1-10.7)', () => {
    it('starts captcha MutationObserver', async () => {
      const pageDetector = createMockPageDetector();
      const deps = createDeps({ pageDetector });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(pageDetector.observeCaptcha).toHaveBeenCalledWith(expect.any(Function));
    });

    it('shows captcha alert when captcha detected', async () => {
      let captchaCallback: ((type: 'image' | 'text') => void) | null = null;
      const pageDetector = createMockPageDetector({
        observeCaptcha: vi.fn().mockImplementation((cb) => {
          captchaCallback = cb;
          return { disconnect: vi.fn() };
        }),
      });
      const notifications = createMockNotifications();
      const deps = createDeps({ pageDetector, notifications });

      const cm = createContentMain(deps);
      await cm.initialize();

      captchaCallback!('image');

      expect(notifications.showCaptchaAlert).toHaveBeenCalledWith('image');
    });
  });

  describe('initialize — profile/settings fetch', () => {
    it('fetches settings and profile from service worker', async () => {
      const messaging = createMockMessaging();
      const deps = createDeps({ messaging });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_SETTINGS' });
      expect(messaging.sendMessage).toHaveBeenCalledWith({ type: 'GET_DEFAULT_PROFILE' });
    });

    it('logs error and returns if settings fetch fails', async () => {
      const messaging: MessagingDeps = {
        sendMessage: vi.fn().mockResolvedValue({ success: false }),
        onMessage: vi.fn(),
      };
      const logger = createMockLogger();
      const deps = createDeps({ messaging, logger });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({ details: expect.stringContaining('Could not load extension settings') }),
      );
    });

    it('logs error and returns if profile fetch fails', async () => {
      const messaging: MessagingDeps = {
        sendMessage: vi.fn().mockImplementation(async (msg: { type: string }) => {
          if (msg.type === 'GET_SETTINGS') return { success: true, data: DEFAULT_SETTINGS };
          return { success: false };
        }),
        onMessage: vi.fn(),
      };
      const logger = createMockLogger();
      const deps = createDeps({ messaging, logger });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({ details: expect.stringContaining('No default profile found') }),
      );
    });

    it('skips smart handler start if autoFillEnabled is false', async () => {
      const profileDisabled = { ...DEFAULT_PROFILE, autoFillEnabled: false };
      const messaging = createMockMessaging(DEFAULT_SETTINGS, profileDisabled);
      const logger = createMockLogger();
      const deps = createDeps({ messaging, logger });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(logger.log).toHaveBeenCalledWith(
        expect.objectContaining({ details: expect.stringContaining('Auto-fill skipped') }),
      );
    });
  });

  describe('initialize — message listener', () => {
    it('listens for TRIGGER_AUTOFILL messages', async () => {
      const messaging = createMockMessaging();
      const deps = createDeps({ messaging });

      const cm = createContentMain(deps);
      await cm.initialize();

      expect(messaging.onMessage).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  describe('destroy (Req 18.2)', () => {
    it('releases tab lock and disconnects observers', async () => {
      const tabLock = createMockTabLock();
      const disconnectFn = vi.fn();
      const pageDetector = createMockPageDetector({
        observeCaptcha: vi.fn().mockReturnValue({ disconnect: disconnectFn }),
      });
      const deps = createDeps({ tabLock, pageDetector });

      const cm = createContentMain(deps);
      await cm.initialize();
      cm.destroy();

      expect(tabLock.releaseLock).toHaveBeenCalled();
      expect(disconnectFn).toHaveBeenCalled();
    });

    it('prevents re-initialization after destroy', async () => {
      const deps = createDeps();
      const cm = createContentMain(deps);
      cm.destroy();
      await cm.initialize();

      expect(deps.pageDetector.isNGETUI).not.toHaveBeenCalled();
    });
  });
});
