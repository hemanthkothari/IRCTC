import { useState } from 'preact/hooks';
import { messaging } from '../messaging';

interface UnlockScreenProps {
  onUnlocked: () => void;
}

export function UnlockScreen({ onUnlocked }: UnlockScreenProps) {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!passphrase) {
      setError('Please enter your passphrase');
      return;
    }

    setError('');
    setLoading(true);
    const res = await messaging.deriveKey(passphrase);
    setLoading(false);

    if (res.success) {
      onUnlocked();
    } else {
      setError(res.error ?? 'Wrong passphrase. Please try again.');
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSubmit();
    }
  };

  return (
    <div role="region" aria-label="Unlock Screen">
      <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>🔒 Unlock Extension</h2>
      <p style={{ fontSize: '13px', marginBottom: '12px', color: '#555' }}>
        Enter your passphrase to unlock your encrypted booking data.
      </p>
      <div style={{ marginBottom: '8px' }}>
        <label htmlFor="unlock-passphrase" style={labelStyle}>Passphrase</label>
        <input
          id="unlock-passphrase"
          type="password"
          value={passphrase}
          onInput={(e) => setPassphrase((e.target as HTMLInputElement).value)}
          onKeyDown={handleKeyDown}
          aria-required="true"
          aria-describedby={error ? 'unlock-error' : undefined}
          autoFocus
          style={inputStyle}
        />
      </div>
      {error && (
        <div id="unlock-error" role="alert" style={errorStyle}>
          {error}
        </div>
      )}
      <button
        type="button"
        aria-label="Unlock"
        onClick={handleSubmit}
        disabled={loading}
        style={primaryBtnStyle}
      >
        {loading ? 'Unlocking…' : 'Unlock'}
      </button>
    </div>
  );
}

const labelStyle: Record<string, string> = { display: 'block', fontSize: '12px', fontWeight: '600', marginBottom: '2px' };
const inputStyle: Record<string, string> = { width: '100%', padding: '8px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '14px', boxSizing: 'border-box' };
const primaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', marginTop: '4px' };
const errorStyle: Record<string, string> = { color: '#d32f2f', fontSize: '12px', marginBottom: '8px', padding: '4px' };
