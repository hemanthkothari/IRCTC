# Technical Design Document: IRCTC Booking Extension

## Overview

This document describes the technical design for a Chrome/Edge Manifest V3 browser extension that assists users in booking train tickets on the IRCTC NGET website. The extension injects content scripts into IRCTC pages to auto-fill forms, highlight preferred trains, manage booking profiles, and provide notifications throughout the booking flow. All user data is stored locally with AES-256 encryption, and the extension never transmits data to external servers.

The extension follows a layered architecture: a background service worker manages state and encryption, a popup UI handles profile and settings management, and content scripts interact with the IRCTC DOM. A human-like interaction engine ensures auto-fill actions mimic realistic typing to avoid anti-bot detection.

### Key Design Decisions

1. **Manifest V3**: Uses service workers instead of persistent background pages. Manifest V3 service workers can be terminated after ~30 seconds of inactivity. The derived encryption key material (raw AES-256 key bytes) is persisted in `chrome.storage.session` so it survives service worker restarts within the same browser session. On browser restart, the session storage is cleared and the user must re-enter their passphrase. The `CryptoKey` object itself is non-serializable, so the raw key material is exported via `crypto.subtle.exportKey('raw', key)` before storing, and re-imported via `crypto.subtle.importKey` on service worker wake-up.
2. **Single-tab lock**: Uses BroadcastChannel API with a heartbeat mechanism to ensure only one IRCTC tab runs content scripts at a time.
3. **Encryption at rest**: All PII is encrypted with AES-256-GCM using a key derived via PBKDF2 from the user's passphrase. The passphrase is never stored. Encryption can be toggled off in settings, in which case profile data is stored in plaintext (simpler setup, no passphrase needed). A warning is shown when encryption is disabled.
4. **Human-like interaction**: The auto-fill engine dispatches realistic DOM event sequences with configurable randomized delays between keystrokes and fields.
5. **Schema versioning**: Profile data includes a schema version number, and the extension performs automatic migration with optional backup on version upgrades.

## Architecture

```mermaid
graph TB
    subgraph "Browser Extension (Manifest V3)"
        SW[Service Worker<br/>Background Script]
        PU[Popup UI<br/>React/Preact]
        CS[Content Script<br/>IRCTC Page Injection]
    end

    subgraph "Browser APIs"
        LS[chrome.storage.local]
        SS[chrome.storage.session]
        MSG[chrome.runtime messaging]
        BC[BroadcastChannel API]
        NOTIF[chrome.notifications]
        TABS[chrome.tabs]
    end

    subgraph "IRCTC Website"
        DOM[IRCTC NGET DOM]
        AC[Station Autocomplete]
        CAPTCHA[Captcha Elements]
    end

    PU -->|chrome.runtime.sendMessage| SW
    SW -->|Response| PU
    CS -->|chrome.runtime.sendMessage| SW
    SW -->|Response| CS
    SW --> LS
    SW --> SS
    CS --> DOM
    CS --> AC
    CS --> CAPTCHA
    CS -->|BroadcastChannel| BC
    SW --> NOTIF
    SW --> TABS
    PU --> LS
```

### Communication Flow

```mermaid
sequenceDiagram
    participant User
    participant Popup as Popup UI
    participant SW as Service Worker
    participant CS as Content Script
    participant DOM as IRCTC DOM

    User->>Popup: Enter passphrase
    Popup->>SW: deriveKey(passphrase)
    SW->>SW: PBKDF2 → AES key
    SW->>SW: Export raw key → chrome.storage.session
    SW-->>Popup: Key ready

    User->>Popup: Select profile & trigger auto-fill
    Popup->>SW: getDecryptedProfile(profileId)
    SW->>SW: Decrypt profile data
    SW-->>CS: Profile data (via messaging)

    CS->>CS: Detect page type (search/passenger/payment)
    CS->>DOM: Auto-fill with interaction delays
    DOM-->>CS: Autocomplete dropdown appears
    CS->>DOM: Select matching station entry
    CS-->>SW: Log action to debug log
```

### Extension Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Installed: First install
    Installed --> SetupWizard: Open popup
    SetupWizard --> EncryptionCheck: Profile created
    EncryptionCheck --> Locked: Encryption enabled → passphrase created
    EncryptionCheck --> Active: Encryption disabled → skip passphrase
    Locked --> Unlocked: Passphrase entered
    Unlocked --> Active: Profile selected
    Active --> AutoFilling: Page detected
    AutoFilling --> Active: Fill complete
    Active --> Locked: Browser restart (encryption enabled, session storage cleared)
    Active --> Active: Browser restart (encryption disabled, no unlock needed)
    Locked --> Unlocked: Re-enter passphrase
```

## Components and Interfaces

### 1. Service Worker (Background Script)

**File:** `src/background/service-worker.ts`

Responsibilities:
- Derives the AES-256 encryption key from the user's passphrase (when encryption is enabled)
- Persists raw key material in `chrome.storage.session` to survive service worker termination within the same browser session (Manifest V3 service workers can be killed after ~30s of inactivity)
- On wake-up, checks `chrome.storage.session` for existing key material and re-imports it via `crypto.subtle.importKey` — no passphrase re-entry needed unless the browser was restarted
- When encryption is disabled, reads/writes profile data as plaintext JSON without key derivation or encryption
- Encrypts/decrypts profile data on read/write (when encryption is enabled)
- Manages schema migration on extension update
- Handles message routing between popup and content scripts
- Manages debug log storage
- Monitors storage quota

**Key Interfaces:**

```typescript
// Message types between components
type MessageType =
  | 'DERIVE_KEY'
  | 'LOCK'
  | 'GET_PROFILE'
  | 'SAVE_PROFILE'
  | 'DELETE_PROFILE'
  | 'SET_DEFAULT_PROFILE'
  | 'GET_SETTINGS'
  | 'SAVE_SETTINGS'
  | 'GET_DEBUG_LOG'
  | 'EXPORT_DEBUG_LOG'
  | 'LOG_ACTION'
  | 'CHECK_STORAGE'
  | 'EXPORT_PROFILES'
  | 'IMPORT_PROFILES'
  | 'GET_LOCK_STATUS';

interface ExtensionMessage {
  type: MessageType;
  payload?: unknown;
}

interface ExtensionResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
```

### 2. Crypto Module

**File:** `src/crypto/crypto.ts`

Responsibilities:
- PBKDF2 key derivation from passphrase (100,000 iterations, random salt)
- AES-256-GCM encryption and decryption of profile data
- Export file encryption/decryption with separate export password (also using PBKDF2 with 100,000 iterations for export key derivation)
- Export/import of raw key material for `chrome.storage.session` persistence
- When encryption is disabled (`encryptionEnabled: false`), the crypto module is bypassed entirely — profile data is serialized/deserialized as plain JSON without encryption

```typescript
interface CryptoModule {
  deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey>;
  generateSalt(): Uint8Array;
  encrypt(key: CryptoKey, plaintext: string): Promise<EncryptedPayload>;
  decrypt(key: CryptoKey, payload: EncryptedPayload): Promise<string>;
  encryptExport(data: string, exportPassword: string): Promise<EncryptedExport>;
  decryptExport(encrypted: EncryptedExport, exportPassword: string): Promise<string>;
  exportKeyMaterial(key: CryptoKey): Promise<ArrayBuffer>;       // Export raw key bytes for session storage
  importKeyMaterial(rawKey: ArrayBuffer): Promise<CryptoKey>;    // Re-import raw key bytes on SW wake-up
  /** Re-encrypt all plaintext profiles (including irctcUsername) when encryption is toggled on */
  encryptAllProfiles(key: CryptoKey, profiles: Record<string, BookingProfile>): Promise<Record<string, EncryptedPayload>>;
  /** Decrypt all encrypted profiles (including irctcUsername) when encryption is toggled off */
  decryptAllProfiles(key: CryptoKey, profiles: Record<string, EncryptedPayload>): Promise<Record<string, BookingProfile>>;
}

interface EncryptedPayload {
  iv: string;       // Base64-encoded IV
  ciphertext: string; // Base64-encoded ciphertext
  tag: string;       // Base64-encoded auth tag (GCM)
}

interface EncryptedExport {
  salt: string;      // Base64-encoded PBKDF2 salt for export key derivation
  iterations: number; // PBKDF2 iteration count (100,000)
  iv: string;
  ciphertext: string;
  version: number;   // Export format version
}
```

### 3. Profile Manager

**File:** `src/profiles/profile-manager.ts`

Responsibilities:
- CRUD operations on booking profiles
- Profile validation (required fields, passenger limits, child logic)
- Default profile management
- Schema migration

```typescript
interface ProfileManager {
  createProfile(profile: BookingProfile): Promise<void>;
  updateProfile(id: string, profile: BookingProfile): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  getProfile(id: string): Promise<BookingProfile>;
  listProfiles(): Promise<ProfileSummary[]>;
  setDefaultProfile(id: string): Promise<void>;
  getDefaultProfile(): Promise<BookingProfile | null>;
  validateProfile(profile: BookingProfile): ValidationResult;
  migrateProfiles(fromVersion: number, toVersion: number): Promise<MigrationResult>;
}

interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

interface ValidationError {
  field: string;
  message: string;
  passengerIndex?: number;
}

interface MigrationResult {
  success: boolean;
  migratedCount: number;
  backupCreated: boolean;
  errors: string[];
}
```

### 4. Auto-Fill Engine

**File:** `src/autofill/autofill-engine.ts`

Responsibilities:
- Detects IRCTC page type (login, search, passenger, payment)
- Fills form fields with human-like interaction delays
- Dispatches realistic DOM event sequences
- Handles station autocomplete interaction
- Measures and logs fill duration

```typescript
interface AutoFillEngine {
  detectPageType(): PageType;
  fillSearchForm(profile: BookingProfile, settings: AutoFillSettings): Promise<FillResult>;
  fillPassengerForm(profile: BookingProfile, settings: AutoFillSettings): Promise<FillResult>;
  selectPaymentMethod(method: PaymentMethod): Promise<FillResult>;
  fillLoginUsername(username: string): Promise<FillResult>;
  fillStationField(field: HTMLInputElement, station: Station, settings: AutoFillSettings): Promise<FillResult>;
}

type PageType = 'login' | 'search' | 'passenger' | 'payment' | 'confirmation' | 'unknown';

interface FillResult {
  success: boolean;
  filledFields: string[];
  skippedFields: string[];
  durationMs: number;
  warnings: string[];
}

interface AutoFillSettings {
  keystrokeDelayMin: number;  // Default: 50ms
  keystrokeDelayMax: number;  // Default: 200ms
  fieldDelayMin: number;      // Default: 300ms
  fieldDelayMax: number;      // Default: 800ms
  typingSpeedPreset: TypingSpeedPreset; // Default: 'medium'
  tatkalMode: boolean;        // Uses min delays when true
  autocompleteTimeout: number; // Default: 3000ms
}

type TypingSpeedPreset = 'slow' | 'medium' | 'fast' | 'instant' | 'custom';

// Preset → delay range mapping
const TYPING_SPEED_PRESETS: Record<Exclude<TypingSpeedPreset, 'custom'>, {
  keystrokeMin: number; keystrokeMax: number;
  fieldMin: number; fieldMax: number;
}> = {
  slow:    { keystrokeMin: 150, keystrokeMax: 300, fieldMin: 600, fieldMax: 1200 },
  medium:  { keystrokeMin: 80,  keystrokeMax: 180, fieldMin: 400, fieldMax: 800 },
  fast:    { keystrokeMin: 30,  keystrokeMax: 80,  fieldMin: 200, fieldMax: 400 },
  instant: { keystrokeMin: 0,   keystrokeMax: 0,   fieldMin: 0,   fieldMax: 0 },
};
```

### 5. DOM Interaction Module

**File:** `src/autofill/dom-interaction.ts`

Responsibilities:
- Simulates realistic DOM event sequences (focus → keydown → keypress → input → keyup → change → blur)
- Types characters with randomized delays
- Selects dropdown options
- Applies visual indicators to auto-filled fields

**Critical Implementation Note — Angular Change Detection:**
IRCTC's NGET UI is Angular-based. Setting input values via direct DOM manipulation (`element.value = 'x'`) will NOT trigger Angular's change detection or ngModel bindings. After setting a value or typing a character, the module MUST dispatch `new Event('input', { bubbles: true })` on the element to trigger Angular's `ngModel` / reactive form bindings. The full event sequence for each character must include this `input` event:
1. `focus` (on first character only)
2. `keydown` with the character's key code
3. Set `element.value` to the updated string
4. `dispatchEvent(new Event('input', { bubbles: true }))` — triggers Angular change detection
5. `keyup` with the character's key code
6. After the final character: `change` event, then `blur`

Without the bubbling `input` event, Angular form controls will not register the value change, and form validation / submission will fail silently.

```typescript
interface DOMInteraction {
  typeText(element: HTMLInputElement, text: string, delayRange: [number, number]): Promise<void>;
  selectDropdownOption(dropdown: HTMLElement, value: string): Promise<boolean>;
  clickElement(element: HTMLElement): Promise<void>;
  setSelectValue(select: HTMLSelectElement, value: string): Promise<void>;
  markAutoFilled(element: HTMLElement): void;
  waitForElement(selector: string, timeoutMs: number): Promise<HTMLElement | null>;
  waitForAutocomplete(timeoutMs: number): Promise<HTMLElement | null>;
}
```

### 6. Interaction Delay Calculator

**File:** `src/autofill/delay-calculator.ts`

Pure function module for computing randomized delays. Supports typing speed presets that map to predefined delay ranges.

```typescript
interface DelayCalculator {
  keystrokeDelay(settings: AutoFillSettings): number;
  fieldDelay(settings: AutoFillSettings): number;
  estimateTotalDuration(passengerCount: number, settings: AutoFillSettings): number;
  /** Resolve a typing speed preset to its delay range values */
  resolvePreset(preset: Exclude<TypingSpeedPreset, 'custom'>): { keystrokeMin: number; keystrokeMax: number; fieldMin: number; fieldMax: number };
}

function randomDelay(min: number, max: number): number;
```

### 7. Page Detector

**File:** `src/content/page-detector.ts`

Responsibilities:
- Detects NGET UI via Angular DOM markers
- Identifies current page type
- Detects captcha elements via MutationObserver
- Detects old IRCTC UI and language

```typescript
interface PageDetector {
  isNGETUI(): boolean;
  detectLanguage(): 'en' | 'hi' | 'other';
  getPageType(): PageType;
  observeCaptcha(callback: (type: CaptchaType) => void): MutationObserver;
  detectFormFields(pageType: PageType): DetectedFields;
}

type CaptchaType = 'image' | 'text';

interface DetectedFields {
  found: Map<string, HTMLElement>;
  missing: string[];
}
```

### 8. Active Tab Lock Manager

**File:** `src/content/tab-lock.ts`

Responsibilities:
- Acquires/releases tab lock via BroadcastChannel for real-time coordination between tabs
- Persists lock state to `chrome.storage.local` as the source of truth (survives service worker restarts)
- Heartbeat mechanism (every 2 seconds) to detect stale locks
- Stale lock detection (5-second timeout)
- Transfer session between tabs

**Dual Mechanism Design:** BroadcastChannel provides ephemeral, real-time coordination between open tabs. `chrome.storage.local` (`activeTabLock` in StoredData) provides persistent lock state that survives service worker restarts and enables stale lock detection. On lock acquisition, both BroadcastChannel and storage are updated. On service worker wake-up, the storage lock is checked first; if the stored lock's timestamp is stale (>5s old), it is considered released. BroadcastChannel is the fast path for active tabs; storage is the fallback source of truth.

```typescript
interface TabLockManager {
  acquireLock(): Promise<boolean>;
  releaseLock(): void;
  isLockHeld(): boolean;
  transferLock(toTabId: number): Promise<void>;
  onLockLost(callback: () => void): void;
  onLockAvailable(callback: () => void): void;
}

// BroadcastChannel message types
type LockMessage =
  | { type: 'LOCK_ACQUIRED'; tabId: number; timestamp: number }
  | { type: 'HEARTBEAT'; tabId: number; timestamp: number }
  | { type: 'LOCK_RELEASED'; tabId: number }
  | { type: 'TRANSFER_REQUEST'; fromTabId: number; toTabId: number };
```

### 9. Notification Manager

**File:** `src/notifications/notification-manager.ts`

Responsibilities:
- Displays in-page notification banners (ARIA live regions)
- Browser notifications for captcha alerts
- Audio notifications for captcha
- Notification history storage

```typescript
interface NotificationManager {
  showBanner(message: string, type: NotificationType, actions?: NotificationAction[]): void;
  showCaptchaAlert(captchaType: CaptchaType): void;
  dismissBanner(): void;
  getHistory(): NotificationEntry[];
  clearHistory(): void;
}

type NotificationType = 'info' | 'warning' | 'error' | 'success';

interface NotificationAction {
  label: string;
  callback: () => void;
}

interface NotificationEntry {
  timestamp: number;
  message: string;
  type: NotificationType;
  page: string;
}
```

### 10. Debug Logger

**File:** `src/logging/debug-logger.ts`

Responsibilities:
- Structured logging with PII redaction
- Circular buffer of 500 entries
- Export as JSON

```typescript
interface DebugLogger {
  log(entry: Omit<DebugLogEntry, 'id' | 'timestamp'>): void;
  getEntries(): DebugLogEntry[];
  exportAsJSON(): string;
  clear(): void;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
}

interface DebugLogEntry {
  id: string;
  timestamp: number;
  actionType: 'autofill' | 'dom_detection' | 'notification' | 'error' | 'migration' | 'encryption' | 'lock';
  targetPage: string;
  outcome: 'success' | 'failure';
  details: string;       // PII-redacted
  durationMs?: number;
}
```

### 11. PII Redactor

**File:** `src/logging/pii-redactor.ts`

Pure function that strips PII from log strings.

```typescript
function redactPII(input: string, knownPIIPatterns: string[]): string;
```

### 12. Storage Manager

**File:** `src/storage/storage-manager.ts`

Responsibilities:
- Wraps chrome.storage.local with quota checking
- Monitors usage percentage
- Handles quota exceeded errors gracefully

```typescript
interface StorageManager {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  clearAll(): Promise<void>;
  getUsage(): Promise<StorageUsage>;
  checkQuota(estimatedBytes: number): Promise<boolean>;
}

interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
}
```

### 13. Schema Migrator

**File:** `src/migration/schema-migrator.ts`

Responsibilities:
- Detects schema version mismatch
- Runs migration functions in sequence
- Creates pre-migration backup when space allows
- Rolls back on failure

```typescript
interface SchemaMigrator {
  getCurrentVersion(): number;
  getStoredVersion(): Promise<number>;
  needsMigration(): Promise<boolean>;
  migrate(): Promise<MigrationResult>;
  rollback(backupKey: string): Promise<void>;
}

type MigrationFn = (data: unknown) => unknown;

// Registry of migrations: version → migration function
const migrations: Map<number, MigrationFn>;
```

### 14. Popup UI

**File:** `src/popup/` (React/Preact components)

Pages:
- **Setup Wizard**: First-time profile setup; passphrase creation (if encryption enabled) or skip (if encryption disabled)
- **Unlock Screen**: Passphrase entry after browser restart (only shown when encryption is enabled)
- **Profile List**: View/edit/delete profiles, set default
- **Profile Editor**: Create/edit profile with passenger details, journey preferences, preferred trains, ID proof
- **Settings**: Toggle auto-fill features, encryption on/off toggle (with warning), typing speed control (Slow/Medium/Fast/Instant presets + custom raw delay values), notification preferences, debug logging toggle, storage usage display
- **Tatkal Mode**: Enable/disable Tatkal/Premium Tatkal, countdown timer
- **Notification History**: View past booking notifications
- **Export/Import**: Profile backup with password protection

### 15. Tatkal Timer

**File:** `src/tatkal/tatkal-timer.ts`

**Timezone Handling:** All Tatkal time calculations MUST use IST (UTC+5:30) regardless of the user's system timezone. The opening times (10:00 AM IST for AC, 11:00 AM IST for non-AC) are fixed in IST. The implementation must compute IST by applying a +5:30 offset to UTC rather than relying on `new Date()` local time, which would produce incorrect results for users in non-IST timezones.

```typescript
interface TatkalTimer {
  /** Returns the opening time as a Date in UTC, representing the IST opening time for today */
  getOpeningTime(classType: 'AC' | 'NonAC', quotaType: 'Tatkal' | 'PremiumTatkal'): Date;
  /** Returns ms remaining until opening, computed against current UTC time converted to IST */
  getTimeRemaining(classType: 'AC' | 'NonAC', quotaType: 'Tatkal' | 'PremiumTatkal'): number;
  isWindowOpen(classType: 'AC' | 'NonAC', quotaType: 'Tatkal' | 'PremiumTatkal'): boolean;
  /** Returns current time in IST (UTC+5:30) regardless of system timezone */
  getCurrentIST(): Date;
}

// IST offset constant
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // +5:30 from UTC
```

### 16. Profile Validator

**File:** `src/profiles/profile-validator.ts`

Pure function module for validating profile data.

```typescript
function validateProfile(profile: BookingProfile): ValidationResult;
function validatePassenger(passenger: Passenger, index: number): ValidationError[];
function validateStation(station: Station): ValidationError[];
function validateIDProof(idProof: IDProof | undefined, tatkalMode: boolean): ValidationError[];
```

### 17. Content Main (Content Script Entry Point)

**File:** `src/content/content-main.ts`

Responsibilities:
- Entry point for all content script logic injected into IRCTC pages
- Orchestrates the content script lifecycle: page detection → lock acquisition → auto-fill triggering → captcha observation → notification display
- Initializes all content-side modules (PageDetector, TabLockManager, AutoFillEngine, NotificationManager)
- Listens for messages from the service worker and popup
- Coordinates between page detection results and auto-fill actions

```typescript
interface ContentMain {
  /** Initialize content script: detect page, acquire lock, set up observers */
  initialize(): Promise<void>;
  /** Tear down content script: release lock, disconnect observers */
  destroy(): void;
}

// Orchestration flow (called from initialize):
// 1. PageDetector.isNGETUI() → abort if not NGET
// 2. TabLockManager.acquireLock() → show "active in another tab" if fails
// 3. PageDetector.getPageType() → determine current page
// 4. PageDetector.observeCaptcha(callback) → start captcha MutationObserver
// 5. Check settings.encryptionEnabled:
//    - If true: require unlock (passphrase) before accessing profile data
//    - If false: read plaintext profiles directly
// 6. Based on page type:
//    - 'login': AutoFillEngine.fillLoginUsername()
//    - 'search': AutoFillEngine.fillSearchForm() (if enabled)
//    - 'passenger': AutoFillEngine.fillPassengerForm() (if enabled, auto in Tatkal mode)
//    - 'payment': AutoFillEngine.selectPaymentMethod() (if enabled)
//    - 'confirmation': Extract PNR, show notification
// 7. Listen for manual trigger messages from popup
// 8. On tab unload/navigation: TabLockManager.releaseLock()
```

### 18. Retry Handler

**File:** `src/content/retry-handler.ts`

Responsibilities:
- Handles automatic retry logic for transient errors (network timeouts, 5xx responses, page load failures)
- Retries failed page loads up to 2 times with a 3-second delay between attempts
- After exhausting retries, delegates to NotificationManager to show error with manual retry button
- Tracks retry state per action to prevent infinite retry loops

```typescript
interface RetryHandler {
  /** Execute an action with automatic retry on transient errors */
  executeWithRetry<T>(
    action: () => Promise<T>,
    options?: RetryOptions
  ): Promise<RetryResult<T>>;
  /** Check if an error is transient (retryable) */
  isTransientError(error: Error): boolean;
  /** Reset retry state for a given action key */
  resetRetryState(actionKey: string): void;
}

interface RetryOptions {
  maxRetries: number;       // Default: 2
  delayMs: number;          // Default: 3000
  actionKey?: string;       // Unique key to track retry state
}

interface RetryResult<T> {
  success: boolean;
  data?: T;
  attempts: number;
  lastError?: Error;
}
```

### 19. Content Styles

**File:** `src/content/content-styles.css`

Stylesheet injected into IRCTC pages via the manifest's content_scripts CSS entry.

Contains styles for:
- **Auto-fill visual indicators**: Distinct border color (e.g., `2px solid #4CAF50`) applied to fields that were auto-filled by the extension, so users can see which values were set automatically
- **Notification banner**: Positioned fixed banner at the top of the page for booking status messages, error alerts, and retry prompts, styled with appropriate colors per notification type (info/warning/error/success)
- **Preferred train highlighting**: Background color and "Preferred" badge styles applied to train list rows matching the user's preferred trains
- **Captcha alert overlay**: Prominent visual alert overlay with pulsing animation to draw attention when a captcha is detected during the booking flow

## Data Models

### BookingProfile

```typescript
interface BookingProfile {
  id: string;                    // UUID
  name: string;                  // Profile display name
  isDefault: boolean;
  createdAt: number;             // Unix timestamp
  updatedAt: number;

  passengers: Passenger[];       // 1–6 passengers

  journey: JourneyPreferences;
  preferredTrains: string[];     // Train numbers e.g. ["12301", "12952"]
  contact: ContactDetails;
  payment: PaymentPreferences;
  irctcUsername?: string;        // Encrypted when encryption enabled, plaintext when disabled
}

interface Passenger {
  name: string;
  age: number;                   // 0–125
  gender: 'Male' | 'Female' | 'Transgender';
  berthPreference: BerthPreference;
  foodChoice: 'Veg' | 'Non-Veg' | 'Veg with Egg' | 'Jain' | 'No Food';
  idProof?: IDProof;
}

type BerthPreference =
  | 'Lower' | 'Middle' | 'Upper'
  | 'Side Lower' | 'Side Upper'
  | 'Window Side' | 'Cabin' | 'Coupe'
  | 'No Preference' | 'No Berth Required';

interface IDProof {
  type: 'Aadhaar' | 'Passport' | 'Voter ID' | 'PAN Card' | 'Driving License' | 'Student ID';
  number: string;
}

interface JourneyPreferences {
  sourceStation: Station;
  destinationStation: Station;
  preferredClass: TrainClass;
  preferredQuota: Quota;
}

interface Station {
  name: string;    // e.g. "NEW DELHI"
  code: string;    // e.g. "NDLS"
}

type TrainClass = '1A' | '2A' | '3A' | '3E' | 'SL' | 'CC' | 'EC' | 'EV' | '2S' | 'FC';
type Quota = 'General' | 'Tatkal' | 'Premium Tatkal' | 'Ladies' | 'Lower Berth' | 'Senior Citizen' | 'Physically Handicapped' | 'Defence' | 'Foreign Tourist' | 'Duty Pass';

interface ContactDetails {
  mobile: string;
  email: string;
}

interface PaymentPreferences {
  method: 'UPI' | 'Net Banking' | 'Credit Card' | 'Debit Card' | 'Wallet';
}
```

### Stored Data Schema

```typescript
interface StoredData {
  schemaVersion: number;         // Current: 1
  pbkdf2Salt: string | null;    // Base64-encoded salt for key derivation; null when encryption disabled
  encryptedProfiles: {          // Map of profileId → encrypted profile JSON (when encryption enabled)
    [profileId: string]: EncryptedPayload;
  };
  plaintextProfiles: {          // Map of profileId → plaintext profile JSON (when encryption disabled)
    [profileId: string]: BookingProfile;
  };
  defaultProfileId: string | null;
  settings: ExtensionSettings;
  debugLog: DebugLogEntry[];
  notificationHistory: NotificationEntry[];
  activeTabLock?: {              // Persistent lock state (source of truth); complements ephemeral BroadcastChannel
    tabId: number;
    timestamp: number;           // Updated on each heartbeat; stale if >5s old
  };
}

interface ExtensionSettings {
  encryptionEnabled: boolean;    // Default: false
  autoFillSearch: boolean;       // Default: true
  autoFillPassenger: boolean;    // Default: true
  autoFillPayment: boolean;      // Default: true
  notificationsEnabled: boolean; // Default: true
  captchaAudioEnabled: boolean;  // Default: true
  debugLoggingEnabled: boolean;  // Default: false
  trainHighlighting: boolean;    // Default: true
  typingSpeedPreset: TypingSpeedPreset; // Default: 'medium'
  interactionDelay: {
    keystrokeMin: number;        // Default: 80 (matches 'medium' preset)
    keystrokeMax: number;        // Default: 180
    fieldMin: number;            // Default: 400
    fieldMax: number;            // Default: 800
  };
  tatkalMode: {
    enabled: boolean;
    quotaType: 'Tatkal' | 'Premium Tatkal';
    classType: 'AC' | 'NonAC';
  };
}
```

### Manifest V3 Configuration

```json
{
  "manifest_version": 3,
  "name": "IRCTC Booking Assistant",
  "version": "1.0.0",
  "permissions": [
    "storage",
    "notifications",
    "tabs",
    "downloads"
  ],
  "host_permissions": [
    "https://www.irctc.co.in/*"
  ],
  "background": {
    "service_worker": "src/background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["https://www.irctc.co.in/nget/*"],
      "js": ["src/content/content-main.js"],
      "css": ["src/content/content-styles.css"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "popup.html"
  }
}
```

### File Structure

```
irctc-booking-extension/
├── manifest.json
├── popup.html
├── src/
│   ├── background/
│   │   └── service-worker.ts
│   ├── crypto/
│   │   └── crypto.ts
│   ├── profiles/
│   │   ├── profile-manager.ts
│   │   └── profile-validator.ts
│   ├── autofill/
│   │   ├── autofill-engine.ts
│   │   ├── dom-interaction.ts
│   │   └── delay-calculator.ts
│   ├── content/
│   │   ├── content-main.ts
│   │   ├── content-styles.css
│   │   ├── page-detector.ts
│   │   ├── tab-lock.ts
│   │   └── retry-handler.ts
│   ├── notifications/
│   │   └── notification-manager.ts
│   ├── logging/
│   │   ├── debug-logger.ts
│   │   └── pii-redactor.ts
│   ├── storage/
│   │   └── storage-manager.ts
│   ├── migration/
│   │   └── schema-migrator.ts
│   ├── tatkal/
│   │   └── tatkal-timer.ts
│   ├── popup/
│   │   ├── App.tsx
│   │   ├── pages/
│   │   │   ├── SetupWizard.tsx
│   │   │   ├── UnlockScreen.tsx
│   │   │   ├── ProfileList.tsx
│   │   │   ├── ProfileEditor.tsx
│   │   │   ├── Settings.tsx
│   │   │   ├── TatkalMode.tsx
│   │   │   ├── NotificationHistory.tsx
│   │   │   └── ExportImport.tsx
│   │   └── components/
│   │       ├── PassengerForm.tsx
│   │       ├── StationPicker.tsx
│   │       ├── CountdownTimer.tsx
│   │       └── StorageUsage.tsx
│   └── types/
│       └── index.ts
├── tests/
│   ├── unit/
│   │   ├── crypto.test.ts
│   │   ├── profile-validator.test.ts
│   │   ├── delay-calculator.test.ts
│   │   ├── pii-redactor.test.ts
│   │   ├── debug-logger.test.ts
│   │   ├── schema-migrator.test.ts
│   │   ├── tatkal-timer.test.ts
│   │   ├── tab-lock.test.ts
│   │   └── retry-handler.test.ts
│   └── property/
│       ├── crypto.property.test.ts
│       ├── profile-validator.property.test.ts
│       ├── delay-calculator.property.test.ts
│       ├── pii-redactor.property.test.ts
│       ├── debug-logger.property.test.ts
│       └── schema-migrator.property.test.ts
└── package.json
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Encryption round-trip preserves data

*For any* plaintext string and any passphrase, deriving an AES-256 key via PBKDF2 from the passphrase and salt, then encrypting the plaintext, then decrypting the ciphertext with the same key, should produce the original plaintext. When encryption is disabled, profile data stored as plaintext JSON and read back should be identical to the original.

**Validates: Requirements 2.6, 9.8, 9.11, 11.1, 11.7**

### Property 2: Profile validation rejects incomplete profiles

*For any* BookingProfile where the profile name is empty, or any passenger is missing a name, age, or gender, or the passenger count is outside the range [1, 6], the `validateProfile` function should return `valid: false` with at least one error. Conversely, *for any* BookingProfile where all required fields are populated and passenger count is between 1 and 6, the validation should not produce errors related to these constraints.

**Validates: Requirements 1.3, 1.4, 1.5**

### Property 3: Child passenger berth enforcement

*For any* Passenger with age < 5, the `validatePassenger` function should require `berthPreference` to be `"No Berth Required"` and reject any other berth preference. *For any* Passenger with age >= 5, all berth preference values should be accepted.

**Validates: Requirements 1.10, 5.3**

### Property 4: Tatkal mode requires ID proof for all passengers

*For any* BookingProfile in Tatkal mode, the `validateIDProof` function should return a warning for each passenger that does not have `idProof` details (type and number) populated. *For any* passenger with complete ID proof details, no warning should be generated.

**Validates: Requirements 7.9, 7.10**

### Property 5: Profile export/import round-trip preserves data and excludes credentials

*For any* BookingProfile, exporting the profile to JSON and then importing it back should produce a profile equal to the original in all fields except `irctcUsername`, which should be absent from the exported data. The round-trip should preserve all passenger details, journey preferences, preferred trains, contact details, and payment preferences.

**Validates: Requirements 9.6, 9.7**

### Property 6: Interaction delay stays within configured bounds

*For any* AutoFillSettings with valid min/max ranges (min <= max, min >= 0), the `keystrokeDelay` function should return a value in `[keystrokeMin, keystrokeMax]` and the `fieldDelay` function should return a value in `[fieldMin, fieldMax]`. When `tatkalMode` is true, both functions should return the minimum value of their respective ranges. *For any* typing speed preset (Slow, Medium, Fast, Instant), resolving the preset should produce delay values matching the predefined ranges, and selecting a preset should update the raw delay values accordingly.

**Validates: Requirements 12.1, 12.2, 12.5, 12.6, 13.4**

### Property 7: Auto-fill duration estimation within performance targets

*For any* passenger count between 1 and 4 with default interaction delay settings, `estimateTotalDuration` for the passenger form should return a value ≤ 8000ms. With Tatkal mode enabled (using minimum delays), the estimate should be ≤ 5000ms. For the search form with default settings, the estimate (excluding station autocomplete wait time) should be ≤ 3000ms.

**Validates: Requirements 13.1, 13.2, 13.3**

### Property 8: Tatkal timer correctly computes time remaining

*For any* timestamp before the Tatkal opening time on a given day, `getTimeRemaining` should return a positive number of milliseconds equal to the difference between the opening time (10:00 AM IST for AC, 11:00 AM IST for non-AC) and the given timestamp. *For any* timestamp at or after the opening time, `getTimeRemaining` should return 0 or a negative value, and `isWindowOpen` should return true.

**Validates: Requirements 7.5**

### Property 9: Debug log circular buffer invariant

*For any* sequence of N log entries added to the DebugLogger, the number of entries returned by `getEntries()` should be `min(N, 500)`. The entries should be the most recent 500 (or all N if N < 500), ordered by timestamp. Adding an entry when the buffer is full should evict the oldest entry.

**Validates: Requirements 15.1, 15.4**

### Property 10: PII redaction completeness

*For any* input string containing substrings that match known PII patterns (names, phone numbers, email addresses, ID numbers from the knownPIIPatterns list), the output of `redactPII` should not contain any of those substrings. Each PII occurrence should be replaced with `"[REDACTED]"`. Non-PII portions of the string should remain unchanged.

**Validates: Requirements 15.2**

### Property 11: Schema migration preserves data validity

*For any* valid StoredData at schema version N, applying the migration function for version N → N+1 should produce valid StoredData at version N+1. All existing profile fields should be preserved, and any new required fields should be populated with defined default values.

**Validates: Requirements 16.2, 16.6**

### Property 12: Station autocomplete matching correctness

*For any* Station (with name and code) and any list of dropdown entries, the matching function should return the entry whose station code matches exactly (case-insensitive) or whose station name matches exactly. If no entry matches, the function should return null. The function should never return a non-matching entry.

**Validates: Requirements 17.2**

### Property 13: Active tab lock mutual exclusion

*For any* sequence of lock acquire, release, heartbeat, and transfer messages from multiple simulated tabs, at most one tab should hold the lock at any point in time. If a tab's last heartbeat is older than 5 seconds, its lock should be considered stale and available for acquisition by another tab.

**Validates: Requirements 18.1, 18.2, 18.4, 18.5**

### Property 14: Storage usage calculation correctness

*For any* non-negative `usedBytes` and positive `quotaBytes` where `usedBytes <= quotaBytes`, the `percentUsed` should equal `(usedBytes / quotaBytes) * 100`. The warning threshold should trigger when `percentUsed > 80`.

**Validates: Requirements 20.2**

## Error Handling

### Error Categories and Strategies

| Category | Examples | Strategy |
|----------|----------|----------|
| DOM Detection Failure | Form fields not found, autocomplete not appearing | Skip undetectable fields, show warning notification listing missing fields, log to debug log |
| Encryption Errors | Wrong passphrase, corrupted data, encryption toggle transition | Show error notification, prompt re-entry of passphrase (if encryption enabled), never expose raw encrypted data. On toggle transition failure, preserve current storage state and notify user |
| Storage Quota Exceeded | Profile save fails, migration backup fails | Preserve existing data, show notification suggesting cleanup, log error |
| Network/IRCTC Errors | Session timeout, 5xx responses, page load failure | RetryHandler: auto-retry up to 2 times with 3s delay, then show error with manual retry button |
| Anti-Bot Detection | Access denied page, bot detection error | Pause all auto-fill, notify user, require manual resume |
| Station Autocomplete Timeout | Dropdown doesn't appear within 3s | Retry once, then show warning and leave field for manual entry |
| Migration Failure | Schema migration throws error | Restore pre-migration backup if available, notify user, offer raw data export |
| Stale Tab Lock | Tab crash, navigation away | Heartbeat timeout (5s) triggers lock release, other tabs can acquire |

### Error Propagation Flow

```mermaid
graph TD
    E[Error Occurs] --> C{Category?}
    C -->|DOM| D1[Skip field + warn]
    C -->|Crypto| D2[Prompt passphrase re-entry]
    C -->|Storage| D3[Preserve data + suggest cleanup]
    C -->|Network| D4{Retry count < 2?}
    D4 -->|Yes| R[Wait 3s + retry]
    R --> D4
    D4 -->|No| D5[Show error + manual retry button]
    C -->|Anti-Bot| D6[Pause auto-fill + notify]
    C -->|Migration| D7{Backup exists?}
    D7 -->|Yes| D8[Restore backup + notify]
    D7 -->|No| D9[Notify + offer export]
```

### Graceful Degradation

The extension follows a "degrade gracefully" principle:
- If one form field can't be detected, other fields are still auto-filled
- If encryption is enabled and the key is not available, the extension shows the unlock screen rather than crashing
- If encryption is disabled, the extension operates without passphrase prompts and reads/writes plaintext profiles directly
- If storage is full, existing data is never corrupted; only the new write fails
- If the IRCTC website structure changes significantly, the extension disables auto-fill and notifies the user rather than filling wrong fields

## Testing Strategy

### Property-Based Testing

The extension uses **fast-check** (TypeScript property-based testing library) for all correctness properties. Each property test runs a minimum of 100 iterations with generated inputs.

Property tests target the pure logic modules:
- `src/crypto/crypto.ts` — encryption round-trip (Property 1)
- `src/profiles/profile-validator.ts` — profile validation, child berth, tatkal ID proof (Properties 2, 3, 4)
- `src/profiles/profile-manager.ts` — export/import round-trip (Property 5)
- `src/autofill/delay-calculator.ts` — delay bounds, duration estimation (Properties 6, 7)
- `src/tatkal/tatkal-timer.ts` — timer calculation (Property 8)
- `src/logging/debug-logger.ts` — circular buffer invariant (Property 9)
- `src/logging/pii-redactor.ts` — PII redaction (Property 10)
- `src/migration/schema-migrator.ts` — migration validity (Property 11)
- `src/content/page-detector.ts` — station matching (Property 12)
- `src/content/tab-lock.ts` — mutual exclusion (Property 13)
- `src/storage/storage-manager.ts` — usage calculation (Property 14)

Each test file tags its tests with:
```
// Feature: irctc-booking-extension, Property {N}: {title}
```

### Unit Tests (Example-Based)

Unit tests cover specific scenarios, edge cases, and integration points:
- Profile CRUD operations with mocked storage
- Login page detection with various DOM structures
- Search form auto-fill with mocked IRCTC DOM
- Passenger form filling order and slot overflow
- Payment method selection and fallback
- Tatkal mode toggle and quota setting
- Captcha detection for image and text types
- Notification display and history
- Setup wizard flow
- Accessibility: keyboard navigation, ARIA attributes, focus management
- Export with/without password, import with wrong password
- Storage quota error handling during save and migration

### Integration Tests

Integration tests verify component interactions:
- Service worker ↔ content script messaging
- Encryption key lifecycle (derive → encrypt → decrypt across components)
- Full auto-fill flow with mocked IRCTC DOM (search → passenger → payment)
- Schema migration end-to-end with backup and rollback
- Tab lock acquisition and transfer between simulated tabs
- Debug log write → export flow

### Test Runner

- **Vitest** as the test runner (fast, TypeScript-native, supports ESM)
- **fast-check** for property-based tests
- **@testing-library** for popup UI component tests
- **jsdom** for DOM simulation in content script tests
- Minimum 100 iterations per property test
- CI runs all tests on every commit
