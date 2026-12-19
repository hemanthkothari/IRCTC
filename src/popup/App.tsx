import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import type { ExtensionSettings } from '../types';
import { messaging } from './messaging';
import { SetupWizard } from './pages/SetupWizard';
import { UnlockScreen } from './pages/UnlockScreen';
import { ProfileList } from './pages/ProfileList';
import { ProfileEditor } from './pages/ProfileEditor';
import { Settings } from './pages/Settings';
import { TatkalMode } from './pages/TatkalMode';
import { NotificationHistory } from './pages/NotificationHistory';
import { ExportImport } from './pages/ExportImport';

export type Page =
  | 'setup'
  | 'unlock'
  | 'profiles'
  | 'profile-editor'
  | 'settings'
  | 'tatkal'
  | 'notifications'
  | 'export-import';

export interface AppState {
  page: Page;
  editProfileId: string | null;
  settings: ExtensionSettings | null;
  isFirstInstall: boolean;
  isLocked: boolean;
}

const DEFAULT_SETTINGS: ExtensionSettings = {
  encryptionEnabled: false,
  autoFillSearch: true,
  autoFillPassenger: true,
  autoFillPayment: true,
  notificationsEnabled: true,
  captchaAudioEnabled: true,
  debugLoggingEnabled: false,
  trainHighlighting: true,
  typingSpeedPreset: 'medium',
  interactionDelay: { keystrokeMin: 80, keystrokeMax: 180, fieldMin: 400, fieldMax: 800 },
  tatkalMode: { enabled: false, quotaType: 'Tatkal', classType: 'AC' },
};

export function App() {
  const [state, setState] = useState<AppState>({
    page: 'profiles',
    editProfileId: null,
    settings: null,
    isFirstInstall: false,
    isLocked: false,
  });

  useEffect(() => {
    initApp();
  }, []);

  async function initApp() {
    const settingsRes = await messaging.getSettings();
    const settings: ExtensionSettings =
      settingsRes.success && settingsRes.data
        ? (settingsRes.data as ExtensionSettings)
        : DEFAULT_SETTINGS;

    // Check if any profiles exist
    const storageRes = await messaging.checkStorage();
    const hasProfiles = storageRes.success && storageRes.data;

    let page: Page = 'profiles';
    let isFirstInstall = false;
    let isLocked = false;

    if (!hasProfiles) {
      page = 'setup';
      isFirstInstall = true;
    } else if (settings.encryptionEnabled) {
      // Check if key is available (not locked)
      const profileRes = await messaging.getSettings();
      if (!profileRes.success && profileRes.error?.includes('locked')) {
        page = 'unlock';
        isLocked = true;
      }
    }

    setState({ page, editProfileId: null, settings, isFirstInstall, isLocked });
  }

  const navigate = useCallback((page: Page, editProfileId: string | null = null) => {
    setState((prev) => ({ ...prev, page, editProfileId }));
  }, []);

  const updateSettings = useCallback((settings: ExtensionSettings) => {
    setState((prev) => ({ ...prev, settings }));
  }, []);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Global keyboard shortcuts
    if (e.key === 'Escape') {
      // Navigate back to profile list from sub-pages
      if (state.page !== 'profiles' && state.page !== 'setup' && state.page !== 'unlock') {
        navigate('profiles');
      }
    }
  }, [state.page, navigate]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const renderPage = () => {
    switch (state.page) {
      case 'setup':
        return (
          <SetupWizard
            settings={state.settings ?? DEFAULT_SETTINGS}
            onComplete={() => navigate('profiles')}
          />
        );
      case 'unlock':
        return (
          <UnlockScreen onUnlocked={() => navigate('profiles')} />
        );
      case 'profiles':
        return (
          <ProfileList
            onEdit={(id) => navigate('profile-editor', id)}
            onCreate={() => navigate('profile-editor')}
            onSettings={() => navigate('settings')}
            onTatkal={() => navigate('tatkal')}
            onNotifications={() => navigate('notifications')}
            onExportImport={() => navigate('export-import')}
          />
        );
      case 'profile-editor':
        return (
          <ProfileEditor
            profileId={state.editProfileId}
            onSave={() => navigate('profiles')}
            onCancel={() => navigate('profiles')}
          />
        );
      case 'settings':
        return (
          <Settings
            settings={state.settings ?? DEFAULT_SETTINGS}
            onSettingsChange={updateSettings}
            onBack={() => navigate('profiles')}
          />
        );
      case 'tatkal':
        return (
          <TatkalMode
            settings={state.settings ?? DEFAULT_SETTINGS}
            onSettingsChange={updateSettings}
            onBack={() => navigate('profiles')}
          />
        );
      case 'notifications':
        return (
          <NotificationHistory onBack={() => navigate('profiles')} />
        );
      case 'export-import':
        return (
          <ExportImport onBack={() => navigate('profiles')} />
        );
      default:
        return <ProfileList
          onEdit={(id) => navigate('profile-editor', id)}
          onCreate={() => navigate('profile-editor')}
          onSettings={() => navigate('settings')}
          onTatkal={() => navigate('tatkal')}
          onNotifications={() => navigate('notifications')}
          onExportImport={() => navigate('export-import')}
        />;
    }
  };

  return (
    <div
      role="application"
      aria-label="IRCTC Booking Assistant"
      style={{ width: '380px', minHeight: '500px', fontFamily: 'system-ui, sans-serif', padding: '12px' }}
    >
      <div style={{ marginBottom: '8px', borderBottom: '1px solid #e0e0e0', paddingBottom: '6px' }}>
        <ISTClock />
        {state.settings && !state.settings.encryptionEnabled && state.page !== 'setup' && (
          <div role="status" aria-label="Encryption disabled warning" style={{ padding: '3px', background: '#fff3cd', color: '#856404', borderRadius: '3px', fontSize: '10px', textAlign: 'center', marginTop: '4px' }}>
            ⚠ Encryption is disabled — data stored in plaintext
          </div>
        )}
      </div>
      {state.page !== 'setup' && state.page !== 'unlock' && (
        <nav role="navigation" aria-label="Main navigation" style={{ marginBottom: '12px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          <button
            type="button"
            aria-label="Profiles"
            aria-current={state.page === 'profiles' ? 'page' : undefined}
            onClick={() => navigate('profiles')}
            style={navBtnStyle(state.page === 'profiles')}
          >
            Profiles
          </button>
          <button
            type="button"
            aria-label="Settings"
            aria-current={state.page === 'settings' ? 'page' : undefined}
            onClick={() => navigate('settings')}
            style={navBtnStyle(state.page === 'settings')}
          >
            Settings
          </button>
          <button
            type="button"
            aria-label="Tatkal Mode"
            aria-current={state.page === 'tatkal' ? 'page' : undefined}
            onClick={() => navigate('tatkal')}
            style={navBtnStyle(state.page === 'tatkal')}
          >
            Tatkal
          </button>
          <button
            type="button"
            aria-label="Notification History"
            aria-current={state.page === 'notifications' ? 'page' : undefined}
            onClick={() => navigate('notifications')}
            style={navBtnStyle(state.page === 'notifications')}
          >
            History
          </button>
          <button
            type="button"
            aria-label="Export and Import"
            aria-current={state.page === 'export-import' ? 'page' : undefined}
            onClick={() => navigate('export-import')}
            style={navBtnStyle(state.page === 'export-import')}
          >
            Export
          </button>
        </nav>
      )}
      <main role="main" aria-live="polite">
        {renderPage()}
      </main>
    </div>
  );
}

function ISTClock() {
  const [time, setTime] = useState('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    function updateTime() {
      const now = new Date();
      const istOffset = 5.5 * 60 * 60 * 1000;
      const ist = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60 * 1000);
      const day = ist.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
      const clock = ist.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
      setTime(`${day}  •  ${clock} IST`);
    }
    updateTime();
    timerRef.current = setInterval(updateTime, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  return (
    <div
      role="status"
      aria-label="Current date and time in IST"
      style={{
        textAlign: 'center',
        padding: '6px 0',
        marginBottom: '0',
        fontSize: '15px',
        color: '#1a73e8',
        fontWeight: '600',
        letterSpacing: '0.3px',
      }}
    >
      🕐 {time}
    </div>
  );
}

function navBtnStyle(active: boolean): Record<string, string> {
  return {
    padding: '6px 10px',
    border: active ? '2px solid #1a73e8' : '1px solid #ccc',
    borderRadius: '4px',
    background: active ? '#e8f0fe' : '#fff',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: active ? '600' : '400',
    outline: 'none',
  };
}
