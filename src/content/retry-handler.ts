import type { RetryOptions, RetryResult } from '../types/index';

export interface RetryHandler {
  executeWithRetry<T>(
    action: () => Promise<T>,
    options?: Partial<RetryOptions>
  ): Promise<RetryResult<T>>;
  isTransientError(error: Error): boolean;
  resetRetryState(actionKey: string): void;
}

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 2,
  delayMs: 3000,
};

/** Transient error patterns: network timeouts, 5xx, page load failures */
const TRANSIENT_PATTERNS = [
  /timeout/i,
  /network/i,
  /5\d{2}/,
  /page\s*load/i,
  /ERR_CONNECTION/i,
  /ERR_TIMED_OUT/i,
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /fetch\s*failed/i,
  /server\s*error/i,
];

export function createRetryHandler(
  delayFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): RetryHandler {
  const retryState = new Map<string, number>();

  function isTransientError(error: Error): boolean {
    const msg = error.message || '';
    return TRANSIENT_PATTERNS.some((pattern) => pattern.test(msg));
  }

  function resetRetryState(actionKey: string): void {
    retryState.delete(actionKey);
  }

  async function executeWithRetry<T>(
    action: () => Promise<T>,
    options?: Partial<RetryOptions>
  ): Promise<RetryResult<T>> {
    const opts: RetryOptions = { ...DEFAULT_OPTIONS, ...options };
    const actionKey = opts.actionKey ?? `__anonymous_${Date.now()}`;

    const previousAttempts = retryState.get(actionKey) ?? 0;
    if (previousAttempts >= opts.maxRetries + 1) {
      // Already exhausted retries for this key — prevent infinite loops
      return {
        success: false,
        attempts: previousAttempts,
        lastError: new Error(`Retries exhausted for action: ${actionKey}`),
      };
    }

    let attempts = 0;
    let lastError: Error | undefined;

    while (attempts <= opts.maxRetries) {
      const totalAttempts = previousAttempts + attempts;
      if (totalAttempts > opts.maxRetries) {
        break;
      }

      try {
        const data = await action();
        // Success — clear retry state
        retryState.delete(actionKey);
        return { success: true, data, attempts: attempts + 1 };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        attempts++;
        retryState.set(actionKey, previousAttempts + attempts);

        // Non-transient errors fail immediately
        if (!isTransientError(lastError)) {
          return { success: false, attempts, lastError };
        }

        // If we still have retries left, wait before next attempt
        if (attempts <= opts.maxRetries && previousAttempts + attempts <= opts.maxRetries) {
          await delayFn(opts.delayMs);
        }
      }
    }

    return { success: false, attempts, lastError };
  }

  return { executeWithRetry, isTransientError, resetRetryState };
}
