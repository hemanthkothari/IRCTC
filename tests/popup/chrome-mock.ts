// Fake chrome APIs + an in-memory service worker / content script that answer per contract.
import { vi } from 'vitest';
import type { PopupToSW, PageStatus, Reply, ToContent } from '../../src/types/messages';
import {
  DEFAULT_SETTINGS_V2,
  type BookingProfileV2,
  type FillPreviewItem,
  type FillReport,
  type ProfileSummary,
  type SavedPassenger,
  type SettingsV2,
  type TatkalStatus,
  type VaultGlobals,
  type VaultStatus,
} from '../../src/types/model';

export interface FakeState {
  vault: VaultStatus;
  profiles: Record<string, BookingProfileV2>;
  passengers: Record<string, SavedPassenger>;
  activeProfileId: string | null;
  settings: SettingsV2;
  globals: VaultGlobals;
  tatkal: TatkalStatus;
  tabUrl: string | undefined;
  page: PageStatus | null;
  preview: FillPreviewItem[];
  report: FillReport;
}

type Handler = (msg: PopupToSW, s: FakeState) => Reply<unknown> | undefined;
type ContentHandler = (msg: ToContent, s: FakeState) => Reply<unknown> | undefined;

export interface FakeChrome {
  state: FakeState;
  swCalls: PopupToSW[];
  contentCalls: ToContent[];
  /** Override SW responses (return undefined to fall through to default). */
  onSW: (h: Handler) => void;
  onContent: (h: ContentHandler) => void;
  calls: (type: string) => PopupToSW[];
  tabsCreate: ReturnType<typeof vi.fn>;
}

export const passenger = (over: Partial<SavedPassenger> = {}): SavedPassenger => ({
  id: 'p1',
  name: 'Asha Rao',
  age: 34,
  gender: 'Female',
  berthPreference: 'Lower',
  foodChoice: 'Veg',
  nationality: 'IN',
  updatedAt: 1,
  ...over,
});

export const profile = (over: Partial<BookingProfileV2> = {}): BookingProfileV2 => ({
  id: 'pr1',
  name: 'Home trip',
  createdAt: 1,
  updatedAt: 1,
  passengerIds: ['p1'],
  journey: {
    sourceStation: { code: 'NDLS', name: 'New Delhi' },
    destinationStation: { code: 'MMCT', name: 'Mumbai Central' },
    preferredClass: '3A',
    preferredQuota: 'General',
  },
  preferredTrains: ['12951'],
  contact: { mobile: '', email: '' },
  payment: { method: '' },
  bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
  irctcUsername: '',
  ...over,
});

function summary(p: BookingProfileV2, s: FakeState): ProfileSummary {
  return {
    id: p.id,
    name: p.name,
    route: `${p.journey.sourceStation.code} → ${p.journey.destinationStation.code}`,
    travelClass: p.journey.preferredClass,
    quota: p.journey.preferredQuota,
    passengerCount: p.passengerIds.length,
    isActive: s.activeProfileId === p.id,
    warnings: [],
  };
}

export function installChrome(init: Partial<FakeState> = {}): FakeChrome {
  const state: FakeState = {
    // Saved data is plain storage: there is never a passphrase or lock.
    vault: { setUp: true, protected: false, unlocked: true, autoLockAt: null, pendingNotices: [] },
    profiles: { pr1: profile() },
    passengers: { p1: passenger() },
    activeProfileId: 'pr1',
    settings: { ...DEFAULT_SETTINGS_V2 },
    globals: {
      irctcUsername: 'asha_r',
      irctcPassword: '',
      mobile: '9876543210',
      email: 'a@example.com',
      payment: { method: 'UPI' },
      bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
    },
    tatkal: {
      clockOffsetMs: 1200,
      lastSyncedAt: null,
      nextOpenings: [],
      checklist: [],
      remindersEnabled: false,
    },
    tabUrl: 'https://www.irctc.co.in/nget/booking/psgninput',
    page: {
      page: 'passenger',
      url: 'https://www.irctc.co.in/nget/booking/psgninput',
      fillable: true,
      captchaVisible: false,
      loggedIn: true,
    },
    preview: [],
    report: {
      page: 'passenger',
      filled: 9,
      skipped: 1,
      failed: 0,
      items: [{ key: 'passenger[1].age', label: 'Age', status: 'skipped', reason: 'userEdited' }],
      durationMs: 40,
      undoAvailable: true,
    },
    ...init,
  };
  const swCalls: PopupToSW[] = [];
  const contentCalls: ToContent[] = [];
  const swOverrides: Handler[] = [];
  const contentOverrides: ContentHandler[] = [];
  const ok = <T>(data: T): Reply<T> => ({ ok: true, data });
  const needsVault = new Set([
    'LIST_PROFILES',
    'GET_PROFILE',
    'SAVE_PROFILE',
    'LIST_PASSENGERS',
    'SAVE_PASSENGER',
    'GET_GLOBALS',
    'SAVE_GLOBALS',
    'SET_ACTIVE_PROFILE',
  ]);

  const sw = (msg: PopupToSW): Reply<unknown> => {
    for (const h of swOverrides) {
      const r = h(msg, state);
      if (r) return r;
    }
    if (needsVault.has(msg.type)) {
      if (!state.vault.setUp) return { ok: false, error: 'NOT_SET_UP' };
    }
    switch (msg.type) {
      case 'VAULT_STATUS':
        return ok(state.vault);
      case 'VAULT_SETUP':
        state.vault = { ...state.vault, setUp: true, unlocked: true, protected: false };
        return ok(state.vault);
      case 'LIST_PROFILES':
        return ok(Object.values(state.profiles).map((p) => summary(p, state)));
      case 'GET_PROFILE':
        return state.profiles[msg.id] ? ok(state.profiles[msg.id]) : { ok: false, error: 'NOT_FOUND' };
      case 'SAVE_PROFILE':
        state.profiles[msg.profile.id] = { ...msg.profile, updatedAt: Date.now() };
        return ok(state.profiles[msg.profile.id]);
      case 'DELETE_PROFILE':
        delete state.profiles[msg.id];
        return ok(null);
      case 'SET_ACTIVE_PROFILE':
        state.activeProfileId = msg.id;
        return ok(null);
      case 'LIST_PASSENGERS':
        return ok(Object.values(state.passengers));
      case 'SAVE_PASSENGER':
        state.passengers[msg.passenger.id] = msg.passenger;
        return ok(msg.passenger);
      case 'DELETE_PASSENGER':
        delete state.passengers[msg.id];
        return ok(null);
      case 'GET_SETTINGS':
        return ok(state.settings);
      case 'SAVE_SETTINGS':
        state.settings = msg.settings;
        return ok(null);
      case 'GET_GLOBALS':
        return ok(state.globals);
      case 'SAVE_GLOBALS':
        state.globals = msg.globals;
        return ok(null);
      case 'EXPORT_BACKUP':
        return ok({
          filename: 'copilot-backup.json',
          json: JSON.stringify(
            { format: 'irctc-copilot-backup', v: 3, encrypted: false, data: { vault: {}, settings: {} } },
            null,
            2,
          ),
        });
      case 'TATKAL_STATUS':
      case 'TATKAL_RESYNC_CLOCK':
        return ok(state.tatkal);
      case 'TATKAL_SET_REMINDERS':
        state.tatkal = { ...state.tatkal, remindersEnabled: msg.enabled };
        return ok(state.tatkal);
      case 'GET_DIAGNOSTICS':
        return ok({ log: [], storage: { usedBytes: 2048, quotaBytes: 10485760, percentUsed: 0.02 } });
      case 'WIPE_ALL':
        state.vault = {
          setUp: false,
          protected: false,
          unlocked: false,
          autoLockAt: null,
          pendingNotices: [],
        };
        state.profiles = {};
        state.passengers = {};
        return ok(null);
      default:
        return ok(null);
    }
  };

  const content = (msg: ToContent): Reply<unknown> => {
    for (const h of contentOverrides) {
      const r = h(msg, state);
      if (r) return r;
    }
    switch (msg.type) {
      case 'GET_PAGE_STATUS':
        return state.page ? ok(state.page) : { ok: false, error: 'INTERNAL' };
      case 'PREVIEW_FILL':
        return ok(state.preview);
      case 'APPLY_FILL':
      case 'UNDO_FILL':
        return ok(state.report);
      default:
        return ok(null);
    }
  };

  if (typeof URL.createObjectURL !== 'function') {
    Object.assign(URL, { createObjectURL: () => 'blob:fake', revokeObjectURL: () => undefined });
  }
  const tabsCreate = vi.fn();
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: vi.fn(async (msg: PopupToSW) => {
        swCalls.push(JSON.parse(JSON.stringify(msg)));
        return sw(msg);
      }),
      getManifest: () => ({ version: '2.0.0' }),
    },
    tabs: {
      query: vi.fn(async () => [{ id: 7, url: state.tabUrl }]),
      sendMessage: vi.fn(async (_id: number, msg: ToContent) => {
        contentCalls.push(msg);
        return content(msg);
      }),
      create: tabsCreate,
    },
    commands: {
      getAll: vi.fn(async () => [{ name: 'fill-page', shortcut: 'Alt+Shift+F' }]),
    },
  });

  return {
    state,
    swCalls,
    contentCalls,
    onSW: (h) => swOverrides.push(h),
    onContent: (h) => contentOverrides.push(h),
    calls: (type) => swCalls.filter((c) => c.type === type),
    tabsCreate,
  };
}
