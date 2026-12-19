import type {
  BookingProfile,
  ValidationResult,
  MigrationResult,
} from '../types/index';
import type { StorageManager } from '../storage/storage-manager';
import { validateProfile } from './profile-validator';

/** Summary view of a profile for list display. */
export interface ProfileSummary {
  id: string;
  name: string;
  isDefault: boolean;
  passengerCount: number;
  autoFillEnabled: boolean;
}

const PROFILES_KEY = 'profiles';
const DEFAULT_PROFILE_KEY = 'defaultProfileId';

export class ProfileManager {
  private storage: StorageManager;

  constructor(storage: StorageManager) {
    this.storage = storage;
  }

  async createProfile(profile: BookingProfile): Promise<void> {
    const validation = this.validateProfile(profile);
    if (!validation.valid) {
      throw new ProfileValidationError(
        'Profile validation failed',
        validation.errors,
      );
    }

    const profiles = await this.loadProfiles();
    if (profiles[profile.id]) {
      throw new Error(`Profile with id "${profile.id}" already exists`);
    }

    profiles[profile.id] = profile;
    await this.saveProfiles(profiles);
  }

  async updateProfile(id: string, profile: BookingProfile): Promise<void> {
    const validation = this.validateProfile(profile);
    if (!validation.valid) {
      throw new ProfileValidationError(
        'Profile validation failed',
        validation.errors,
      );
    }

    const profiles = await this.loadProfiles();
    if (!profiles[id]) {
      throw new Error(`Profile with id "${id}" not found`);
    }

    profiles[id] = { ...profile, id, updatedAt: Date.now() };
    await this.saveProfiles(profiles);
  }

  async deleteProfile(id: string): Promise<void> {
    const profiles = await this.loadProfiles();
    if (!profiles[id]) {
      throw new Error(`Profile with id "${id}" not found`);
    }

    delete profiles[id];
    await this.saveProfiles(profiles);

    // Clear default if the deleted profile was the default
    const defaultId = await this.storage.get<string>(DEFAULT_PROFILE_KEY);
    if (defaultId === id) {
      await this.storage.set(DEFAULT_PROFILE_KEY, null);
    }
  }

  async getProfile(id: string): Promise<BookingProfile> {
    const profiles = await this.loadProfiles();
    const profile = profiles[id];
    if (!profile) {
      throw new Error(`Profile with id "${id}" not found`);
    }
    return profile;
  }

  async listProfiles(): Promise<ProfileSummary[]> {
    const profiles = await this.loadProfiles();
    const defaultId = await this.storage.get<string>(DEFAULT_PROFILE_KEY);

    return Object.values(profiles).map((p) => ({
      id: p.id,
      name: p.name,
      isDefault: p.id === defaultId,
      passengerCount: p.passengers.length,
      autoFillEnabled: p.autoFillEnabled !== false,
    }));
  }

  async setDefaultProfile(id: string): Promise<void> {
    const profiles = await this.loadProfiles();
    if (!profiles[id]) {
      throw new Error(`Profile with id "${id}" not found`);
    }
    await this.storage.set(DEFAULT_PROFILE_KEY, id);
  }

  async getDefaultProfile(): Promise<BookingProfile | null> {
    const defaultId = await this.storage.get<string>(DEFAULT_PROFILE_KEY);
    if (!defaultId) {
      return null;
    }

    const profiles = await this.loadProfiles();
    return profiles[defaultId] ?? null;
  }

  validateProfile(profile: BookingProfile): ValidationResult {
    return validateProfile(profile);
  }

  /**
   * Export profiles as a JSON string, excluding irctcUsername from each profile.
   */
  async exportProfiles(): Promise<string> {
    const profiles = await this.loadProfiles();
    const sanitized: Record<string, Omit<BookingProfile, 'irctcUsername'>> = {};

    for (const [id, profile] of Object.entries(profiles)) {
      const { irctcUsername, ...rest } = profile;
      sanitized[id] = rest;
    }

    return JSON.stringify(sanitized);
  }

  /**
   * Import profiles from a JSON string. Each profile is validated before storing.
   * Invalid profiles are skipped and their errors collected.
   */
  async importProfiles(json: string): Promise<{ imported: number; errors: Array<{ id: string; errors: ValidationResult['errors'] }> }> {
    const parsed = JSON.parse(json) as Record<string, BookingProfile>;
    const existingProfiles = await this.loadProfiles();
    const importErrors: Array<{ id: string; errors: ValidationResult['errors'] }> = [];
    let importedCount = 0;

    for (const [id, profile] of Object.entries(parsed)) {
      const profileWithId = { ...profile, id };
      const validation = this.validateProfile(profileWithId);
      if (!validation.valid) {
        importErrors.push({ id, errors: validation.errors });
        continue;
      }
      existingProfiles[id] = profileWithId;
      importedCount++;
    }

    await this.saveProfiles(existingProfiles);

    return { imported: importedCount, errors: importErrors };
  }

  async migrateProfiles(
    _fromVersion: number,
    _toVersion: number,
  ): Promise<MigrationResult> {
    // Migration logic will be implemented by the schema migrator task.
    // This is a placeholder that reports no migration needed.
    return {
      success: true,
      migratedCount: 0,
      backupCreated: false,
      errors: [],
    };
  }

  // --- Private helpers ---

  private async loadProfiles(): Promise<Record<string, BookingProfile>> {
    const profiles = await this.storage.get<Record<string, BookingProfile>>(PROFILES_KEY);
    return profiles ?? {};
  }

  private async saveProfiles(profiles: Record<string, BookingProfile>): Promise<void> {
    await this.storage.set(PROFILES_KEY, profiles);
  }
}

/** Error thrown when profile validation fails. */
export class ProfileValidationError extends Error {
  public readonly validationErrors: ValidationResult['errors'];

  constructor(message: string, errors: ValidationResult['errors']) {
    super(message);
    this.name = 'ProfileValidationError';
    this.validationErrors = errors;
  }
}
