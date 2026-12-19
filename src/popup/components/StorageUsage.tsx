import { useState, useEffect } from 'preact/hooks';
import type { StorageUsage as StorageUsageType } from '../../types';
import { messaging } from '../messaging';

export function StorageUsage() {
  const [usage, setUsage] = useState<StorageUsageType | null>(null);

  useEffect(() => {
    loadUsage();
  }, []);

  async function loadUsage() {
    const res = await messaging.checkStorage();
    if (res.success && res.data) {
      setUsage(res.data as StorageUsageType);
    }
  }

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (!usage) return null;

  const isWarning = usage.percentUsed > 80;

  return (
    <div
      role="status"
      aria-label="Storage usage"
      style={{
        padding: '8px',
        background: isWarning ? '#fff3cd' : '#f5f5f5',
        borderRadius: '4px',
        fontSize: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
        <span>Storage Used</span>
        <span>{formatBytes(usage.usedBytes)} / {formatBytes(usage.quotaBytes)}</span>
      </div>
      <div style={{ background: '#ddd', borderRadius: '2px', height: '6px', overflow: 'hidden' }}>
        <div
          role="progressbar"
          aria-valuenow={Math.round(usage.percentUsed)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Storage ${Math.round(usage.percentUsed)}% used`}
          style={{
            width: `${Math.min(usage.percentUsed, 100)}%`,
            height: '100%',
            background: isWarning ? '#f57c00' : '#4caf50',
            borderRadius: '2px',
            transition: 'width 0.3s',
          }}
        />
      </div>
      {isWarning && (
        <div style={{ color: '#e65100', marginTop: '4px', fontSize: '11px' }}>
          ⚠ Storage usage is high. Consider exporting and clearing old data.
        </div>
      )}
    </div>
  );
}
