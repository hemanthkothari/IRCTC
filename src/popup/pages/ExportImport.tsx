import { useState } from 'preact/hooks';
import { sendMessage } from '../messaging';

interface ExportImportProps {
  onBack: () => void;
}

export function ExportImport({ onBack }: ExportImportProps) {
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [importData, setImportData] = useState('');

  const handleExportAll = async () => {
    setLoading(true);
    try {
      // Get everything from chrome.storage.local
      const allData = await new Promise<Record<string, unknown>>((resolve) => {
        chrome.storage.local.get(null, (items) => resolve(items));
      });
      const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `irctc-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus('✓ All data exported');
    } catch {
      setStatus('Export failed');
    }
    setLoading(false);
  };

  const handleImportAll = async () => {
    if (!importData.trim()) { setStatus('Select a file first'); return; }
    setLoading(true);
    try {
      const parsed = JSON.parse(importData);
      await new Promise<void>((resolve, reject) => {
        try {
          chrome.storage.local.set(parsed, () => resolve());
        } catch (e) { reject(e); }
      });
      setStatus('✓ All data restored. Reloading…');
      setImportData('');
      // Reload popup to pick up restored settings
      setTimeout(() => window.location.reload(), 1000);
    } catch {
      setStatus('Import failed — invalid file');
    }
    setLoading(false);
  };

  const handleFileSelect = (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => setImportData(reader.result as string);
      reader.readAsText(file);
    }
  };

  const handleExportDebugLog = async () => {
    setLoading(true);
    const res = await sendMessage('EXPORT_DEBUG_LOG');
    setLoading(false);
    if (res.success && res.data) {
      const blob = new Blob([typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `irctc-debug-log-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus('✓ Debug log exported');
    } else {
      setStatus('Failed to export debug log');
    }
  };

  return (
    <div role="region" aria-label="Export and Import">
      <h2 style={{ margin: '0 0 12px', fontSize: '16px' }}>Backup / Restore</h2>

      {/* Export All */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Export All Data</legend>
        <p style={{ fontSize: '11px', color: '#666', margin: '0 0 8px' }}>
          Exports all profiles, settings, credentials, and preferences as a JSON file.
        </p>
        <button type="button" onClick={handleExportAll} disabled={loading} style={primaryBtnStyle}>
          {loading ? 'Exporting…' : '📥 Export Everything'}
        </button>
      </fieldset>

      {/* Import All */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Import / Restore</legend>
        <p style={{ fontSize: '11px', color: '#666', margin: '0 0 8px' }}>
          Restores all data from a previously exported backup file.
        </p>
        <div style={{ marginBottom: '6px' }}>
          <input type="file" accept=".json" onChange={handleFileSelect} aria-label="Select backup file" style={{ fontSize: '12px' }} />
        </div>
        <button type="button" onClick={handleImportAll} disabled={loading || !importData} style={primaryBtnStyle}>
          {loading ? 'Importing…' : '📤 Import & Restore'}
        </button>
      </fieldset>

      {/* Debug Log */}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Debug Log</legend>
        <button type="button" onClick={handleExportDebugLog} disabled={loading} style={smallBtnStyle}>
          Export Debug Log
        </button>
      </fieldset>

      {status && (
        <div role="status" style={{ fontSize: '12px', marginTop: '8px', color: status.includes('fail') || status.includes('Failed') ? '#d32f2f' : '#2e7d32' }}>
          {status}
        </div>
      )}
    </div>
  );
}

const sectionStyle: Record<string, string> = { border: '1px solid #ddd', borderRadius: '4px', padding: '8px', marginBottom: '10px' };
const legendStyle: Record<string, string> = { fontSize: '13px', fontWeight: '600' };
const primaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' };
const smallBtnStyle: Record<string, string> = { padding: '4px 8px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', fontSize: '11px' };
