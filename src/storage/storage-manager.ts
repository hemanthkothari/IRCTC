import type { StorageUsage } from '../types/index';

/**
 * Minimal interface for a chrome.storage.local-compatible backend.
 * Allows injecting a mock for testing.
 */
export interface ChromeStorageBackend {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear(): Promise<void>;
  getBytesInUse(keys?: string | string[] | null): Promise<number>;
}

/** Default quota for chrome.storage.local (10 MB). */
const DEFAULT_QUOTA_BYTES = 10 * 1024 * 1024;

/** Threshold percentage at which a storage warning is triggered. */
const QUOTA_WARNING_THRESHOLD = 80;

export class StorageManager {
  private backend: ChromeStorageBackend;
  private quotaBytes: number;

  constructor(backend?: ChromeStorageBackend, quotaBytes?: number) {
    this.backend = backend ?? (chrome?.storage?.local as unknown as ChromeStorageBackend);
    this.quotaBytes = quotaBytes ?? DEFAULT_QUOTA_BYTES;
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const result = await this.backend.get(key);
      const value = result[key];
      return value !== undefined ? (value as T) : null;
    } catch (error) {
      console.error(`StorageManager.get failed for key "${key}":`, error);
      return null;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    try {
      await this.backend.set({ [key]: value });
    } catch (error) {
      if (this.isQuotaExceededError(error)) {
        throw new StorageQuotaError(
          `Storage quota exceeded while writing key "${key}". Clear old profiles or debug logs to free space.`
        );
      }
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await this.backend.remove(key);
    } catch (error) {
      console.error(`StorageManager.remove failed for key "${key}":`, error);
      throw error;
    }
  }

  async clearAll(): Promise<void> {
    try {
      await this.backend.clear();
    } catch (error) {
      console.error('StorageManager.clearAll failed:', error);
      throw error;
    }
  }

  async getUsage(): Promise<StorageUsage> {
    try {
      const usedBytes = await this.backend.getBytesInUse(null);
      const quotaBytes = this.quotaBytes;
      const percentUsed = quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0;
      return { usedBytes, quotaBytes, percentUsed };
    } catch (error) {
      console.error('StorageManager.getUsage failed:', error);
      return { usedBytes: 0, quotaBytes: this.quotaBytes, percentUsed: 0 };
    }
  }

  /**
   * Check whether an estimated write of `estimatedBytes` would stay within quota.
   * Returns `true` if there is enough room, `false` otherwise.
   * Also returns `false` (with a console warning) when usage would exceed the 80% threshold.
   */
  async checkQuota(estimatedBytes: number): Promise<boolean> {
    const usage = await this.getUsage();
    const projectedUsed = usage.usedBytes + estimatedBytes;
    const projectedPercent = usage.quotaBytes > 0
      ? (projectedUsed / usage.quotaBytes) * 100
      : 0;

    if (projectedUsed > usage.quotaBytes) {
      return false;
    }

    if (projectedPercent > QUOTA_WARNING_THRESHOLD) {
      console.warn(
        `Storage usage will exceed ${QUOTA_WARNING_THRESHOLD}% after this write ` +
        `(${projectedPercent.toFixed(1)}%). Consider freeing space.`
      );
    }

    return true;
  }

  // ---- helpers ----

  private isQuotaExceededError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      return true;
    }
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      return msg.includes('quota') || msg.includes('storage');
    }
    return false;
  }
}

/** Custom error thrown when a write exceeds the storage quota. */
export class StorageQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageQuotaError';
  }
}
