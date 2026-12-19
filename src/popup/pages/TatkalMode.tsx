import { useState, useEffect } from 'preact/hooks';
import type { ExtensionSettings } from '../../types';
import { messaging, sendMessage } from '../messaging';
import { CountdownTimer } from '../components/CountdownTimer';

interface TatkalModeProps {
  settings: ExtensionSettings;
  onSettingsChange: (settings: ExtensionSettings) => void;
  onBack: () => void;
}

function getTomorrowIST(): string {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60 * 1000);
  const tomorrow = new Date(ist);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

export function TatkalMode({ settings }: TatkalModeProps) {
  const [activeQuota, setActiveQuota] = useState<string | null>(null);
  const [activeClass, setActiveClass] = useState<'AC' | 'NonAC'>('AC');
  const [profileName, setProfileName] = useState('');

  useEffect(() => {
    loadActiveProfile();
  }, []);

  async function loadActiveProfile() {
    const res = await sendMessage('GET_DEFAULT_PROFILE');
    if (res.success && res.data) {
      const profile = res.data as { name: string; journey: { preferredQuota: string; preferredClass: string } };
      const q = profile.journey.preferredQuota;
      setProfileName(profile.name);
      if (q === 'Tatkal' || q === 'Premium Tatkal') {
        setActiveQuota(q);
        const cls = profile.journey.preferredClass;
        setActiveClass(['1A', '2A', '3A', '3E', 'CC', 'EC', 'EV', 'FC'].includes(cls) ? 'AC' : 'NonAC');
      }
    }
  }

  const isTatkal = activeQuota === 'Tatkal' || activeQuota === 'Premium Tatkal';

  return (
    <div role="region" aria-label="Tatkal Mode">
      <h2 style={{ margin: '0 0 12px', fontSize: '16px' }}>Tatkal Dashboard</h2>

      {!isTatkal && (
        <div style={{ padding: '16px', background: '#f5f5f5', borderRadius: '6px', textAlign: 'center', color: '#666' }}>
          <div style={{ fontSize: '14px', marginBottom: '6px' }}>🚂 Tatkal mode is not active</div>
          <div style={{ fontSize: '12px' }}>
            To enable Tatkal mode, set the <strong>Preferred Quota</strong> to "Tatkal" or "Premium Tatkal" in your active profile.
          </div>
          <div style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
            The extension will automatically use fast-fill, set tomorrow's date, and fill ID proof when the active profile has a Tatkal quota.
          </div>
        </div>
      )}

      {isTatkal && (
        <>
          {/* Status */}
          <div style={{ padding: '8px', background: '#e8f5e9', borderRadius: '6px', marginBottom: '12px', textAlign: 'center' }}>
            <div style={{ fontSize: '13px', fontWeight: '600', color: '#2e7d32' }}>✅ Tatkal mode active — {activeQuota}</div>
            <div style={{ fontSize: '11px', color: '#555', marginTop: '2px' }}>Profile: {profileName}</div>
          </div>

          {/* Journey Date */}
          <div style={{ marginBottom: '12px', padding: '10px', background: '#e3f2fd', borderRadius: '6px', textAlign: 'center' }}>
            <div style={{ fontSize: '11px', color: '#1565c0', marginBottom: '4px' }}>Journey Date (auto-filled)</div>
            <div style={{ fontSize: '18px', fontWeight: '700', color: '#0d47a1' }}>{getTomorrowIST()}</div>
            <div style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>Tomorrow (today + 1 day IST)</div>
          </div>

          {/* Countdown Timer — only show before window opens */}
          <CountdownTimerIfNeeded classType={activeClass} quotaType={activeQuota === 'Premium Tatkal' ? 'PremiumTatkal' : 'Tatkal'} />

          {/* What Tatkal mode does */}
          <div style={{ padding: '8px', background: '#fafafa', borderRadius: '6px', border: '1px solid #eee', fontSize: '11px', color: '#666' }}>
            <div style={{ fontWeight: '600', marginBottom: '4px', color: '#333' }}>When Tatkal is active:</div>
            <ul style={{ margin: '0', paddingLeft: '16px' }}>
              <li>Fastest typing speed used</li>
              <li>Passenger form filled immediately</li>
              <li>ID proof auto-filled for each passenger</li>
              <li>Payment method selected instantly</li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}


const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function isWindowOpen(classType: 'AC' | 'NonAC'): boolean {
  const now = new Date();
  const ist = new Date(now.getTime() + IST_OFFSET_MS + now.getTimezoneOffset() * 60 * 1000);
  const openHour = classType === 'AC' ? 10 : 11;
  return ist.getHours() >= openHour;
}

function CountdownTimerIfNeeded({ classType, quotaType }: { classType: 'AC' | 'NonAC'; quotaType: 'Tatkal' | 'PremiumTatkal' }) {
  if (isWindowOpen(classType)) return null;
  return (
    <div style={{ marginBottom: '12px' }}>
      <CountdownTimer classType={classType} quotaType={quotaType} />
    </div>
  );
}
