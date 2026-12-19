import { useState, useEffect } from 'preact/hooks';
import type { DebugLogEntry } from '../../types';
import { sendMessage } from '../messaging';

interface Props {
  onBack: () => void;
}

const TYPE_COLORS: Record<string, string> = {
  autofill: '#1a73e8',
  dom_detection: '#7b1fa2',
  notification: '#f57c00',
  error: '#d32f2f',
  migration: '#00796b',
  encryption: '#5d4037',
  lock: '#455a64',
};

const OUTCOME_ICON: Record<string, string> = {
  success: '✅',
  failure: '❌',
};

export function NotificationHistory({ onBack }: Props) {
  const [entries, setEntries] = useState<DebugLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const res = await sendMessage<DebugLogEntry[]>('GET_DEBUG_LOG');
    setLoading(false);
    if (res.success && Array.isArray(res.data)) {
      setEntries((res.data as DebugLogEntry[]).reverse()); // newest first
    }
  }

  const fmt = (ts: number) => new Date(ts).toLocaleString('en-IN', { hour12: true });

  return (
    <div role="region" aria-label="Activity Log">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px' }}>Activity Log</h2>
        <span style={{ fontSize: '11px', color: '#888' }}>{entries.length} entries</span>
      </div>

      {loading && <p style={{ fontSize: '13px', color: '#666' }}>Loading…</p>}

      {!loading && entries.length === 0 && (
        <p style={{ fontSize: '12px', color: '#888', textAlign: 'center', padding: '20px' }}>
          No activity logged yet. Enable debug logging in Settings and visit IRCTC.
        </p>
      )}

      <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
        {entries.map((e, i) => (
          <div key={i} style={{
            padding: '6px 8px',
            marginBottom: '4px',
            borderRadius: '4px',
            background: e.outcome === 'failure' ? '#fff5f5' : '#fafafa',
            borderLeft: `3px solid ${TYPE_COLORS[e.actionType] ?? '#ccc'}`,
            fontSize: '11px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
              <span style={{ fontWeight: '600', color: TYPE_COLORS[e.actionType] ?? '#333' }}>
                {OUTCOME_ICON[e.outcome] ?? ''} [{e.actionType}]
              </span>
              <span style={{ color: '#aaa', fontSize: '10px' }}>{e.durationMs ? `${e.durationMs}ms` : ''}</span>
            </div>
            <div style={{ color: '#444', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{e.details}</div>
            <div style={{ color: '#bbb', fontSize: '9px', marginTop: '2px' }}>{fmt(e.timestamp)} · {e.targetPage}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
