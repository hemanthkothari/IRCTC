// ============================================================
// IRCTC Booking Extension — Shared Types and Data Models
// ============================================================

// --- Booking Profile & Passenger Types ---

export interface BookingProfile {
  id: string;                    // UUID
  name: string;                  // Profile display name
  isDefault: boolean;
  autoFillEnabled: boolean;      // Whether this profile is used for auto-fill
  createdAt: number;             // Unix timestamp
  updatedAt: number;

  passengers: Passenger[];       // 1–6 passengers

  journey: JourneyPreferences;
  preferredTrains: string[];     // Train numbers e.g. ["12301", "12952"]
  contact: ContactDetails;
  payment: PaymentPreferences;
  bookingOptions: BookingOptions;
  irctcUsername?: string;        // Encrypted when encryption enabled, plaintext when disabled
  irctcPassword?: string;        // Per-profile IRCTC password (overrides global)
}

export interface BookingOptions {
  autoUpgradation: boolean;      // "Consider for Auto Upgradation" checkbox
  confirmBerthsOnly: boolean;    // "Book only if confirm berths are allotted" checkbox
}

export interface Passenger {
  name: string;
  age: number;                   // 0–125
  gender: 'Male' | 'Female' | 'Transgender';
  berthPreference: BerthPreference;
  foodChoice: 'Veg' | 'Non-Veg' | 'Veg with Egg' | 'Jain' | 'No Food';
  idProof?: IDProof;
}

export type BerthPreference =
  | 'Lower' | 'Middle' | 'Upper'
  | 'Side Lower' | 'Side Upper'
  | 'Window Side' | 'Cabin' | 'Coupe'
  | 'No Preference' | 'No Berth Required';

export interface IDProof {
  type: 'Aadhaar' | 'Passport' | 'Voter ID' | 'PAN Card' | 'Driving License' | 'Student ID';
  number: string;
}

export interface JourneyPreferences {
  sourceStation: Station;
  destinationStation: Station;
  preferredClass: TrainClass;
  preferredQuota: Quota;
  departureDate?: string;  // DD/MM/YYYY format
}

export interface Station {
  name: string;    // e.g. "NEW DELHI"
  code: string;    // e.g. "NDLS"
}

export type TrainClass = '1A' | '2A' | '3A' | '3E' | 'SL' | 'CC' | 'EC' | 'EV' | '2S' | 'FC';

export type Quota =
  | 'General' | 'Tatkal' | 'Premium Tatkal'
  | 'Ladies' | 'Lower Berth' | 'Senior Citizen'
  | 'Physically Handicapped' | 'Defence'
  | 'Foreign Tourist' | 'Duty Pass';

export interface ContactDetails {
  mobile: string;
  email: string;
}

export interface PaymentPreferences {
  method: 'UPI' | 'Net Banking' | 'Credit Card' | 'Debit Card' | 'Wallet';
  paymentType?: 'BHIM/UPI/USSD' | 'Non Banking/Wallets' | 'Debit/Credit Card' | 'International Cards';
  gateway?: string;  // e.g. "PAYTM", "PHONEPE", "GPAY", "SBI", "HDFC", etc.
}

// --- Encryption Types ---

export interface EncryptedPayload {
  iv: string;         // Base64-encoded IV
  ciphertext: string; // Base64-encoded ciphertext
  tag: string;        // Base64-encoded auth tag (GCM)
}

export interface EncryptedExport {
  salt: string;        // Base64-encoded PBKDF2 salt for export key derivation
  iterations: number;  // PBKDF2 iteration count (100,000)
  iv: string;
  ciphertext: string;
  version: number;     // Export format version
}

// --- Extension Settings & Stored Data ---

export interface ExtensionSettings {
  encryptionEnabled: boolean;      // Default: false
  autoFillSearch: boolean;         // Default: true
  autoFillPassenger: boolean;      // Default: true
  autoFillPayment: boolean;        // Default: true
  notificationsEnabled: boolean;   // Default: true
  captchaAudioEnabled: boolean;    // Default: true
  debugLoggingEnabled: boolean;    // Default: false
  trainHighlighting: boolean;      // Default: true
  typingSpeedPreset: TypingSpeedPreset; // Default: 'medium'
  interactionDelay: {
    keystrokeMin: number;          // Default: 80 (matches 'medium' preset)
    keystrokeMax: number;          // Default: 180
    fieldMin: number;              // Default: 400
    fieldMax: number;              // Default: 800
  };
  tatkalMode: {
    enabled: boolean;
    quotaType: 'Tatkal' | 'Premium Tatkal';
    classType: 'AC' | 'NonAC';
  };
  globalIrctcUsername?: string;    // Global IRCTC username inherited by profiles without one
  globalIrctcPassword?: string;    // Global IRCTC password (never exported, used only for login auto-fill)
  globalMobile?: string;           // Global mobile number inherited by profiles
  globalEmail?: string;            // Global email inherited by profiles
  globalPaymentMethod?: 'UPI' | 'Net Banking' | 'Credit Card' | 'Debit Card' | 'Wallet';
  globalPaymentType?: 'BHIM/UPI/USSD' | 'Non Banking/Wallets' | 'Debit/Credit Card' | 'International Cards';
  globalPaymentGateway?: string;
  globalAutoUpgradation?: boolean; // Default: true
  globalConfirmBerthsOnly?: boolean; // Default: false
  autoClickLogin?: boolean;          // Auto-click login button after filling credentials
  autoClickSearch?: boolean;         // Auto-click search button after filling search form
}

export interface StoredData {
  schemaVersion: number;           // Current: 1
  pbkdf2Salt: string | null;      // Base64-encoded salt; null when encryption disabled
  encryptedProfiles: {             // profileId → encrypted profile JSON (encryption enabled)
    [profileId: string]: EncryptedPayload;
  };
  plaintextProfiles: {             // profileId → plaintext profile JSON (encryption disabled)
    [profileId: string]: BookingProfile;
  };
  defaultProfileId: string | null;
  settings: ExtensionSettings;
  debugLog: DebugLogEntry[];
  notificationHistory: NotificationEntry[];
  activeTabLock?: {                // Persistent lock state (source of truth)
    tabId: number;
    timestamp: number;             // Updated on each heartbeat; stale if >5s old
  };
}

// --- Debug Logging Types ---

export interface DebugLogEntry {
  id: string;
  timestamp: number;
  actionType: 'autofill' | 'dom_detection' | 'notification' | 'error' | 'migration' | 'encryption' | 'lock';
  targetPage: string;
  outcome: 'success' | 'failure';
  details: string;       // PII-redacted
  durationMs?: number;
}

// --- Notification Types ---

export interface NotificationEntry {
  timestamp: number;
  message: string;
  type: NotificationType;
  page: string;
}

export type NotificationType = 'info' | 'warning' | 'error' | 'success';

export interface NotificationAction {
  label: string;
  callback: () => void;
}

// --- Auto-Fill Types ---

export interface AutoFillSettings {
  keystrokeDelayMin: number;    // Default: 50ms
  keystrokeDelayMax: number;    // Default: 200ms
  fieldDelayMin: number;        // Default: 300ms
  fieldDelayMax: number;        // Default: 800ms
  typingSpeedPreset: TypingSpeedPreset; // Default: 'medium'
  tatkalMode: boolean;          // Uses min delays when true
  autocompleteTimeout: number;  // Default: 3000ms
}

export type TypingSpeedPreset = 'slow' | 'medium' | 'fast' | 'instant' | 'custom';

// Preset → delay range mapping
export const TYPING_SPEED_PRESETS: Record<Exclude<TypingSpeedPreset, 'custom'>, {
  keystrokeMin: number; keystrokeMax: number;
  fieldMin: number; fieldMax: number;
}> = {
  slow:    { keystrokeMin: 150, keystrokeMax: 300, fieldMin: 600, fieldMax: 1200 },
  medium:  { keystrokeMin: 80,  keystrokeMax: 180, fieldMin: 400, fieldMax: 800 },
  fast:    { keystrokeMin: 30,  keystrokeMax: 80,  fieldMin: 200, fieldMax: 400 },
  instant: { keystrokeMin: 0,   keystrokeMax: 0,   fieldMin: 0,   fieldMax: 0 },
};

export interface FillResult {
  success: boolean;
  filledFields: string[];
  skippedFields: string[];
  durationMs: number;
  warnings: string[];
}

// --- Page Detection Types ---

export type PageType = 'login' | 'search' | 'passenger' | 'payment' | 'confirmation' | 'unknown';

export type CaptchaType = 'image' | 'text';

export interface DetectedFields {
  found: Map<string, HTMLElement>;
  missing: string[];
}

// --- Validation Types ---

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

export interface ValidationError {
  field: string;
  message: string;
  passengerIndex?: number;
}

// --- Migration Types ---

export interface MigrationResult {
  success: boolean;
  migratedCount: number;
  backupCreated: boolean;
  errors: string[];
}

// --- Storage Types ---

export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
}

// --- Messaging Types ---

export type MessageType =
  | 'DERIVE_KEY'
  | 'LOCK'
  | 'GET_PROFILE'
  | 'LIST_PROFILES'
  | 'SAVE_PROFILE'
  | 'DELETE_PROFILE'
  | 'SET_DEFAULT_PROFILE'
  | 'GET_DEFAULT_PROFILE'
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'GET_DEBUG_LOG'
  | 'EXPORT_DEBUG_LOG'
  | 'LOG_ACTION'
  | 'CHECK_STORAGE'
  | 'EXPORT_PROFILES'
  | 'IMPORT_PROFILES'
  | 'GET_LOCK_STATUS';

export interface ExtensionMessage {
  type: MessageType;
  payload?: unknown;
}

export interface ExtensionResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// --- Tab Lock Types ---

export type LockMessage =
  | { type: 'LOCK_ACQUIRED'; tabId: number; timestamp: number }
  | { type: 'HEARTBEAT'; tabId: number; timestamp: number }
  | { type: 'LOCK_RELEASED'; tabId: number }
  | { type: 'TRANSFER_REQUEST'; fromTabId: number; toTabId: number };

// --- Retry Types ---

export interface RetryOptions {
  maxRetries: number;       // Default: 2
  delayMs: number;          // Default: 3000
  actionKey?: string;       // Unique key to track retry state
}

export interface RetryResult<T = unknown> {
  success: boolean;
  data?: T;
  attempts: number;
  lastError?: Error;
}
