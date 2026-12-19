import { useState, useEffect, useRef } from 'preact/hooks';
import type { ExtensionSettings, TypingSpeedPreset } from '../../types';
import { TYPING_SPEED_PRESETS } from '../../types';
import { messaging } from '../messaging';
import { StorageUsage } from '../components/StorageUsage';

interface SettingsProps {
  settings: ExtensionSettings;
  onSettingsChange: (settings: ExtensionSettings) => void;
  onBack: () => void;
}

export function Settings({ settings, onSettingsChange, onBack }: SettingsProps) {
  const [localSettings, setLocalSettings] = useState<ExtensionSettings>(() => {
    // Migrate old presets (slow/medium) to fast
    const s = { ...settings };
    if (s.typingSpeedPreset === 'slow' || s.typingSpeedPreset === 'medium') {
      s.typingSpeedPreset = 'fast';
      s.interactionDelay = TYPING_SPEED_PRESETS.fast;
    }
    return s;
  });
  const [encryptionConfirm, setEncryptionConfirm] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  // Auto-save settings instantly on any change
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    (async () => {
      setSaving(true);
      const res = await messaging.saveSettings(localSettings);
      setSaving(false);
      if (res.success) {
        onSettingsChange(localSettings);
        setStatus('✓ Saved');
        setTimeout(() => setStatus(''), 1500);
      }
    })();
  }, [localSettings]);

  const updateSetting = <K extends keyof ExtensionSettings>(key: K, value: ExtensionSettings[K]) => {
    setLocalSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleEncryptionToggle = () => {
    if (localSettings.encryptionEnabled) {
      // Disabling encryption — show warning
      setEncryptionConfirm(true);
    } else {
      // Enabling encryption
      updateSetting('encryptionEnabled', true);
    }
  };

  const confirmDisableEncryption = () => {
    updateSetting('encryptionEnabled', false);
    setEncryptionConfirm(false);
  };

  const handlePresetChange = (preset: TypingSpeedPreset) => {
    if (preset !== 'custom') {
      const delays = TYPING_SPEED_PRESETS[preset];
      setLocalSettings((prev) => ({
        ...prev,
        typingSpeedPreset: preset,
        interactionDelay: delays,
      }));
    } else {
      updateSetting('typingSpeedPreset', 'custom');
    }
  };

  const handleDelayChange = (field: keyof ExtensionSettings['interactionDelay'], value: number) => {
    setLocalSettings((prev) => ({
      ...prev,
      typingSpeedPreset: 'custom' as TypingSpeedPreset,
      interactionDelay: { ...prev.interactionDelay, [field]: value },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    const res = await messaging.saveSettings(localSettings);
    setSaving(false);
    if (res.success) {
      onSettingsChange(localSettings);
      setStatus('Settings saved');
      setTimeout(() => setStatus(''), 2000);
    } else {
      setStatus('Failed to save settings');
    }
  };

  const handleClearAll = async () => {
    try {
      // Clear all extension storage
      await new Promise<void>((resolve, reject) => {
        try {
          chrome.storage.local.clear(() => resolve());
        } catch (e) { reject(e); }
      });
      setClearConfirm(false);
      setStatus('All data cleared. Reload the extension.');
      // Reset local state to defaults
      setLocalSettings(settings);
    } catch {
      setStatus('Failed to clear data');
      setClearConfirm(false);
    }
  };

  return (
    <div role="region" aria-label="Settings">
      <h2 style={{ margin: '0 0 12px', fontSize: '16px' }}>Settings</h2>

      {/* Global IRCTC Credentials — at the top */}
      <div style={{ marginBottom: '12px', padding: '8px', background: '#fafafa', borderRadius: '6px', border: '1px solid #eee' }}>
        <div style={{ fontSize: '13px', fontWeight: '600', marginBottom: '6px' }}>🔑 Global IRCTC Credentials</div>
        <div style={{ fontSize: '11px', color: '#666', marginBottom: '6px' }}>
          Set once here — all profiles inherit these unless overridden.
        </div>
        <div style={{ marginBottom: '6px' }}>
          <label htmlFor="global-irctc-username" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>IRCTC Username</label>
          <input
            id="global-irctc-username"
            type="text"
            value={localSettings.globalIrctcUsername ?? ''}
            onInput={(e) => {
              const val = (e.target as HTMLInputElement).value || undefined;
              setLocalSettings((prev) => ({ ...prev, globalIrctcUsername: val }));
            }}
            placeholder="Your IRCTC username"
            style={inputStyle}
          />
        </div>
        <div>
          <label htmlFor="global-irctc-password" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>IRCTC Password</label>
          <div style={{ position: 'relative' }}>
            <input
              id="global-irctc-password"
              type={showPassword ? 'text' : 'password'}
              value={localSettings.globalIrctcPassword ?? ''}
              onInput={(e) => {
                const val = (e.target as HTMLInputElement).value || undefined;
                setLocalSettings((prev) => ({ ...prev, globalIrctcPassword: val }));
              }}
              placeholder="Your IRCTC password"
              style={{ ...inputStyle, paddingRight: '32px' }}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}
              style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', fontSize: '14px', padding: '0 2px', lineHeight: '1' }}
            >
              {showPassword ? '🙈' : '👁'}
            </button>
          </div>
          <div style={{ fontSize: '10px', color: '#888', marginTop: '2px' }}>Stored locally only. Never transmitted anywhere.</div>
        </div>
        <hr style={{ border: 'none', borderTop: '1px solid #e0e0e0', margin: '8px 0' }} />
        <div style={{ fontSize: '12px', fontWeight: '600', marginBottom: '6px' }}>📋 Default Contact & Booking</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '6px' }}>
          <div>
            <label htmlFor="global-mobile" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>Mobile</label>
            <input id="global-mobile" type="tel" value={localSettings.globalMobile ?? ''} onInput={(e) => setLocalSettings((p) => ({ ...p, globalMobile: (e.target as HTMLInputElement).value || undefined }))} placeholder="10-digit mobile" style={inputStyle} />
          </div>
          <div>
            <label htmlFor="global-email" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>Email</label>
            <input id="global-email" type="email" value={localSettings.globalEmail ?? ''} onInput={(e) => setLocalSettings((p) => ({ ...p, globalEmail: (e.target as HTMLInputElement).value || undefined }))} placeholder="email@example.com" style={inputStyle} />
          </div>
        </div>
        <div style={{ marginBottom: '6px' }}>
          <label htmlFor="global-payment" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>Payment Method</label>
          <select id="global-payment" value={localSettings.globalPaymentMethod ?? 'UPI'} onChange={(e) => setLocalSettings((p) => ({ ...p, globalPaymentMethod: (e.target as HTMLSelectElement).value as any }))} style={inputStyle}>
            <option value="UPI">UPI</option>
            <option value="Net Banking">Net Banking</option>
            <option value="Credit Card">Credit Card</option>
            <option value="Debit Card">Debit Card</option>
            <option value="Wallet">Wallet</option>
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '6px' }}>
          <div>
            <label htmlFor="global-payment-type" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>Payment Type</label>
            <select id="global-payment-type" value={localSettings.globalPaymentType ?? 'BHIM/UPI/USSD'} onChange={(e) => setLocalSettings((p) => ({ ...p, globalPaymentType: (e.target as HTMLSelectElement).value as any }))} style={inputStyle}>
              <option value="BHIM/UPI/USSD">BHIM/UPI/USSD</option>
              <option value="Non Banking/Wallets">Non Banking/Wallets</option>
              <option value="Debit/Credit Card">Debit/Credit Card</option>
              <option value="International Cards">International Cards</option>
            </select>
          </div>
          <div>
            <label htmlFor="global-gateway" style={{ display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' }}>Payment Gateway</label>
            <input id="global-gateway" type="text" value={localSettings.globalPaymentGateway ?? ''} onInput={(e) => setLocalSettings((p) => ({ ...p, globalPaymentGateway: (e.target as HTMLInputElement).value || undefined }))} placeholder="e.g. PAYTM, GPAY" style={inputStyle} />
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', marginBottom: '4px', cursor: 'pointer' }}>
          <input type="checkbox" checked={localSettings.globalAutoUpgradation !== false} onChange={(e) => setLocalSettings((p) => ({ ...p, globalAutoUpgradation: (e.target as HTMLInputElement).checked }))} />
          Consider for Auto Upgradation
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
          <input type="checkbox" checked={localSettings.globalConfirmBerthsOnly ?? false} onChange={(e) => setLocalSettings((p) => ({ ...p, globalConfirmBerthsOnly: (e.target as HTMLInputElement).checked }))} />
          Book only if confirm berths are allotted
        </label>
        <div style={{ fontSize: '10px', color: '#888', marginTop: '4px' }}>Profiles inherit these unless overridden.</div>
      </div>

      {/* Auto-fill toggles */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Auto-Fill</legend>
        <ToggleRow
          id="autofill-search"
          label="Auto-fill search form"
          checked={localSettings.autoFillSearch}
          onChange={(v) => updateSetting('autoFillSearch', v)}
        />
        <ToggleRow
          id="autofill-passenger"
          label="Auto-fill passenger form"
          checked={localSettings.autoFillPassenger}
          onChange={(v) => updateSetting('autoFillPassenger', v)}
        />
        <ToggleRow
          id="autofill-payment"
          label="Auto-fill payment page"
          checked={localSettings.autoFillPayment}
          onChange={(v) => updateSetting('autoFillPayment', v)}
        />
        <ToggleRow
          id="train-highlighting"
          label="Train highlighting"
          checked={localSettings.trainHighlighting}
          onChange={(v) => updateSetting('trainHighlighting', v)}
        />
        <ToggleRow
          id="auto-click-login"
          label="Auto-click Login button"
          checked={localSettings.autoClickLogin !== false}
          onChange={(v) => updateSetting('autoClickLogin', v)}
        />
        <ToggleRow
          id="auto-click-search"
          label="Auto-click Search button"
          checked={localSettings.autoClickSearch !== false}
          onChange={(v) => updateSetting('autoClickSearch', v)}
        />
      </fieldset>

      {/* Notifications */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Notifications</legend>
        <ToggleRow
          id="notifications"
          label="Browser notifications"
          checked={localSettings.notificationsEnabled}
          onChange={(v) => updateSetting('notificationsEnabled', v)}
        />
        <ToggleRow
          id="captcha-audio"
          label="Captcha audio alert"
          checked={localSettings.captchaAudioEnabled}
          onChange={(v) => updateSetting('captchaAudioEnabled', v)}
        />
      </fieldset>

      {/* Encryption */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Security</legend>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <label htmlFor="encryption-toggle" style={{ fontSize: '12px' }}>Encryption</label>
          <button
            id="encryption-toggle"
            type="button"
            role="switch"
            aria-checked={localSettings.encryptionEnabled}
            aria-label={`Encryption ${localSettings.encryptionEnabled ? 'enabled' : 'disabled'}`}
            onClick={handleEncryptionToggle}
            style={{
              ...toggleBtnStyle,
              background: localSettings.encryptionEnabled ? '#4caf50' : '#ccc',
            }}
          >
            {localSettings.encryptionEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
        {!localSettings.encryptionEnabled && (
          <div role="status" aria-label="Encryption disabled" style={{ fontSize: '11px', color: '#e65100', padding: '4px', background: '#fff3cd', borderRadius: '3px' }}>
            ⚠ Encryption is disabled — PII stored in plaintext
          </div>
        )}
        {encryptionConfirm && (
          <div role="alertdialog" aria-label="Disable encryption warning" style={{ padding: '8px', background: '#ffebee', borderRadius: '4px', marginTop: '6px' }}>
            <p style={{ fontSize: '12px', margin: '0 0 6px', color: '#c62828' }}>
              Disabling encryption will expose your personal data (names, ages, contact details, ID proof numbers) in plaintext in browser storage.
            </p>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" aria-label="Confirm disable encryption" onClick={confirmDisableEncryption} style={{ ...smallBtnStyle, background: '#d32f2f', color: '#fff' }}>
                Disable Encryption
              </button>
              <button type="button" aria-label="Cancel" onClick={() => setEncryptionConfirm(false)} style={smallBtnStyle}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </fieldset>

      {/* Typing Speed */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Typing Speed</legend>
        <div style={{ marginBottom: '6px' }}>
          <label htmlFor="speed-preset" style={{ fontSize: '12px', display: 'block', marginBottom: '2px' }}>Preset</label>
          <select
            id="speed-preset"
            value={localSettings.typingSpeedPreset}
            onChange={(e) => handlePresetChange((e.target as HTMLSelectElement).value as TypingSpeedPreset)}
            style={inputStyle}
          >
            <option value="fast">Fast</option>
            <option value="instant">Instant</option>
            <option value="custom">Custom</option>
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', fontSize: '11px' }}>
          <div>
            <label htmlFor="keystroke-min">Keystroke Min (ms)</label>
            <input
              id="keystroke-min"
              type="number"
              min="0"
              value={localSettings.interactionDelay.keystrokeMin}
              onInput={(e) => handleDelayChange('keystrokeMin', parseInt((e.target as HTMLInputElement).value) || 0)}
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="keystroke-max">Keystroke Max (ms)</label>
            <input
              id="keystroke-max"
              type="number"
              min="0"
              value={localSettings.interactionDelay.keystrokeMax}
              onInput={(e) => handleDelayChange('keystrokeMax', parseInt((e.target as HTMLInputElement).value) || 0)}
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="field-min">Field Min (ms)</label>
            <input
              id="field-min"
              type="number"
              min="0"
              value={localSettings.interactionDelay.fieldMin}
              onInput={(e) => handleDelayChange('fieldMin', parseInt((e.target as HTMLInputElement).value) || 0)}
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="field-max">Field Max (ms)</label>
            <input
              id="field-max"
              type="number"
              min="0"
              value={localSettings.interactionDelay.fieldMax}
              onInput={(e) => handleDelayChange('fieldMax', parseInt((e.target as HTMLInputElement).value) || 0)}
              style={inputStyle}
            />
          </div>
        </div>
      </fieldset>

      {/* Debug Logging */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Debug</legend>
        <ToggleRow
          id="debug-logging"
          label="Debug logging"
          checked={localSettings.debugLoggingEnabled}
          onChange={(v) => updateSetting('debugLoggingEnabled', v)}
        />
      </fieldset>

      {/* Storage Usage */}
      <div style={{ marginBottom: '12px' }}>
        <StorageUsage />
      </div>

      {/* Clear All Data */}
      <div style={{ marginBottom: '12px' }}>
        {clearConfirm ? (
          <div role="alertdialog" aria-label="Clear all data confirmation" style={{ padding: '8px', background: '#ffebee', borderRadius: '4px' }}>
            <p style={{ fontSize: '12px', margin: '0 0 6px', color: '#c62828' }}>
              This will permanently delete all profiles, settings, and logs.
            </p>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" aria-label="Confirm clear all data" onClick={handleClearAll} style={{ ...smallBtnStyle, background: '#d32f2f', color: '#fff' }}>
                Clear All
              </button>
              <button type="button" aria-label="Cancel" onClick={() => setClearConfirm(false)} style={smallBtnStyle}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Clear all data"
            onClick={() => setClearConfirm(true)}
            style={{ ...smallBtnStyle, color: '#d32f2f' }}
          >
            Clear All Data
          </button>
        )}
      </div>

      {/* Save */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button type="button" aria-label="Save settings" onClick={async () => {
          setSaving(true);
          const res = await messaging.saveSettings(localSettings);
          setSaving(false);
          if (res.success) { onSettingsChange(localSettings); setStatus('✓ Saved'); setTimeout(() => setStatus(''), 1500); }
          else setStatus('Failed to save');
        }} disabled={saving} style={primaryBtnStyle}>
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
        {status && <span role="status" style={{ fontSize: '12px', color: status.includes('Fail') ? '#d32f2f' : '#2e7d32' }}>{status}</span>}
      </div>
    </div>
  );
}

interface ToggleRowProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ id, label, checked, onChange }: ToggleRowProps) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
      <label htmlFor={id} style={{ fontSize: '12px' }}>{label}</label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={`${label} ${checked ? 'enabled' : 'disabled'}`}
        onClick={() => onChange(!checked)}
        style={{
          ...toggleBtnStyle,
          background: checked ? '#4caf50' : '#ccc',
        }}
      >
        {checked ? 'ON' : 'OFF'}
      </button>
    </div>
  );
}

const sectionStyle: Record<string, string> = { border: '1px solid #ddd', borderRadius: '4px', padding: '8px', marginBottom: '10px' };
const legendStyle: Record<string, string> = { fontSize: '13px', fontWeight: '600' };
const inputStyle: Record<string, string> = { width: '100%', padding: '4px', border: '1px solid #ccc', borderRadius: '3px', fontSize: '12px', boxSizing: 'border-box' };
const toggleBtnStyle: Record<string, string> = { padding: '2px 10px', border: 'none', borderRadius: '10px', color: '#fff', cursor: 'pointer', fontSize: '11px', fontWeight: '600' };
const primaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' };
const smallBtnStyle: Record<string, string> = { padding: '4px 8px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', fontSize: '11px' };
