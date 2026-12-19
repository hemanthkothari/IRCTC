import { useState, useEffect, useRef } from 'preact/hooks';

interface CountdownTimerProps {
  classType: 'AC' | 'NonAC';
  quotaType: 'Tatkal' | 'Premium Tatkal';
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function getCurrentIST(): Date {
  const now = new Date();
  return new Date(now.getTime() + IST_OFFSET_MS + now.getTimezoneOffset() * 60 * 1000);
}

function getOpeningTimeIST(classType: 'AC' | 'NonAC'): { hours: number; minutes: number } {
  // Both Tatkal and Premium Tatkal open at same time per class
  return classType === 'AC' ? { hours: 10, minutes: 0 } : { hours: 11, minutes: 0 };
}

function getTimeRemainingMs(classType: 'AC' | 'NonAC'): number {
  const ist = getCurrentIST();
  const opening = getOpeningTimeIST(classType);
  const target = new Date(ist);
  target.setHours(opening.hours, opening.minutes, 0, 0);

  if (ist >= target) {
    // Window already open today
    return 0;
  }
  return target.getTime() - ist.getTime();
}

function formatTime(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function CountdownTimer({ classType }: CountdownTimerProps) {
  const [remaining, setRemaining] = useState(() => getTimeRemainingMs(classType));
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setRemaining(getTimeRemainingMs(classType));
    intervalRef.current = setInterval(() => {
      setRemaining(getTimeRemainingMs(classType));
    }, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [classType]);

  const isOpen = remaining <= 0;
  const opening = getOpeningTimeIST(classType);

  return (
    <div
      role="timer"
      aria-label={`Tatkal countdown for ${classType} class`}
      aria-live="polite"
      style={{
        padding: '12px',
        background: isOpen ? '#e8f5e9' : '#fff3e0',
        borderRadius: '6px',
        textAlign: 'center',
      }}
    >
      {isOpen ? (
        <div>
          <div style={{ fontSize: '16px', fontWeight: '600', color: '#2e7d32' }}>
            ✅ Booking Window Open
          </div>
          <div style={{ fontSize: '12px', color: '#555', marginTop: '4px' }}>
            {classType} Tatkal window is currently open
          </div>
        </div>
      ) : (
        <div>
          <div style={{ fontSize: '12px', color: '#666', marginBottom: '4px' }}>
            {classType} opens at {opening.hours}:{String(opening.minutes).padStart(2, '0')} AM IST
          </div>
          <div style={{ fontSize: '28px', fontWeight: '700', fontFamily: 'monospace', color: '#e65100' }}>
            {formatTime(remaining)}
          </div>
          <div style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>
            Time remaining
          </div>
        </div>
      )}
    </div>
  );
}
