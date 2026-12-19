// Unit tests for Debug Logger
// Requirements: 15.1, 15.2, 15.3, 15.5

import { describe, it, expect, beforeEach } from 'vitest';
import { createDebugLogger, type DebugLogger } from '../../src/logging/debug-logger';

describe('DebugLogger', () => {
  let logger: DebugLogger;

  beforeEach(() => {
    logger = createDebugLogger(['John Doe', '9876543210', 'john@example.com'], true);
  });

  // --- Log entry creation ---

  describe('log entry creation', () => {
    it('creates an entry with id, timestamp, and all provided fields', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'filled source station field',
        durationMs: 150,
      });

      const entries = logger.getEntries();
      expect(entries).toHaveLength(1);

      const entry = entries[0];
      expect(entry.id).toBeTruthy();
      expect(entry.timestamp).toBeGreaterThan(0);
      expect(entry.actionType).toBe('autofill');
      expect(entry.targetPage).toBe('/nget/train-search');
      expect(entry.outcome).toBe('success');
      expect(entry.details).toBe('filled source station field');
      expect(entry.durationMs).toBe(150);
    });

    it('creates an entry without optional durationMs', () => {
      logger.log({
        actionType: 'error',
        targetPage: '/nget/booking/psgn',
        outcome: 'failure',
        details: 'field not found',
      });

      const entries = logger.getEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].durationMs).toBeUndefined();
    });

    it('assigns unique ids to each entry', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'action 1',
      });
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'action 2',
      });

      const entries = logger.getEntries();
      expect(entries[0].id).not.toBe(entries[1].id);
    });
  });

  // --- PII redaction ---

  describe('PII redaction applied to details field', () => {
    it('redacts known PII patterns from details', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/booking/psgn',
        outcome: 'success',
        details: 'Filled name field with John Doe',
      });

      const entries = logger.getEntries();
      expect(entries[0].details).not.toContain('John Doe');
      expect(entries[0].details).toContain('[REDACTED]');
    });

    it('redacts phone numbers from details', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/booking/psgn',
        outcome: 'success',
        details: 'Filled mobile with 9876543210',
      });

      const entries = logger.getEntries();
      expect(entries[0].details).not.toContain('9876543210');
      expect(entries[0].details).toContain('[REDACTED]');
    });

    it('redacts email addresses from details', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/booking/psgn',
        outcome: 'success',
        details: 'Filled email with john@example.com',
      });

      const entries = logger.getEntries();
      expect(entries[0].details).not.toContain('john@example.com');
      expect(entries[0].details).toContain('[REDACTED]');
    });

    it('preserves non-PII portions of details', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/booking/psgn',
        outcome: 'success',
        details: 'Filled name field with John Doe successfully',
      });

      const entries = logger.getEntries();
      expect(entries[0].details).toContain('Filled name field with');
      expect(entries[0].details).toContain('successfully');
    });
  });

  // --- Export as JSON ---

  describe('exportAsJSON', () => {
    it('produces valid JSON', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'test export',
      });

      const json = logger.exportAsJSON();
      const parsed = JSON.parse(json);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].actionType).toBe('autofill');
    });

    it('produces valid JSON for empty log', () => {
      const json = logger.exportAsJSON();
      const parsed = JSON.parse(json);
      expect(parsed).toEqual([]);
    });

    it('exported JSON contains all entry fields', () => {
      logger.log({
        actionType: 'dom_detection',
        targetPage: '/nget/payment',
        outcome: 'failure',
        details: 'payment form not found',
        durationMs: 500,
      });

      const json = logger.exportAsJSON();
      const parsed = JSON.parse(json);
      const entry = parsed[0];

      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('timestamp');
      expect(entry).toHaveProperty('actionType', 'dom_detection');
      expect(entry).toHaveProperty('targetPage', '/nget/payment');
      expect(entry).toHaveProperty('outcome', 'failure');
      expect(entry).toHaveProperty('details');
      expect(entry).toHaveProperty('durationMs', 500);
    });
  });

  // --- Enable/disable toggle ---

  describe('enable/disable toggle', () => {
    it('isEnabled returns initial state', () => {
      const enabledLogger = createDebugLogger([], true);
      expect(enabledLogger.isEnabled()).toBe(true);

      const disabledLogger = createDebugLogger([], false);
      expect(disabledLogger.isEnabled()).toBe(false);
    });

    it('setEnabled toggles logging on and off', () => {
      const l = createDebugLogger([], false);
      expect(l.isEnabled()).toBe(false);

      l.setEnabled(true);
      expect(l.isEnabled()).toBe(true);

      l.setEnabled(false);
      expect(l.isEnabled()).toBe(false);
    });

    it('does not log entries when disabled', () => {
      const l = createDebugLogger([], false);
      l.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'should not appear',
      });

      expect(l.getEntries()).toHaveLength(0);
    });

    it('logs entries after being enabled', () => {
      const l = createDebugLogger([], false);
      l.setEnabled(true);

      l.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'should appear',
      });

      expect(l.getEntries()).toHaveLength(1);
    });

    it('stops logging after being disabled', () => {
      const l = createDebugLogger([], true);
      l.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'entry 1',
      });

      l.setEnabled(false);
      l.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'entry 2',
      });

      expect(l.getEntries()).toHaveLength(1);
    });
  });

  // --- Clear ---

  describe('clear', () => {
    it('removes all entries', () => {
      logger.log({
        actionType: 'autofill',
        targetPage: '/nget/train-search',
        outcome: 'success',
        details: 'entry 1',
      });
      logger.log({
        actionType: 'error',
        targetPage: '/nget/payment',
        outcome: 'failure',
        details: 'entry 2',
      });

      expect(logger.getEntries()).toHaveLength(2);
      logger.clear();
      expect(logger.getEntries()).toHaveLength(0);
    });
  });

  // --- Circular buffer ---

  describe('circular buffer', () => {
    it('evicts oldest entries when exceeding 500', () => {
      for (let i = 0; i < 510; i++) {
        logger.log({
          actionType: 'autofill',
          targetPage: '/nget/train-search',
          outcome: 'success',
          details: `action ${i}`,
        });
      }

      const entries = logger.getEntries();
      expect(entries).toHaveLength(500);
      // First entry should be action 10 (oldest 10 evicted)
      expect(entries[0].details).toBe('action 10');
      // Last entry should be action 509
      expect(entries[499].details).toBe('action 509');
    });
  });
});
