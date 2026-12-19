// Minimal chrome.runtime / chrome.storage stub for content-script tests.
import type { ChromeLike } from '../../src/content/bootstrap';
import type { FillData, Reply } from '../../src/types/messages';
import type { FillPageType } from '../../src/types/model';

type Listener = Parameters<ChromeLike['runtime']['onMessage']['addListener']>[0];
type StorageListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

export interface ChromeStub extends ChromeLike {
  sent: unknown[];
  listeners: Listener[];
  /** Deliver a message as if from the popup/SW; resolves with the sendResponse value. */
  dispatch(msg: unknown, senderId?: string): Promise<unknown>;
  setFillData(fn: (page: FillPageType) => Reply<FillData>): void;
  storageData: Record<string, unknown>;
  /** Fire chrome.storage.onChanged as the browser would. */
  emitStorage(changes: Record<string, { newValue?: unknown }>, area?: string): void;
  invalidate(): void;
}

export function createChromeStub(
  init: { settings?: unknown; fillData?: (page: FillPageType) => Reply<FillData> } = {},
): ChromeStub {
  let fill = init.fillData ?? (() => ({ ok: false, error: 'NOT_SET_UP' }) as Reply<FillData>);
  const storageData: Record<string, unknown> = init.settings ? { settings: init.settings } : {};
  let storageListeners: StorageListener[] = [];
  const stub: ChromeStub = {
    sent: [],
    listeners: [],
    storageData,
    runtime: {
      id: 'test-extension-id',
      async sendMessage(msg: unknown) {
        stub.sent.push(msg);
        const m = msg as { type: string; page?: FillPageType };
        if (m.type === 'GET_FILL_DATA') return fill(m.page!);
        return { ok: true, data: null };
      },
      onMessage: {
        addListener: (fn) => void stub.listeners.push(fn),
        removeListener: (fn) => void (stub.listeners = stub.listeners.filter((l) => l !== fn)),
      },
    },
    storage: {
      local: { get: async (key: string) => (key in storageData ? { [key]: storageData[key] } : {}) },
      onChanged: {
        addListener: (fn: StorageListener) => void storageListeners.push(fn),
        removeListener: (fn: StorageListener) =>
          void (storageListeners = storageListeners.filter((l) => l !== fn)),
      },
    },
    dispatch(msg, senderId = 'test-extension-id') {
      return new Promise((resolve) => {
        let async = false;
        for (const l of stub.listeners) {
          const r = l(msg, { id: senderId }, resolve);
          if (r === true) async = true;
        }
        if (!async && !stub.listeners.length) resolve(undefined);
      });
    },
    emitStorage(changes, area = 'local') {
      for (const l of storageListeners) l(changes, area);
    },
    setFillData(fn) {
      fill = fn;
    },
    invalidate() {
      stub.runtime.id = undefined;
    },
  };
  return stub;
}
