import { useState } from 'preact/hooks';
import type { ExtensionSettings, BookingProfile, Passenger } from '../../types';
import { messaging } from '../messaging';

interface SetupWizardProps {
  settings: ExtensionSettings;
  onComplete: () => void;
}

type Step = 'privacy' | 'passphrase' | 'profile';

function createEmptyPassenger(): Passenger {
  return {
    name: '',
    age: 0,
    gender: 'Male',
    berthPreference: 'No Preference',
    foodChoice: 'No Food',
  };
}

export function SetupWizard({ settings, onComplete }: SetupWizardProps) {
  const [step, setStep] = useState<Step>('privacy');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [profileName, setProfileName] = useState('');
  const [passenger, setPassenger] = useState<Passenger>(createEmptyPassenger());
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handlePrivacyAccept = () => {
    if (settings.encryptionEnabled) {
      setStep('passphrase');
    } else {
      setStep('profile');
    }
  };

  const handlePassphraseSubmit = async () => {
    if (passphrase.length < 8) {
      setError('Passphrase must be at least 8 characters');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match');
      return;
    }
    setError('');
    setLoading(true);
    const res = await messaging.deriveKey(passphrase);
    setLoading(false);
    if (res.success) {
      setStep('profile');
    } else {
      setError(res.error ?? 'Failed to create passphrase');
    }
  };

  const handleProfileCreate = async () => {
    if (!profileName.trim()) {
      setError('Profile name is required');
      return;
    }
    if (!passenger.name.trim()) {
      setError('Passenger name is required');
      return;
    }
    if (passenger.age <= 0) {
      setError('Passenger age must be greater than 0');
      return;
    }

    setError('');
    setLoading(true);

    const profile: BookingProfile = {
      id: crypto.randomUUID?.() ?? `${Date.now()}`,
      name: profileName,
      isDefault: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      passengers: [passenger],
      journey: {
        sourceStation: { name: '', code: '' },
        destinationStation: { name: '', code: '' },
        preferredClass: '3A',
        preferredQuota: 'General',
      },
      preferredTrains: [],
      contact: { mobile: '', email: '' },
      payment: { method: 'UPI' },
    };

    const res = await messaging.saveProfile(profile);
    setLoading(false);

    if (res.success) {
      onComplete();
    } else {
      setError(res.error ?? 'Failed to save profile');
    }
  };

  return (
    <div role="region" aria-label="Setup Wizard">
      <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>Welcome to IRCTC Booking Assistant</h2>

      {step === 'privacy' && (
        <div role="region" aria-label="Privacy Notice">
          <div style={{ padding: '10px', background: '#f0f4ff', borderRadius: '6px', marginBottom: '12px', fontSize: '13px' }}>
            <strong>Privacy Notice</strong>
            <p style={{ margin: '8px 0' }}>
              This extension stores your booking profiles locally in your browser.
              No data is transmitted to external servers. When encryption is enabled,
              your data is protected with AES-256 encryption derived from your passphrase.
            </p>
            <p style={{ margin: '8px 0' }}>
              Data stored includes: passenger names, ages, contact details, journey preferences,
              and optionally your IRCTC username.
            </p>
          </div>
          <button
            type="button"
            aria-label="Accept privacy notice and continue"
            onClick={handlePrivacyAccept}
            style={primaryBtnStyle}
          >
            Accept &amp; Continue
          </button>
        </div>
      )}

      {step === 'passphrase' && (
        <div role="region" aria-label="Create Passphrase">
          <p style={{ fontSize: '13px', marginBottom: '10px' }}>
            Create a passphrase to encrypt your data. You will need this to unlock the extension after browser restarts.
          </p>
          <div style={{ marginBottom: '8px' }}>
            <label htmlFor="setup-passphrase" style={labelStyle}>Passphrase</label>
            <input
              id="setup-passphrase"
              type="password"
              value={passphrase}
              onInput={(e) => setPassphrase((e.target as HTMLInputElement).value)}
              aria-required="true"
              style={inputStyle}
            />
          </div>
          <div style={{ marginBottom: '8px' }}>
            <label htmlFor="setup-confirm-passphrase" style={labelStyle}>Confirm Passphrase</label>
            <input
              id="setup-confirm-passphrase"
              type="password"
              value={confirmPassphrase}
              onInput={(e) => setConfirmPassphrase((e.target as HTMLInputElement).value)}
              aria-required="true"
              style={inputStyle}
            />
          </div>
          {error && <div role="alert" style={errorStyle}>{error}</div>}
          <button
            type="button"
            aria-label="Create passphrase"
            onClick={handlePassphraseSubmit}
            disabled={loading}
            style={primaryBtnStyle}
          >
            {loading ? 'Creating…' : 'Create Passphrase'}
          </button>
        </div>
      )}

      {step === 'profile' && (
        <div role="region" aria-label="Create First Profile">
          <p style={{ fontSize: '13px', marginBottom: '10px' }}>
            Create your first booking profile with at least one passenger.
          </p>
          <div style={{ marginBottom: '8px' }}>
            <label htmlFor="setup-profile-name" style={labelStyle}>Profile Name</label>
            <input
              id="setup-profile-name"
              type="text"
              value={profileName}
              onInput={(e) => setProfileName((e.target as HTMLInputElement).value)}
              aria-required="true"
              placeholder="e.g. Family Trip"
              style={inputStyle}
            />
          </div>
          <fieldset style={{ border: '1px solid #ddd', borderRadius: '4px', padding: '8px', marginBottom: '8px' }}>
            <legend style={{ fontSize: '13px', fontWeight: '600' }}>Passenger 1</legend>
            <div style={{ marginBottom: '6px' }}>
              <label htmlFor="setup-pax-name" style={labelStyle}>Name</label>
              <input
                id="setup-pax-name"
                type="text"
                value={passenger.name}
                onInput={(e) => setPassenger({ ...passenger, name: (e.target as HTMLInputElement).value })}
                aria-required="true"
                style={inputStyle}
              />
            </div>
            <div style={{ marginBottom: '6px' }}>
              <label htmlFor="setup-pax-age" style={labelStyle}>Age</label>
              <input
                id="setup-pax-age"
                type="number"
                min="0"
                max="125"
                value={passenger.age}
                onInput={(e) => setPassenger({ ...passenger, age: parseInt((e.target as HTMLInputElement).value) || 0 })}
                aria-required="true"
                style={inputStyle}
              />
            </div>
            <div style={{ marginBottom: '6px' }}>
              <label htmlFor="setup-pax-gender" style={labelStyle}>Gender</label>
              <select
                id="setup-pax-gender"
                value={passenger.gender}
                onChange={(e) => setPassenger({ ...passenger, gender: (e.target as HTMLSelectElement).value as Passenger['gender'] })}
                style={inputStyle}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Transgender">Transgender</option>
              </select>
            </div>
          </fieldset>
          {error && <div role="alert" style={errorStyle}>{error}</div>}
          <button
            type="button"
            aria-label="Create profile and finish setup"
            onClick={handleProfileCreate}
            disabled={loading}
            style={primaryBtnStyle}
          >
            {loading ? 'Saving…' : 'Create Profile'}
          </button>
        </div>
      )}
    </div>
  );
}

const labelStyle: Record<string, string> = { display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '2px' };
const inputStyle: Record<string, string> = { width: '100%', padding: '6px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', boxSizing: 'border-box' };
const primaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' };
const errorStyle: Record<string, string> = { color: '#d32f2f', fontSize: '12px', marginBottom: '8px', padding: '4px' };
