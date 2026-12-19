import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRetryHandler, type RetryHandler } from '../../src/content/retry-handler';

describe('RetryHandler', () => {
  let handler: RetryHandler;
  let delayFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    delayFn = vi.fn().mockResolvedValue(undefined);
    handler = createRetryHandler(delayFn);
  });

  describe('executeWithRetry', () => {
    it('returns immediately on successful action without retries', async () => {
      const action = vi.fn().mockResolvedValue('ok');

      const result = await handler.executeWithRetry(action, { actionKey: 'test' });

      expect(result.success).toBe(true);
      expect(result.data).toBe('ok');
      expect(result.attempts).toBe(1);
      expect(result.lastError).toBeUndefined();
      expect(action).toHaveBeenCalledTimes(1);
      expect(delayFn).not.toHaveBeenCalled();
    });

    it('retries transient errors up to maxRetries then fails', async () => {
      const action = vi.fn().mockRejectedValue(new Error('network timeout'));

      const result = await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 3000,
        actionKey: 'transient-test',
      });

      expect(result.success).toBe(false);
      expect(result.attempts).toBe(3); // 1 initial + 2 retries
      expect(result.lastError?.message).toBe('network timeout');
      expect(action).toHaveBeenCalledTimes(3);
      expect(delayFn).toHaveBeenCalledTimes(2);
      expect(delayFn).toHaveBeenCalledWith(3000);
    });

    it('fails immediately on non-transient error without retry', async () => {
      const action = vi.fn().mockRejectedValue(new Error('validation failed'));

      const result = await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 3000,
        actionKey: 'non-transient',
      });

      expect(result.success).toBe(false);
      expect(result.attempts).toBe(1);
      expect(result.lastError?.message).toBe('validation failed');
      expect(action).toHaveBeenCalledTimes(1);
      expect(delayFn).not.toHaveBeenCalled();
    });

    it('applies 3-second delay between retries', async () => {
      const action = vi.fn()
        .mockRejectedValueOnce(new Error('server error 500'))
        .mockResolvedValue('recovered');

      const result = await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 3000,
        actionKey: 'delay-test',
      });

      expect(result.success).toBe(true);
      expect(result.data).toBe('recovered');
      expect(result.attempts).toBe(2);
      expect(delayFn).toHaveBeenCalledTimes(1);
      expect(delayFn).toHaveBeenCalledWith(3000);
    });

    it('succeeds on second attempt after transient error', async () => {
      const action = vi.fn()
        .mockRejectedValueOnce(new Error('ERR_CONNECTION reset'))
        .mockResolvedValue('success');

      const result = await handler.executeWithRetry(action, { actionKey: 'recover' });

      expect(result.success).toBe(true);
      expect(result.data).toBe('success');
      expect(result.attempts).toBe(2);
    });

    it('tracks retry state per actionKey to prevent infinite loops', async () => {
      const action = vi.fn().mockRejectedValue(new Error('network timeout'));

      // First call exhausts retries
      await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 100,
        actionKey: 'loop-guard',
      });

      // Second call with same key should fail immediately
      const result = await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 100,
        actionKey: 'loop-guard',
      });

      expect(result.success).toBe(false);
      expect(result.lastError?.message).toContain('Retries exhausted');
    });

    it('resets retry state allowing fresh retries', async () => {
      const action = vi.fn().mockRejectedValue(new Error('network timeout'));

      await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 100,
        actionKey: 'reset-test',
      });

      handler.resetRetryState('reset-test');

      action.mockResolvedValue('fresh');
      const result = await handler.executeWithRetry(action, {
        maxRetries: 2,
        delayMs: 100,
        actionKey: 'reset-test',
      });

      expect(result.success).toBe(true);
      expect(result.data).toBe('fresh');
    });

    it('uses default options when none provided', async () => {
      const action = vi.fn().mockRejectedValue(new Error('fetch failed'));

      const result = await handler.executeWithRetry(action);

      expect(result.success).toBe(false);
      // Default maxRetries=2 → 3 total attempts
      expect(result.attempts).toBe(3);
      expect(delayFn).toHaveBeenCalledWith(3000);
    });
  });

  describe('isTransientError', () => {
    it.each([
      'network timeout',
      'Request timeout exceeded',
      'server error 500',
      'HTTP 502 Bad Gateway',
      'page load failure',
      'ERR_CONNECTION_RESET',
      'ERR_TIMED_OUT',
      'ECONNRESET',
      'ECONNREFUSED',
      'fetch failed',
      'Internal server error 503',
    ])('detects "%s" as transient', (msg) => {
      expect(handler.isTransientError(new Error(msg))).toBe(true);
    });

    it.each([
      'validation failed',
      'invalid input',
      'not found',
      'permission denied',
      'syntax error',
    ])('detects "%s" as non-transient', (msg) => {
      expect(handler.isTransientError(new Error(msg))).toBe(false);
    });
  });

  describe('resetRetryState', () => {
    it('clears state for a specific action key', async () => {
      const action = vi.fn().mockRejectedValue(new Error('timeout'));

      await handler.executeWithRetry(action, {
        maxRetries: 0,
        delayMs: 0,
        actionKey: 'clear-me',
      });

      handler.resetRetryState('clear-me');

      action.mockResolvedValue('ok');
      const result = await handler.executeWithRetry(action, { actionKey: 'clear-me' });
      expect(result.success).toBe(true);
    });

    it('is a no-op for unknown keys', () => {
      // Should not throw
      handler.resetRetryState('nonexistent');
    });
  });
});
