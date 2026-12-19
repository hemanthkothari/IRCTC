# Implementation Plan: IRCTC Booking Extension

## Overview

Incremental implementation of a Chrome/Edge Manifest V3 browser extension for IRCTC booking assistance. The plan starts with project scaffolding and shared types, builds out pure logic modules with property tests, then layers on DOM interaction, content scripts, popup UI, and finally integration wiring. TypeScript throughout, Vitest + fast-check for testing.

## Tasks

- [x] 1. Project scaffolding and shared types
  - [x] 1.1 Initialize project with Manifest V3, TypeScript, and build tooling
    - Create `package.json` with dependencies: typescript, vitest, fast-check, preact, @testing-library/preact, jsdom, vite
    - Create `tsconfig.json` targeting ES2020 with strict mode
    - Create `manifest.json` with Manifest V3 config: permissions (storage, notifications, tabs, downloads), host_permissions for irctc.co.in, content_scripts entry for NGET pages, service_worker background, popup action
    - Create `popup.html` shell
    - Set up Vitest config with jsdom environment for DOM tests
    - Set up Vite build config for: popup (Preact TSX → JS bundle), content script (TS → JS bundle), service worker (TS → JS bundle). Output to `dist/` directory matching manifest paths
    - _Requirements: 9.3, 9.5_

  - [x] 1.2 Define shared TypeScript types and data models
    - Create `src/types/index.ts` with all interfaces: BookingProfile, Passenger, BerthPreference, IDProof, JourneyPreferences, Station, TrainClass, Quota, ContactDetails, PaymentPreferences, ExtensionSettings, StoredData, EncryptedPayload, EncryptedExport, DebugLogEntry, NotificationEntry, AutoFillSettings, TypingSpeedPreset, TYPING_SPEED_PRESETS, FillResult, PageType, CaptchaType, DetectedFields, ValidationResult, ValidationError, MigrationResult, StorageUsage, MessageType, ExtensionMessage, ExtensionResponse, LockMessage, RetryOptions, RetryResult, NotificationType, NotificationAction
    - _Requirements: 1.4, 1.8, 1.9, 1.11, 1.12, 1.13, 6.1, 7.7, 12.5, 17.5_

- [x] 2. Crypto module
  - [x] 2.1 Implement crypto module
    - Create `src/crypto/crypto.ts` implementing CryptoModule interface
    - PBKDF2 key derivation (100,000 iterations, random 16-byte salt)
    - AES-256-GCM encrypt/decrypt with random IV
    - Export/import raw key material for chrome.storage.session persistence
    - Export file encryption/decryption with separate export password
    - encryptAllProfiles / decryptAllProfiles for encryption toggle transitions
    - _Requirements: 2.6, 2.7, 9.8, 9.9, 9.11, 9.13, 11.1_

  - [x] 2.2 Write property test: Encryption round-trip preserves data
    - **Property 1: Encryption round-trip preserves data**
    - Generate arbitrary plaintext strings and passphrases; verify encrypt→decrypt returns original
    - Generate arbitrary BookingProfile objects; verify plaintext JSON round-trip is identical when encryption disabled
    - **Validates: Requirements 2.6, 9.8, 9.11, 11.1, 11.7**

  - [x] 2.3 Write unit tests for crypto module
    - Test key derivation produces consistent key from same passphrase+salt
    - Test decryption with wrong key fails gracefully
    - Test export key material → import key material round-trip
    - Test export file encryption with password, decryption with wrong password
    - _Requirements: 2.6, 9.8, 9.9_

- [x] 3. Storage manager
  - [x] 3.1 Implement storage manager
    - Create `src/storage/storage-manager.ts` wrapping chrome.storage.local
    - get/set/remove/clearAll operations with error handling
    - getUsage and checkQuota for quota monitoring
    - Handle quota exceeded errors gracefully, preserving existing data
    - _Requirements: 1.2, 20.1, 20.2, 20.3, 20.4_

  - [x] 3.2 Write property test: Storage usage calculation correctness
    - **Property 14: Storage usage calculation correctness**
    - Generate arbitrary non-negative usedBytes and positive quotaBytes; verify percentUsed = (usedBytes/quotaBytes)*100
    - Verify warning triggers when percentUsed > 80
    - **Validates: Requirements 20.2**

- [x] 4. Profile validator and profile manager
  - [x] 4.1 Implement profile validator
    - Create `src/profiles/profile-validator.ts` with pure validation functions
    - validateProfile: check profile name, passenger count [1,6], required fields per passenger
    - validatePassenger: check name/age/gender required, berth enforcement for age < 5
    - validateStation: check name and code present
    - validateIDProof: check ID type and number present when tatkalMode is true
    - _Requirements: 1.3, 1.4, 1.5, 1.10, 5.3, 7.9, 7.10, 17.5_

  - [x] 4.2 Write property test: Profile validation rejects incomplete profiles
    - **Property 2: Profile validation rejects incomplete profiles**
    - Generate profiles with missing name/passenger fields; verify valid=false with errors
    - Generate complete valid profiles; verify no errors for required-field constraints
    - **Validates: Requirements 1.3, 1.4, 1.5**

  - [x] 4.3 Write property test: Child passenger berth enforcement
    - **Property 3: Child passenger berth enforcement**
    - Generate passengers with age < 5 and non-"No Berth Required" preference; verify rejection
    - Generate passengers with age >= 5; verify all berth preferences accepted
    - **Validates: Requirements 1.10, 5.3**

  - [x] 4.4 Write property test: Tatkal mode requires ID proof
    - **Property 4: Tatkal mode requires ID proof for all passengers**
    - Generate passengers without idProof in tatkal mode; verify warning per passenger
    - Generate passengers with complete idProof; verify no warning
    - **Validates: Requirements 7.9, 7.10**

  - [x] 4.5 Implement profile manager
    - Create `src/profiles/profile-manager.ts` implementing ProfileManager interface
    - CRUD operations using StorageManager and CryptoModule
    - Default profile management (set/get default)
    - Profile validation on create/update via ProfileValidator
    - Export profiles to JSON (excluding irctcUsername), import with validation
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 9.6, 9.7_

  - [x] 4.6 Write property test: Profile export/import round-trip
    - **Property 5: Profile export/import round-trip preserves data and excludes credentials**
    - Generate arbitrary BookingProfile; export to JSON, import back; verify equality except irctcUsername absent
    - **Validates: Requirements 9.6, 9.7**

  - [x] 4.7 Write unit tests for profile manager
    - Test create/update/delete with mocked storage
    - Test setDefaultProfile and getDefaultProfile
    - Test validation errors prevent save
    - Test export excludes irctcUsername, import restores all other fields
    - _Requirements: 1.1, 1.2, 1.6, 9.6, 9.7_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Delay calculator and tatkal timer
  - [x] 6.1 Implement delay calculator
    - Create `src/autofill/delay-calculator.ts` with pure functions
    - keystrokeDelay and fieldDelay returning random value in configured range
    - In tatkalMode, return minimum of range
    - resolvePreset mapping Slow/Medium/Fast/Instant to predefined ranges
    - estimateTotalDuration for passenger form and search form
    - _Requirements: 12.1, 12.2, 12.5, 12.6, 13.1, 13.2, 13.3, 13.4_

  - [x] 6.2 Write property test: Interaction delay stays within configured bounds
    - **Property 6: Interaction delay stays within configured bounds**
    - Generate arbitrary valid AutoFillSettings; verify keystrokeDelay in [min, max], fieldDelay in [min, max]
    - Verify tatkalMode returns minimum values
    - Verify preset resolution matches predefined ranges
    - **Validates: Requirements 12.1, 12.2, 12.5, 12.6, 13.4**

  - [x] 6.3 Write property test: Auto-fill duration estimation within performance targets
    - **Property 7: Auto-fill duration estimation within performance targets**
    - Verify estimateTotalDuration for 1-4 passengers with default settings ≤ 8000ms
    - Verify tatkal mode estimate ≤ 5000ms
    - Verify search form estimate ≤ 3000ms
    - **Validates: Requirements 13.1, 13.2, 13.3**

  - [x] 6.4 Implement tatkal timer
    - Create `src/tatkal/tatkal-timer.ts` implementing TatkalTimer interface
    - IST timezone handling via UTC+5:30 offset (not system local time)
    - getOpeningTime for AC (10:00 AM IST) and NonAC (11:00 AM IST), both Tatkal and Premium Tatkal
    - getTimeRemaining and isWindowOpen computed against current UTC→IST
    - getCurrentIST helper
    - _Requirements: 7.5, 7.6, 7.7_

  - [x] 6.5 Write property test: Tatkal timer correctly computes time remaining
    - **Property 8: Tatkal timer correctly computes time remaining**
    - Generate timestamps before opening time; verify positive getTimeRemaining
    - Generate timestamps at/after opening time; verify ≤ 0 and isWindowOpen=true
    - **Validates: Requirements 7.5**

- [ ] 7. Debug logger and PII redactor
  - [x] 7.1 Implement PII redactor
    - Create `src/logging/pii-redactor.ts` with redactPII pure function
    - Replace known PII patterns (names, phone numbers, emails, ID numbers) with "[REDACTED]"
    - Preserve non-PII portions of strings
    - _Requirements: 15.2_

  - [x] 7.2 Write property test: PII redaction completeness
    - **Property 10: PII redaction completeness**
    - Generate strings containing known PII patterns; verify none remain in output
    - Verify non-PII portions unchanged
    - **Validates: Requirements 15.2**

  - [x] 7.3 Implement debug logger
    - Create `src/logging/debug-logger.ts` implementing DebugLogger interface
    - Circular buffer of 500 entries, evicting oldest on overflow
    - Structured entries with timestamp, actionType, targetPage, outcome, PII-redacted details
    - Enable/disable toggle, export as JSON, clear
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5_

  - [x] 7.4 Write property test: Debug log circular buffer invariant
    - **Property 9: Debug log circular buffer invariant**
    - Generate N log entries; verify getEntries().length = min(N, 500)
    - Verify entries are the most recent 500, ordered by timestamp
    - **Validates: Requirements 15.1, 15.4**

  - [x] 7.5 Write unit tests for debug logger
    - Test log entry creation with correct fields
    - Test PII redaction applied to details field
    - Test export produces valid JSON
    - Test enable/disable toggle
    - _Requirements: 15.1, 15.2, 15.3, 15.5_

- [x] 8. Schema migrator
  - [x] 8.1 Implement schema migrator
    - Create `src/migration/schema-migrator.ts` implementing SchemaMigrator interface
    - Version detection and mismatch check
    - Sequential migration function execution
    - Pre-migration backup when storage space allows (check quota first)
    - Rollback on failure if backup exists
    - Skip backup with warning if insufficient space, prompt user to export first
    - Populate new required fields with defaults, prompt user to review
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x] 8.2 Write property test: Schema migration preserves data validity
    - **Property 11: Schema migration preserves data validity**
    - Generate valid StoredData at version N; apply migration N→N+1; verify valid at N+1
    - Verify existing fields preserved, new fields have defaults
    - **Validates: Requirements 16.2, 16.6**

  - [x] 8.3 Write unit tests for schema migrator
    - Test migration with sufficient storage creates backup
    - Test migration failure with backup triggers rollback
    - Test migration without sufficient storage skips backup with warning
    - _Requirements: 16.3, 16.4, 16.5_

- [x] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. DOM interaction module
  - [x] 10.1 Implement DOM interaction module
    - Create `src/autofill/dom-interaction.ts` implementing DOMInteraction interface
    - typeText: type characters one-by-one with randomized delays, dispatching full event sequence (focus → keydown → set value → input event (bubbles:true for Angular) → keyup → change → blur)
    - selectDropdownOption: find and click matching option in dropdown
    - clickElement: dispatch mousedown/mouseup/click events
    - setSelectValue: set select element value with change event
    - markAutoFilled: apply distinct border style to auto-filled fields
    - waitForElement and waitForAutocomplete with configurable timeout
    - _Requirements: 3.6, 3.9, 5.5, 6.4, 12.3, 17.6_

  - [x] 10.2 Write unit tests for DOM interaction module
    - Test typeText dispatches correct event sequence per character on jsdom
    - Test selectDropdownOption finds and clicks matching entry
    - Test markAutoFilled applies CSS class/style
    - Test waitForElement resolves when element appears, rejects on timeout
    - _Requirements: 12.3, 3.6_

- [x] 11. Page detector
  - [x] 11.1 Implement page detector
    - Create `src/content/page-detector.ts` implementing PageDetector interface
    - isNGETUI: check for Angular DOM markers (ng-version, app-root)
    - detectLanguage: detect English/Hindi/other from DOM
    - getPageType: identify login/search/passenger/payment/confirmation pages from URL and DOM
    - observeCaptcha: MutationObserver watching for known captcha DOM elements (image and text types), callback within 500ms
    - detectFormFields: return map of found fields and list of missing fields per page type
    - Station autocomplete matching: match dropdown entry by station code (case-insensitive) or name
    - _Requirements: 10.5, 10.6, 10.7, 19.1, 19.2, 19.3, 19.4_

  - [x] 11.2 Write property test: Station autocomplete matching correctness
    - **Property 12: Station autocomplete matching correctness**
    - Generate Station and dropdown entries; verify exact code/name match returned, null for no match
    - **Validates: Requirements 17.2**

  - [x] 11.3 Write unit tests for page detector
    - Test isNGETUI with Angular markers present/absent
    - Test getPageType for each page URL pattern
    - Test observeCaptcha fires callback for image and text captcha elements
    - Test detectFormFields returns correct found/missing maps
    - _Requirements: 19.2, 19.3, 10.5, 10.6_

- [x] 12. Tab lock manager
  - [x] 12.1 Implement tab lock manager
    - Create `src/content/tab-lock.ts` implementing TabLockManager interface
    - BroadcastChannel for real-time coordination between tabs
    - Persistent lock state in chrome.storage.local as source of truth
    - Heartbeat every 2 seconds, stale lock detection at 5-second timeout
    - acquireLock / releaseLock / transferLock
    - onLockLost and onLockAvailable callbacks
    - Release lock on tab unload/navigation
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5_

  - [x] 12.2 Write property test: Active tab lock mutual exclusion
    - **Property 13: Active tab lock mutual exclusion**
    - Simulate sequences of acquire/release/heartbeat/transfer from multiple tabs
    - Verify at most one tab holds lock at any time
    - Verify stale lock (>5s) is available for acquisition
    - **Validates: Requirements 18.1, 18.2, 18.4, 18.5**

  - [x] 12.3 Write unit tests for tab lock manager
    - Test acquire succeeds when no lock held
    - Test acquire fails when another tab holds lock
    - Test heartbeat keeps lock alive
    - Test stale lock detection after 5s timeout
    - Test transferLock moves lock between tabs
    - _Requirements: 18.1, 18.2, 18.4, 18.5_

- [x] 13. Retry handler and notification manager
  - [x] 13.1 Implement retry handler
    - Create `src/content/retry-handler.ts` implementing RetryHandler interface
    - executeWithRetry: run action, retry up to 2 times on transient errors with 3s delay
    - isTransientError: detect network timeouts, 5xx, page load failures
    - Track retry state per actionKey to prevent infinite loops
    - After exhausting retries, return failure result for notification display
    - _Requirements: 8.6, 8.7_

  - [x] 13.2 Write unit tests for retry handler
    - Test successful action returns immediately
    - Test transient error retries up to max, then fails
    - Test non-transient error fails immediately without retry
    - Test 3-second delay between retries
    - _Requirements: 8.6, 8.7_

  - [x] 13.3 Implement notification manager
    - Create `src/notifications/notification-manager.ts` implementing NotificationManager interface
    - showBanner: inject ARIA live region (assertive) banner into page with type-based styling
    - showCaptchaAlert: visual alert overlay with pulsing animation + audio notification + focus tab
    - dismissBanner: remove banner from DOM
    - Notification history: store entries with timestamp, message, type, page
    - getHistory / clearHistory
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 10.1, 10.2, 10.3, 10.4, 14.4_

  - [x] 13.4 Write unit tests for notification manager
    - Test showBanner creates ARIA live region element
    - Test showCaptchaAlert creates overlay and plays audio
    - Test notification history stores and retrieves entries
    - Test dismissBanner removes element from DOM
    - _Requirements: 8.4, 10.1, 14.4_

- [x] 14. Auto-fill engine
  - [x] 14.1 Implement station field fill and search form auto-fill
    - Create `src/autofill/autofill-engine.ts` with AutoFillEngine class skeleton
    - Implement fillStationField: type station name char-by-char with delays, wait for Station_Autocomplete dropdown (3s timeout), select matching entry by station code (case-insensitive) or name, retry once on timeout
    - Implement fillSearchForm: populate source/destination stations via fillStationField, set class dropdown, set quota dropdown; skip date field; apply visual indicators; log duration to DebugLog
    - Implement detectPageType delegating to PageDetector
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.9, 3.10, 13.5, 17.1, 17.2, 17.3, 17.4, 17.6_

  - [x] 14.2 Implement passenger form auto-fill
    - Implement fillPassengerForm: populate name/age/gender/berth/food for each passenger in order; handle age < 5 (auto-select "No Berth Required"); fill only available slots if fewer than profile passengers (show notification for remaining); fill mobile/email from profile contact; skip user-modified fields; apply visual indicators; log duration to DebugLog
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9_

  - [x] 14.3 Implement payment method selection and login username fill
    - Implement selectPaymentMethod: auto-select payment tab matching profile preference; show notification if method unavailable; apply visual indicator
    - Implement fillLoginUsername: populate username field; highlight login form to indicate auto-fill available
    - _Requirements: 2.1, 2.4, 2.5, 6.2, 6.3, 6.4, 6.5_

  - [x] 14.4 Write unit tests for auto-fill engine
    - Test fillSearchForm populates fields with mocked DOM, skips date
    - Test fillStationField types characters, waits for autocomplete, selects match
    - Test station autocomplete timeout triggers retry then warning
    - Test fillPassengerForm fills passengers in order, handles age < 5
    - Test passenger slot overflow shows notification for remaining passengers
    - Test user-modified fields are not overwritten
    - Test selectPaymentMethod selects correct tab, warns if unavailable
    - Test fillLoginUsername populates field and highlights form
    - _Requirements: 3.1, 3.5, 3.9, 3.10, 5.1, 5.3, 5.4, 5.9, 6.2, 6.5, 17.1, 17.4_

- [x] 15. Train selection highlighting
  - [x] 15.1 Implement train selection assistance in content script
    - Create train highlighting logic (can be in `src/content/train-highlighter.ts` or within autofill-engine)
    - When Train_List page detected: scan train rows, match against Preferred_Train entries from active profile
    - Apply distinct background color to preferred train rows
    - Add "Preferred" badge next to each preferred train
    - Auto-select preferred class when user clicks a preferred train's availability link
    - Show notification if no preferred trains found in results
    - Respect train highlighting toggle from settings
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

  - [x] 15.2 Write unit tests for train highlighting
    - Test preferred trains are highlighted with correct background color
    - Test "Preferred" badge is added to matching rows
    - Test no-match notification is shown when no preferred trains found
    - Test highlighting respects enable/disable toggle
    - _Requirements: 4.1, 4.2, 4.4, 4.5_

- [x] 16. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. Service worker (background script)
  - [x] 17.1 Implement service worker
    - Create `src/background/service-worker.ts`
    - Message handler routing for all MessageType values
    - Key derivation on DERIVE_KEY message (when encryption enabled); export raw key to chrome.storage.session
    - On wake-up: check chrome.storage.session for existing key material, re-import via crypto.subtle.importKey
    - LOCK message: clear session key material
    - Profile CRUD messages: delegate to ProfileManager (encrypt/decrypt via CryptoModule when encryption enabled, plaintext when disabled)
    - Settings get/save messages
    - Debug log messages: delegate to DebugLogger
    - Export/import profiles messages: delegate to ProfileManager with export encryption via CryptoModule
    - Storage check messages: delegate to StorageManager
    - Schema migration on extension update: delegate to SchemaMigrator
    - _Requirements: 2.6, 2.7, 2.8, 2.9, 9.11, 9.13, 11.1, 11.7, 16.1, 16.2_

  - [x] 17.2 Write unit tests for service worker
    - Test message routing dispatches to correct handler for each MessageType
    - Test DERIVE_KEY stores raw key material in chrome.storage.session
    - Test service worker wake-up re-imports key material from session storage
    - Test LOCK message clears session key material
    - Test encryption toggle transition: encrypt all profiles when toggled on, decrypt all when toggled off
    - Test profile CRUD messages delegate to ProfileManager correctly
    - _Requirements: 2.6, 2.8, 2.9, 9.11, 9.13_

- [x] 18. Content script entry point and styles
  - [x] 18.1 Create content styles
    - Create `src/content/content-styles.css`
    - Auto-fill visual indicator: distinct border (e.g., 2px solid #4CAF50) on auto-filled fields
    - Notification banner: fixed position top banner with info/warning/error/success color variants
    - Preferred train highlighting: background color + "Preferred" badge on train rows
    - Captcha alert overlay: prominent pulsing animation overlay
    - Ensure minimum 4.5:1 contrast ratio for all text
    - _Requirements: 3.6, 4.1, 4.2, 5.5, 6.4, 14.5_

  - [x] 18.2 Implement content main — core orchestration
    - Create `src/content/content-main.ts` implementing ContentMain interface
    - initialize: detect NGET UI (abort if not, show warning with link to NGET), detect language (warn if non-English), acquire tab lock (show "active in another tab" notification with transfer button if fails), detect page type, start captcha MutationObserver, check encryption state
    - Orchestrate auto-fill based on page type: login→fillLoginUsername, search→fillSearchForm (if enabled), passenger→fillPassengerForm (if enabled), payment→selectPaymentMethod (if enabled), confirmation→extract PNR and show notification
    - Invoke train highlighting on Train_List page
    - Listen for manual trigger messages from popup
    - destroy: release tab lock, disconnect observers
    - _Requirements: 2.1, 2.4, 2.5, 3.1-3.10, 5.1-5.9, 6.2-6.5, 10.1-10.7, 12.7, 18.1-18.5, 19.1-19.4_

  - [x] 18.3 Implement content main — Tatkal mode and error handling
    - Handle Tatkal mode in content-main: set quota on search form, auto-fill passenger form immediately on page load, auto-fill ID proof for each passenger, auto-select payment method immediately
    - Handle Tatkal ID proof validation: warn if passenger missing ID proof
    - Integrate RetryHandler: detect booking failure/error → show notification with retry button, auto-retry transient errors
    - Detect waitlist status → show notification with position
    - Detect session timeout → show re-login notification
    - Detect bot-detection/access-denied page → pause all auto-fill, notify user, require manual resume
    - _Requirements: 7.2, 7.3, 7.4, 7.9, 7.10, 8.1, 8.2, 8.3, 8.5, 8.6, 8.7, 12.8_

- [x] 19. Popup UI pages
  - [x] 19.1 Implement popup App shell and routing
    - Create `src/popup/App.tsx` with Preact
    - Route between pages: SetupWizard, UnlockScreen, ProfileList, ProfileEditor, Settings, TatkalMode, NotificationHistory, ExportImport
    - Determine initial page: first install → SetupWizard; encryption enabled + locked → UnlockScreen; otherwise → ProfileList
    - Full keyboard navigation support (Tab, Shift+Tab, Enter, Space, Arrow keys)
    - Visible focus indicators on all interactive elements
    - ARIA labels, roles on all interactive elements
    - _Requirements: 9.4, 14.1, 14.2, 14.3, 14.5, 14.6_

  - [x] 19.2 Implement Setup Wizard page
    - Create `src/popup/pages/SetupWizard.tsx`
    - Guide user to create first BookingProfile (name, at least one passenger with name/age/gender)
    - Display privacy notice explaining data storage and usage
    - If encryption enabled in settings: prompt passphrase creation (PBKDF2 derivation)
    - If encryption disabled: skip passphrase, proceed directly
    - _Requirements: 9.4, 11.6, 2.6, 2.9_

  - [x] 19.3 Implement Unlock Screen page
    - Create `src/popup/pages/UnlockScreen.tsx`
    - Passphrase entry form (shown only when encryption enabled after browser restart)
    - Send DERIVE_KEY message to service worker
    - Show error on wrong passphrase
    - _Requirements: 2.8_

  - [x] 19.4 Implement Profile List and Profile Editor pages
    - Create `src/popup/pages/ProfileList.tsx`: list profiles, set default, delete with confirmation
    - Create `src/popup/pages/ProfileEditor.tsx`: create/edit profile with passenger details (name, age, gender, berth preference, food choice, ID proof), journey preferences (source/destination station with code, class, quota), preferred trains, contact (mobile, email), payment method, IRCTC username
    - Create `src/popup/components/PassengerForm.tsx`: passenger entry form with age < 5 berth auto-set
    - Create `src/popup/components/StationPicker.tsx`: station name + code input
    - Validate on save via ProfileValidator; show validation errors
    - All form inputs with visible labels and programmatic label associations (for/id or aria-labelledby)
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 2.2, 6.1, 11.3, 14.6_

  - [x] 19.5 Implement Settings page
    - Create `src/popup/pages/Settings.tsx`
    - Toggles for: auto-fill search form, auto-fill passenger form, auto-fill payment page, train highlighting, browser notifications, captcha audio, debug logging
    - Encryption on/off toggle with warning when disabling (exposes PII in plaintext); confirm before applying; trigger encrypt/decrypt all profiles on toggle
    - Persistent indicator when encryption is disabled
    - Typing speed control: Slow/Medium/Fast/Instant presets updating raw delay values; manual raw min/max adjustment sets preset to "Custom"
    - Create `src/popup/components/StorageUsage.tsx`: display current storage usage in KB/MB
    - "Clear All Data" button with confirmation
    - _Requirements: 9.1, 9.2, 9.11, 9.12, 9.13, 10.4, 11.5, 11.7, 12.4, 12.5, 12.6, 15.5, 20.3_

  - [x] 19.6 Implement Tatkal Mode page
    - Create `src/popup/pages/TatkalMode.tsx`
    - Tatkal Mode toggle (enable/disable)
    - Tatkal vs Premium Tatkal quota selection
    - AC vs NonAC class type selection (for countdown timer)
    - Create `src/popup/components/CountdownTimer.tsx`: countdown to opening time (10:00 AM IST for AC, 11:00 AM IST for NonAC) using TatkalTimer
    - Show reminder notification if window not yet open
    - _Requirements: 7.1, 7.2, 7.5, 7.6, 7.7, 7.8_

  - [x] 19.7 Implement Notification History page
    - Create `src/popup/pages/NotificationHistory.tsx`
    - Display past booking notifications from storage
    - Clear history button
    - _Requirements: 8.4_

  - [x] 19.8 Implement Export/Import page
    - Create `src/popup/pages/ExportImport.tsx`
    - Export: prompt for export password; encrypt JSON with AES-256 via PBKDF2; exclude irctcUsername; download as JSON file
    - If user declines password: show warning about plaintext sensitive data, require confirmation before unencrypted export
    - Import: prompt for export password; decrypt and validate; merge into storage
    - "Export Debug Log" button: download debug log as JSON
    - _Requirements: 9.6, 9.7, 9.8, 9.9, 9.10, 15.3_

  - [x] 19.9 Write unit tests for popup UI pages
    - Test Setup Wizard flow: profile creation, privacy notice display, passphrase prompt when encryption enabled, skip when disabled (using @testing-library/preact)
    - Test Profile Editor validation error display: missing required fields show inline errors
    - Test Settings encryption toggle: warning dialog shown when disabling, confirmation required, persistent indicator when disabled
    - Test Settings typing speed presets: selecting preset updates delay values, manual adjustment sets "Custom"
    - Test keyboard navigation: Tab/Shift+Tab cycles through all interactive elements, Enter/Space activates buttons and toggles
    - Test ARIA labels present on all interactive elements and form inputs have label associations
    - _Requirements: 9.4, 9.11, 9.12, 12.5, 14.1, 14.2, 14.3, 14.6_

- [x] 20. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 21. Integration wiring and final assembly
  - [x] 21.1 Wire content script with all modules
    - Ensure content-main.ts imports and initializes: PageDetector, TabLockManager, AutoFillEngine, NotificationManager, RetryHandler, DebugLogger
    - Verify message passing between content script ↔ service worker for profile data, settings, and log actions
    - Verify auto-fill flow: page detection → lock acquisition → profile fetch → form fill → notification display
    - Verify Tatkal mode flow: quota set → immediate auto-fill → ID proof fill → payment select
    - Verify captcha detection → alert → tab focus
    - Verify train highlighting on Train_List page with preferred train badges
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.8, 7.2, 7.3, 7.4, 7.9, 10.1, 10.3, 10.6_

  - [x] 21.2 Wire popup UI with service worker messaging
    - Ensure all popup pages send/receive messages via chrome.runtime.sendMessage
    - Verify profile CRUD from popup → service worker → storage
    - Verify settings save/load
    - Verify encryption toggle triggers encryptAllProfiles/decryptAllProfiles
    - Verify export/import flow end-to-end
    - _Requirements: 1.1, 9.1, 9.6, 9.11, 9.13_

  - [x] 21.3 Wire service worker lifecycle
    - Verify service worker handles termination/wake-up: raw key material persisted in chrome.storage.session, re-imported on wake-up
    - Verify schema migration runs on extension update
    - Verify storage quota monitoring on large writes
    - _Requirements: 2.8, 16.2, 20.1, 20.4_

  - [x] 21.4 Write integration tests
    - Test full auto-fill flow with mocked IRCTC DOM (search → passenger → payment)
    - Test encryption key lifecycle (derive → encrypt → decrypt across service worker and content script)
    - Test schema migration end-to-end with backup and rollback
    - Test tab lock acquisition and transfer between simulated tabs
    - Test debug log write → export flow
    - Test service worker ↔ content script messaging round-trip
    - _Requirements: 3.1, 5.1, 6.2, 11.1, 16.2, 18.1_

- [x] 22. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate the 14 universal correctness properties from the design document
- Unit tests validate specific examples and edge cases
- All code is TypeScript; Vitest + fast-check for testing; Preact for popup UI; Vite for bundling
- The extension form submission always requires explicit user action (click or keyboard shortcut) per Requirement 12.7
- Task 1.1 includes Vite build pipeline setup as a prerequisite for content script and popup bundling
- Service worker (17) is implemented before content main (18) so message routing is available; content main tests in 18 can use the real service worker message handlers
- Train highlighting (15) is a standalone task before content main so it can be invoked during orchestration
- Content styles (18.1) has a manual contrast ratio verification note — automated contrast checking can be added to CI as a follow-up
