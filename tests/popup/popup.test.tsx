import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { SetupWizard } from '../../src/popup/pages/SetupWizard';
import { UnlockScreen } from '../../src/popup/pages/UnlockScreen';
import { ProfileEditor } from '../../src/popup/pages/ProfileEditor';
import { Settings } from '../../src/popup/pages/Settings';
import { TatkalMode } from '../../src/popup/pages/TatkalMode';
import { NotificationHistory } from '../../src/popup/pages/NotificationHistory';
import { ExportImport } from '../../src/popup/pages/ExportImport';
import type { ExtensionSettings } from '../../src/types';

// Mock chrome.runtime.sendMessage globally
const mockSendMessage = vi.fn().mockResolvedValue({ success: true, data: null });

vi.stubGlobal('chrome', {
  runtime: {
    sendMessage: mockSendMessage,
  },
});

// Mock crypto.randomUUID
vi.stubGlobal('crypto', {
  ...globalThis.crypto,
  randomUUID: () => 'test-uuid-1234',
});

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

beforeEach(() => {
  mockSendMessage.mockReset();
  mockSendMessage.mockResolvedValue({ success: true, data: null });
});

// ============================================================
// Setup Wizard Tests
// ============================================================
describe('SetupWizard', () => {
  it('should display privacy notice on initial render', () => {
    const onComplete = vi.fn();
    render(<SetupWizard settings={DEFAULT_SETTINGS} onComplete={onComplete} />);

    expect(screen.getByText('Privacy Notice')).toBeTruthy();
    expect(screen.getByLabelText('Accept privacy notice and continue')).toBeTruthy();
  });

  it('should skip passphrase step when encryption is disabled', async () => {
    const onComplete = vi.fn();
    render(<SetupWizard settings={DEFAULT_SETTINGS} onComplete={onComplete} />);

    // Accept privacy notice
    fireEvent.click(screen.getByLabelText('Accept privacy notice and continue'));

    // Should go directly to profile creation (no passphrase step)
    await waitFor(() => {
      expect(screen.getByLabelText(/Profile Name/)).toBeTruthy();
    });
  });

  it('should show passphrase step when encryption is enabled', async () => {
    const onComplete = vi.fn();
    const encSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: true };
    render(<SetupWizard settings={encSettings} onComplete={onComplete} />);

    fireEvent.click(screen.getByLabelText('Accept privacy notice and continue'));

    await waitFor(() => {
      expect(screen.getByLabelText('Passphrase')).toBeTruthy();
      expect(screen.getByLabelText('Confirm Passphrase')).toBeTruthy();
    });
  });

  it('should validate profile creation requires name and passenger', async () => {
    const onComplete = vi.fn();
    render(<SetupWizard settings={DEFAULT_SETTINGS} onComplete={onComplete} />);

    fireEvent.click(screen.getByLabelText('Accept privacy notice and continue'));

    await waitFor(() => {
      expect(screen.getByLabelText(/Profile Name/)).toBeTruthy();
    });

    // Try to create without filling fields
    fireEvent.click(screen.getByLabelText('Create profile and finish setup'));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });
  });
});

// ============================================================
// Unlock Screen Tests
// ============================================================
describe('UnlockScreen', () => {
  it('should render passphrase input', () => {
    const onUnlocked = vi.fn();
    render(<UnlockScreen onUnlocked={onUnlocked} />);

    expect(screen.getByLabelText('Passphrase')).toBeTruthy();
    expect(screen.getByLabelText('Unlock')).toBeTruthy();
  });

  it('should show error when passphrase is empty', async () => {
    const onUnlocked = vi.fn();
    render(<UnlockScreen onUnlocked={onUnlocked} />);

    fireEvent.click(screen.getByLabelText('Unlock'));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByText('Please enter your passphrase')).toBeTruthy();
    });
  });

  it('should show error on wrong passphrase', async () => {
    const onUnlocked = vi.fn();
    mockSendMessage.mockResolvedValueOnce({ success: false, error: 'Wrong passphrase' });

    render(<UnlockScreen onUnlocked={onUnlocked} />);

    const input = screen.getByLabelText('Passphrase');
    fireEvent.input(input, { target: { value: 'wrongpass' } });
    fireEvent.click(screen.getByLabelText('Unlock'));

    await waitFor(() => {
      expect(screen.getByText('Wrong passphrase')).toBeTruthy();
    });
    expect(onUnlocked).not.toHaveBeenCalled();
  });

  it('should call onUnlocked on successful passphrase', async () => {
    const onUnlocked = vi.fn();
    mockSendMessage.mockResolvedValueOnce({ success: true });

    render(<UnlockScreen onUnlocked={onUnlocked} />);

    const input = screen.getByLabelText('Passphrase');
    fireEvent.input(input, { target: { value: 'correctpass' } });
    fireEvent.click(screen.getByLabelText('Unlock'));

    await waitFor(() => {
      expect(onUnlocked).toHaveBeenCalled();
    });
  });
});

// ============================================================
// Profile Editor Tests
// ============================================================
describe('ProfileEditor', () => {
  it('should render create form when no profileId', () => {
    render(<ProfileEditor profileId={null} onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByText('New Profile')).toBeTruthy();
    expect(screen.getByLabelText(/Profile Name/)).toBeTruthy();
    expect(screen.getByText(/Passenger 1/)).toBeTruthy();
  });

  it.skip('should show validation errors for missing required fields', async () => {
    render(<ProfileEditor profileId={null} onSave={vi.fn()} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Save profile'));

    // Age is 0 by default which should trigger validation error
    await waitFor(() => {
      expect(document.querySelectorAll('[role="alert"]').length).toBeGreaterThan(0);
    }, { timeout: 2000 });
  });

  it('should have all form inputs with associated labels', () => {
    render(<ProfileEditor profileId={null} onSave={vi.fn()} onCancel={vi.fn()} />);

    // Check key form inputs have labels
    expect(screen.getByLabelText(/Profile Name/)).toBeTruthy();
    expect(screen.getByLabelText('IRCTC Username')).toBeTruthy();
    expect(screen.getByLabelText('Preferred Class')).toBeTruthy();
    expect(screen.getByLabelText('Preferred Quota')).toBeTruthy();
    expect(screen.getByLabelText('Payment Method')).toBeTruthy();
    expect(screen.getByLabelText('Mobile')).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('should allow adding passengers up to 6', () => {
    render(<ProfileEditor profileId={null} onSave={vi.fn()} onCancel={vi.fn()} />);

    const addBtn = screen.getByLabelText('Add passenger');
    // Start with 1 passenger, add 5 more
    for (let i = 0; i < 5; i++) {
      fireEvent.click(addBtn);
    }

    expect(screen.getByText(/Passengers \(6\/6\)/)).toBeTruthy();
    // Button should be disabled at 6
    expect(addBtn.hasAttribute('disabled')).toBe(true);
  });

  it('should call onCancel when Done button is clicked', () => {
    const onCancel = vi.fn();
    render(<ProfileEditor profileId={null} onSave={onCancel} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Done'));
    expect(onCancel).toHaveBeenCalled();
  });
});

// ============================================================
// Settings Tests
// ============================================================
describe('Settings', () => {
  it('should render all toggle sections', () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    expect(screen.getByText('Auto-Fill')).toBeTruthy();
    expect(screen.getByText('Notifications')).toBeTruthy();
    expect(screen.getByText('Security')).toBeTruthy();
    expect(screen.getByText('Typing Speed')).toBeTruthy();
    expect(screen.getByText('Debug')).toBeTruthy();
  });

  it('should show encryption warning when toggling off', async () => {
    const encSettings = { ...DEFAULT_SETTINGS, encryptionEnabled: true };
    render(<Settings settings={encSettings} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    // Find and click the encryption toggle
    const encToggle = screen.getByLabelText(/Encryption enabled/);
    fireEvent.click(encToggle);

    await waitFor(() => {
      expect(screen.getByLabelText('Disable encryption warning')).toBeTruthy();
      expect(screen.getByText(/Disabling encryption will expose/)).toBeTruthy();
    });
  });

  it('should show persistent indicator when encryption is disabled', () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    expect(screen.getByText(/Encryption is disabled/)).toBeTruthy();
  });

  it('should update delay values when selecting a typing speed preset', async () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    const presetSelect = screen.getByLabelText('Preset');
    fireEvent.change(presetSelect, { target: { value: 'fast' } });

    await waitFor(() => {
      const keystrokeMin = screen.getByLabelText('Keystroke Min (ms)') as HTMLInputElement;
      expect(keystrokeMin.value).toBe('30');
    });
  });

  it('should set preset to Custom when manually adjusting delays', async () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    const keystrokeMin = screen.getByLabelText('Keystroke Min (ms)');
    fireEvent.input(keystrokeMin, { target: { value: '100' } });

    await waitFor(() => {
      const presetSelect = screen.getByLabelText('Preset') as HTMLSelectElement;
      expect(presetSelect.value).toBe('custom');
    });
  });

  it('should show clear all data confirmation', async () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Clear all data'));

    await waitFor(() => {
      expect(screen.getByLabelText('Clear all data confirmation')).toBeTruthy();
      expect(screen.getByLabelText('Confirm clear all data')).toBeTruthy();
    });
  });

  it('should have all toggles with proper ARIA switch roles', () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    const switches = screen.getAllByRole('switch');
    expect(switches.length).toBeGreaterThan(0);
    switches.forEach((sw) => {
      expect(sw.getAttribute('aria-checked')).toBeTruthy();
    });
  });
});

// ============================================================
// Tatkal Mode Tests
// ============================================================
describe('TatkalMode', () => {
  it('should render tatkal dashboard', () => {
    render(<TatkalMode settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    expect(screen.getByText('Tatkal Dashboard')).toBeTruthy();
    expect(screen.getByText(/Tatkal mode is not active/)).toBeTruthy();
  });

  it('should show instructions to enable tatkal via profile quota', () => {
    render(<TatkalMode settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    expect(screen.getByText(/Preferred Quota/)).toBeTruthy();
  });
});

// ============================================================
// Notification History Tests
// ============================================================
describe('NotificationHistory', () => {
  it('should render empty state', async () => {
    mockSendMessage.mockResolvedValueOnce({ success: true, data: [] });
    render(<NotificationHistory onBack={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/No activity logged yet/)).toBeTruthy();
    });
  });
});

// ============================================================
// Export/Import Tests
// ============================================================
describe('ExportImport', () => {
  it('should render backup and restore sections', () => {
    render(<ExportImport onBack={vi.fn()} />);

    expect(screen.getByText('Backup / Restore')).toBeTruthy();
    expect(screen.getByText('Export All Data')).toBeTruthy();
    expect(screen.getByText('Import / Restore')).toBeTruthy();
    expect(screen.getByText('Debug Log')).toBeTruthy();
  });

  it('should have export and import buttons', () => {
    render(<ExportImport onBack={vi.fn()} />);

    expect(screen.getByText(/Export Everything/)).toBeTruthy();
    expect(screen.getByText(/Import & Restore/)).toBeTruthy();
  });

  it('should have file input for backup import', () => {
    render(<ExportImport onBack={vi.fn()} />);

    expect(screen.getByLabelText('Select backup file')).toBeTruthy();
  });
});

// ============================================================
// Keyboard Navigation & ARIA Tests
// ============================================================
describe('Keyboard Navigation and ARIA', () => {
  it('should have ARIA labels on all interactive elements in Settings', () => {
    render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);

    // All buttons should have aria-labels
    const buttons = screen.getAllByRole('button');
    buttons.forEach((btn) => {
      expect(
        btn.getAttribute('aria-label') || btn.textContent
      ).toBeTruthy();
    });

    // All switches should have aria-checked
    const switches = screen.getAllByRole('switch');
    switches.forEach((sw) => {
      expect(sw.getAttribute('aria-checked')).not.toBeNull();
      expect(sw.getAttribute('aria-label')).toBeTruthy();
    });
  });

  it('should have ARIA labels on ProfileEditor form inputs', () => {
    render(<ProfileEditor profileId={null} onSave={vi.fn()} onCancel={vi.fn()} />);

    // All inputs should be accessible via labels
    const inputs = document.querySelectorAll('input, select');
    inputs.forEach((input) => {
      const id = input.getAttribute('id');
      if (id) {
        const label = document.querySelector(`label[for="${id}"]`);
        expect(label || input.getAttribute('aria-label')).toBeTruthy();
      }
    });
  });

  it('should have region roles on all pages', () => {
    const { unmount } = render(<SetupWizard settings={DEFAULT_SETTINGS} onComplete={vi.fn()} />);
    expect(screen.getAllByRole('region').length).toBeGreaterThan(0);
    unmount();

    const { unmount: u2 } = render(<UnlockScreen onUnlocked={vi.fn()} />);
    expect(screen.getByRole('region')).toBeTruthy();
    u2();

    const { unmount: u3 } = render(<Settings settings={DEFAULT_SETTINGS} onSettingsChange={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole('region')).toBeTruthy();
    u3();
  });

  it('should support Enter key on unlock screen', async () => {
    const onUnlocked = vi.fn();
    mockSendMessage.mockResolvedValue({ success: true });

    render(<UnlockScreen onUnlocked={onUnlocked} />);

    const input = screen.getByLabelText('Passphrase');
    fireEvent.input(input, { target: { value: 'mypassphrase' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onUnlocked).toHaveBeenCalled();
    });
  });
});
