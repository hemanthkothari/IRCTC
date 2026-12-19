import { describe, it, expect, beforeEach } from 'vitest';
import { ProfileManager, ProfileValidationError } from '../../src/profiles/profile-manager';
import { StorageManager, type ChromeStorageBackend } from '../../src/storage/storage-manager';
import type { BookingProfile } from '../../src/types/index';

// --- In-memory mock backend ---

function createMockBackend(): ChromeStorageBackend & { _store: Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    _store: store,
    async get(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      const result: Record<string, unknown> = {};
      for (const k of keyArr) {
        if (k in store) result[k] = store[k];
      }
      return result;
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
    async remove(keys: string | string[]) {
      const keyArr = typeof keys === 'string' ? [keys] : keys;
      for (const k of keyArr) delete store[k];
    },
    async clear() {
      for (const k of Object.keys(store)) delete store[k];
    },
    async getBytesInUse(_keys?: string | string[] | null) {
      return new TextEncoder().encode(JSON.stringify(store)).byteLength;
    },
  };
}

// --- Helper: valid profile factory ---

function makeProfile(overrides: Partial<BookingProfile> = {}): BookingProfile {
  return {
    id: 'profile-1',
    name: 'Test Profile',
    isDefault: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [
      {
        name: 'Alice',
        age: 30,
        gender: 'Female',
        berthPreference: 'Lower',
        foodChoice: 'Veg',
      },
    ],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: ['12301'],
    contact: { mobile: '9876543210', email: 'alice@example.com' },
    payment: { method: 'UPI' },
    ...overrides,
  };
}

describe('ProfileManager', () => {
  let backend: ReturnType<typeof createMockBackend>;
  let manager: ProfileManager;

  beforeEach(() => {
    backend = createMockBackend();
    const storage = new StorageManager(backend);
    manager = new ProfileManager(storage);
  });

  // --- Create ---

  describe('createProfile', () => {
    it('should store a valid profile', async () => {
      const profile = makeProfile();
      await manager.createProfile(profile);
      const retrieved = await manager.getProfile('profile-1');
      expect(retrieved.name).toBe('Test Profile');
    });

    it('should reject duplicate profile id', async () => {
      await manager.createProfile(makeProfile());
      await expect(manager.createProfile(makeProfile())).rejects.toThrow('already exists');
    });

    it('should reject invalid profile (missing name)', async () => {
      const bad = makeProfile({ name: '' });
      await expect(manager.createProfile(bad)).rejects.toThrow(ProfileValidationError);
    });

    it('should reject invalid profile (no passengers)', async () => {
      const bad = makeProfile({ passengers: [] });
      await expect(manager.createProfile(bad)).rejects.toThrow(ProfileValidationError);
    });
  });

  // --- Update ---

  describe('updateProfile', () => {
    it('should update an existing profile', async () => {
      await manager.createProfile(makeProfile());
      const updated = makeProfile({ name: 'Updated Name' });
      await manager.updateProfile('profile-1', updated);
      const retrieved = await manager.getProfile('profile-1');
      expect(retrieved.name).toBe('Updated Name');
    });

    it('should throw when updating a non-existent profile', async () => {
      await expect(
        manager.updateProfile('no-such-id', makeProfile({ id: 'no-such-id' })),
      ).rejects.toThrow('not found');
    });

    it('should reject invalid data on update', async () => {
      await manager.createProfile(makeProfile());
      const bad = makeProfile({ name: '   ' });
      await expect(manager.updateProfile('profile-1', bad)).rejects.toThrow(ProfileValidationError);
    });
  });

  // --- Delete ---

  describe('deleteProfile', () => {
    it('should delete an existing profile', async () => {
      await manager.createProfile(makeProfile());
      await manager.deleteProfile('profile-1');
      await expect(manager.getProfile('profile-1')).rejects.toThrow('not found');
    });

    it('should throw when deleting a non-existent profile', async () => {
      await expect(manager.deleteProfile('ghost')).rejects.toThrow('not found');
    });

    it('should clear default if deleted profile was the default', async () => {
      await manager.createProfile(makeProfile());
      await manager.setDefaultProfile('profile-1');
      await manager.deleteProfile('profile-1');
      const def = await manager.getDefaultProfile();
      expect(def).toBeNull();
    });
  });

  // --- Default profile ---

  describe('setDefaultProfile / getDefaultProfile', () => {
    it('should return null when no default is set', async () => {
      const def = await manager.getDefaultProfile();
      expect(def).toBeNull();
    });

    it('should set and retrieve the default profile', async () => {
      await manager.createProfile(makeProfile());
      await manager.setDefaultProfile('profile-1');
      const def = await manager.getDefaultProfile();
      expect(def).not.toBeNull();
      expect(def!.id).toBe('profile-1');
    });

    it('should throw when setting default to non-existent profile', async () => {
      await expect(manager.setDefaultProfile('no-such-id')).rejects.toThrow('not found');
    });

    it('should return null if default profile was deleted', async () => {
      await manager.createProfile(makeProfile());
      await manager.setDefaultProfile('profile-1');
      await manager.deleteProfile('profile-1');
      const def = await manager.getDefaultProfile();
      expect(def).toBeNull();
    });
  });

  // --- Validation errors prevent save ---

  describe('validation errors prevent save', () => {
    it('should not store a profile with validation errors', async () => {
      const bad = makeProfile({ name: '', passengers: [] });
      await expect(manager.createProfile(bad)).rejects.toThrow(ProfileValidationError);
      const list = await manager.listProfiles();
      expect(list).toHaveLength(0);
    });
  });

  // --- Export / Import ---

  describe('exportProfiles / importProfiles', () => {
    it('export excludes irctcUsername', async () => {
      const profile = makeProfile({ irctcUsername: 'myuser123' });
      await manager.createProfile(profile);

      const exported = await manager.exportProfiles();
      const parsed = JSON.parse(exported);
      expect(parsed['profile-1']).not.toHaveProperty('irctcUsername');
    });

    it('import restores all fields except irctcUsername', async () => {
      const profile = makeProfile({ irctcUsername: 'secret_user' });
      await manager.createProfile(profile);

      const exported = await manager.exportProfiles();

      // Clear and re-import
      await backend.clear();
      const result = await manager.importProfiles(exported);
      expect(result.imported).toBe(1);
      expect(result.errors).toHaveLength(0);

      const imported = await manager.getProfile('profile-1');
      expect(imported.name).toBe(profile.name);
      expect(imported.passengers).toEqual(profile.passengers);
      expect(imported.journey).toEqual(profile.journey);
      expect(imported.preferredTrains).toEqual(profile.preferredTrains);
      expect(imported.contact).toEqual(profile.contact);
      expect(imported.payment).toEqual(profile.payment);
      expect(imported.irctcUsername).toBeUndefined();
    });

    it('import skips invalid profiles and reports errors', async () => {
      // Manually craft invalid exported JSON (missing name)
      const badExport = JSON.stringify({
        'bad-1': {
          id: 'bad-1',
          name: '',
          isDefault: false,
          createdAt: 0,
          updatedAt: 0,
          passengers: [{ name: 'Bob', age: 25, gender: 'Male', berthPreference: 'Lower', foodChoice: 'Veg' }],
          journey: {
            sourceStation: { name: 'A', code: 'A' },
            destinationStation: { name: 'B', code: 'B' },
            preferredClass: '3A',
            preferredQuota: 'General',
          },
          preferredTrains: [],
          contact: { mobile: '1234567890', email: 'b@b.com' },
          payment: { method: 'UPI' },
        },
      });

      const result = await manager.importProfiles(badExport);
      expect(result.imported).toBe(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].id).toBe('bad-1');
    });
  });

  // --- listProfiles ---

  describe('listProfiles', () => {
    it('should return summaries of all profiles', async () => {
      await manager.createProfile(makeProfile({ id: 'p1', name: 'First' }));
      await manager.createProfile(makeProfile({ id: 'p2', name: 'Second' }));
      const list = await manager.listProfiles();
      expect(list).toHaveLength(2);
      expect(list.map(p => p.name).sort()).toEqual(['First', 'Second']);
    });

    it('should mark the default profile in summaries', async () => {
      await manager.createProfile(makeProfile({ id: 'p1' }));
      await manager.setDefaultProfile('p1');
      const list = await manager.listProfiles();
      expect(list[0].isDefault).toBe(true);
    });
  });
});
