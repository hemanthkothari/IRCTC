// ============================================================
// In-memory fake of the chrome.* APIs used by the extension.
// Owned by the core agent; other test suites may import it read-only.
//
//   const fc = createFakeChrome();
//   fc.platform        → Platform for createServiceWorker()
//   fc.install()       → also assigns globalThis.chrome (for code that reads it)
//   fc.clock.advance(ms)
// ============================================================

import type {
  Platform,
  TabInfo,
  MessageSenderLike,
  NotificationOptionsLike,
} from '../../src/background/platform';
import type { KVArea } from '../../src/storage/kv';

const webcrypto = globalThis.crypto;

export const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';
export const EXT_ORIGIN = `chrome-extension://${EXT_ID}/`;

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  return v;
}

export class FakeArea implements KVArea {
  data = new Map<string, unknown>();
  accessLevel: string | null = null;
  setCalls = 0;

  async get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    const list =
      keys === null || keys === undefined ? [...this.data.keys()] : Array.isArray(keys) ? keys : [keys];
    for (const k of list) if (this.data.has(k)) out[k] = structuredClone(this.data.get(k));
    return out;
  }
  async set(items: Record<string, unknown>): Promise<void> {
    this.setCalls++;
    // chrome.storage serializes values and does not keep object key order: emulate with sorted keys.
    for (const [k, v] of Object.entries(items)) this.data.set(k, sortKeys(structuredClone(v)));
  }
  async remove(keys: string | string[]): Promise<void> {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.data.delete(k);
  }
  async clear(): Promise<void> {
    this.data.clear();
  }
  async getBytesInUse(): Promise<number> {
    return JSON.stringify(Object.fromEntries(this.data)).length;
  }
  async setAccessLevel(o: { accessLevel: string }): Promise<void> {
    this.accessLevel = o.accessLevel;
  }
  /** Synchronous peek for assertions. */
  raw(key: string): unknown {
    return this.data.get(key);
  }
  dump(): string {
    return JSON.stringify(Object.fromEntries(this.data));
  }
}

export class FakeClock {
  constructor(public t = Date.UTC(2026, 11, 19, 3, 0, 0)) {}
  now = (): number => this.t;
  advance(ms: number): void {
    this.t += ms;
  }
  set(t: number): void {
    this.t = t;
  }
}

export interface FakeTab extends TabInfo {
  id: number;
  windowId: number;
  url: string;
  active: boolean;
}

export interface FakeChrome {
  platform: Platform;
  local: FakeArea;
  session: FakeArea;
  clock: FakeClock;
  alarms: Map<string, { name: string; scheduledTime: number }>;
  notifications: Array<{ id: string; options: NotificationOptionsLike }>;
  tabs: FakeTab[];
  sentToTabs: Array<{ tabId: number; message: unknown }>;
  focusedWindows: number[];
  fetchImpl: (url: string, init?: unknown) => Promise<{ headers: { get(n: string): string | null } }>;
  fetchCalls: Array<{ url: string; init?: unknown }>;
  popupSender(): MessageSenderLike;
  contentSender(url?: string, tabId?: number): MessageSenderLike;
  install(): void;
}

export function createFakeChrome(): FakeChrome {
  const local = new FakeArea();
  const session = new FakeArea();
  const clock = new FakeClock();
  const alarms = new Map<string, { name: string; scheduledTime: number }>();
  const notifications: FakeChrome['notifications'] = [];
  const tabs: FakeTab[] = [];
  const sentToTabs: FakeChrome['sentToTabs'] = [];
  const focusedWindows: number[] = [];
  const fetchCalls: FakeChrome['fetchCalls'] = [];
  let uuid = 0;

  const fc: FakeChrome = {
    local,
    session,
    clock,
    alarms,
    notifications,
    tabs,
    sentToTabs,
    focusedWindows,
    fetchCalls,
    fetchImpl: async () => ({
      headers: {
        get: (n: string) => (n.toLowerCase() === 'date' ? new Date(clock.now()).toUTCString() : null),
      },
    }),
    platform: undefined as unknown as Platform,
    popupSender: () => ({ id: EXT_ID, url: `${EXT_ORIGIN}popup.html`, origin: EXT_ORIGIN.slice(0, -1) }),
    contentSender: (url = 'https://www.irctc.co.in/nget/train-search', tabId = 1) => ({
      id: EXT_ID,
      url,
      frameId: 0,
      tab: { id: tabId, windowId: 10, url, active: true },
    }),
    install() {
      (globalThis as unknown as { chrome: unknown }).chrome = {
        storage: { local, session },
        runtime: fc.platform.runtime,
        alarms: fc.platform.alarms,
        notifications: fc.platform.notifications,
        tabs: fc.platform.tabs,
        windows: fc.platform.windows,
      };
    },
  };

  const matches = (pattern: string, url: string) =>
    url.startsWith(pattern.endsWith('*') ? pattern.slice(0, -1) : pattern);

  fc.platform = {
    local,
    session,
    clock,
    crypto: webcrypto as unknown as Platform['crypto'],
    randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    runtime: { id: EXT_ID, getURL: (p: string) => `${EXT_ORIGIN}${p}` },
    alarms: {
      create: (name, info) => {
        alarms.set(name, {
          name,
          scheduledTime: info.when ?? clock.now() + (info.delayInMinutes ?? 0) * 60_000,
        });
      },
      clear: async (name) => alarms.delete(name),
      getAll: async () => [...alarms.values()],
    },
    notifications: {
      create: (id, options) => {
        notifications.push({ id, options });
        return id;
      },
    },
    tabs: {
      query: async (q) => {
        let r = [...tabs];
        if (q.active !== undefined) r = r.filter((t) => t.active === q.active);
        if (q.url) {
          const pats = Array.isArray(q.url) ? q.url : [q.url];
          r = r.filter((t) => pats.some((p) => matches(p, t.url)));
        }
        return r.map((t) => ({ ...t }));
      },
      sendMessage: async (tabId, message) => {
        sentToTabs.push({ tabId, message });
        return { ok: true };
      },
      update: async (tabId, props) => {
        for (const t of tabs)
          if (t.windowId === tabs.find((x) => x.id === tabId)?.windowId)
            t.active = t.id === tabId && props.active;
        return {};
      },
    },
    windows: {
      update: async (windowId) => {
        focusedWindows.push(windowId);
        return {};
      },
    },
    fetch: (url, init) => {
      fetchCalls.push({ url, init });
      return fc.fetchImpl(url, init);
    },
  };
  return fc;
}

function b64(u: Uint8Array): string {
  let s = '';
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s);
}

/** Seed v1 `encryptedProfiles` (PBKDF2-SHA256 100k + AES-GCM, v1 format) + salt + defaultProfileId (deleted at startup now). */
export async function seedLegacyEncrypted(f: FakeChrome, pass: string, profiles: unknown[]): Promise<void> {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const mat = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    mat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const enc: Record<string, unknown> = {};
  for (const [i, p] of profiles.entries()) {
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await webcrypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(JSON.stringify(p)),
      ),
    );
    enc[`k${i}`] = { iv: b64(iv), ciphertext: b64(ct.slice(0, -16)), tag: b64(ct.slice(-16)) };
  }
  f.local.data.set('encryptedProfiles', enc);
  f.local.data.set('pbkdf2Salt', b64(salt));
  f.local.data.set('defaultProfileId', (profiles[0] as { id: string }).id);
  f.local.data.set('settings', { encryptionEnabled: true });
}
