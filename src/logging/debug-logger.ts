// ============================================================
// Debug Logger — Circular buffer logger with PII redaction
// ============================================================

import { DebugLogEntry } from '../types/index';
import { redactPII } from './pii-redactor';

const MAX_ENTRIES = 500;

export interface DebugLogger {
  log(entry: Omit<DebugLogEntry, 'id' | 'timestamp'>): void;
  getEntries(): DebugLogEntry[];
  exportAsJSON(): string;
  clear(): void;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
}

/** Generate a simple unique id */
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createDebugLogger(
  knownPIIPatterns: string[] = [],
  enabled = false,
): DebugLogger {
  let _enabled = enabled;
  const _entries: DebugLogEntry[] = [];

  return {
    log(entry: Omit<DebugLogEntry, 'id' | 'timestamp'>): void {
      if (!_enabled) return;

      const fullEntry: DebugLogEntry = {
        id: generateId(),
        timestamp: Date.now(),
        actionType: entry.actionType,
        targetPage: entry.targetPage,
        outcome: entry.outcome,
        details: redactPII(entry.details, knownPIIPatterns),
        ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
      };

      _entries.push(fullEntry);

      // Evict oldest entries when exceeding the buffer limit
      while (_entries.length > MAX_ENTRIES) {
        _entries.shift();
      }
    },

    getEntries(): DebugLogEntry[] {
      return [..._entries];
    },

    exportAsJSON(): string {
      return JSON.stringify(_entries, null, 2);
    },

    clear(): void {
      _entries.length = 0;
    },

    isEnabled(): boolean {
      return _enabled;
    },

    setEnabled(enabled: boolean): void {
      _enabled = enabled;
    },
  };
}
