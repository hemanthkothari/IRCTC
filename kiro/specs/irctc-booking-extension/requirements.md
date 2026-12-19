# Requirements Document

## Introduction

This document defines the requirements for a browser extension that assists users in booking train tickets on the IRCTC website (https://www.irctc.co.in/nget/train-search). The extension targets only the new Angular-based NGET UI and covers the entire booking journey: auto-filling search parameters, selecting trains, filling passenger details, choosing payment options, and handling the booking confirmation. The extension operates as an overlay/assistant on the existing IRCTC website, injecting functionality via content scripts without replacing the IRCTC UI. The extension is active in only one IRCTC tab at a time to prevent conflicting actions.

## Glossary

- **Extension**: The browser extension (Chrome/Edge Manifest V3) that injects content scripts and provides a popup UI for managing booking profiles and preferences.
- **IRCTC_Website**: The Indian Railway Catering and Tourism Corporation website at https://www.irctc.co.in/nget/train-search used for booking train tickets.
- **Booking_Profile**: A saved set of passenger details, journey preferences, and payment preferences stored locally in the extension.
- **Search_Form**: The train search form on the IRCTC website where users enter source station, destination station, date of journey, class, quota, and other filters.
- **Train_List**: The list of available trains displayed by the IRCTC website after a search is performed.
- **Passenger_Form**: The form on the IRCTC website where passenger details (name, age, gender, berth preference, food choice) are entered for each traveler.
- **Payment_Page**: The IRCTC page where users select a payment method (UPI, net banking, credit/debit card, wallets) and complete the transaction.
- **Auto_Fill_Engine**: The component of the Extension responsible for detecting form fields on the IRCTC website and populating them with saved profile data.
- **Popup_UI**: The extension popup interface accessible from the browser toolbar, used for managing profiles, preferences, and extension settings.
- **Content_Script**: The JavaScript code injected into the IRCTC website pages to interact with the DOM and provide booking assistance.
- **Preferred_Train**: A train number or name saved by the user in a Booking_Profile as a preferred option for automatic selection.
- **Quota**: The booking quota type on IRCTC (General, Tatkal, Premium Tatkal, Ladies, Lower Berth, Senior Citizen, Physically Handicapped, Defence, Foreign Tourist, Duty Pass).
- **Berth_Preference**: The preferred berth type for a passenger (Lower, Middle, Upper, Side Lower, Side Upper, Window Side, Cabin, Coupe, No Preference).
- **Station_Autocomplete**: The IRCTC website's dropdown suggestion list that appears when a user types in the source or destination station fields, requiring selection of an item from the dropdown to set the station value.
- **Encryption_Key**: The AES-256 encryption key used to encrypt and decrypt personally identifiable information, derived from a user-provided passphrase using PBKDF2 key derivation.
- **ID_Proof**: An identity document (Aadhaar, Passport, Voter ID, PAN Card, etc.) required for Tatkal and Premium Tatkal bookings on IRCTC.
- **Premium_Tatkal**: A separate IRCTC quota type with higher charges than regular Tatkal, opening at 10:00 AM for AC classes and 11:00 AM for non-AC classes, with different availability rules.
- **Interaction_Delay**: A configurable, randomized time delay (in milliseconds) inserted between consecutive auto-fill actions to mimic human typing speed and avoid triggering IRCTC anti-bot detection.
- **Debug_Log**: A structured log of extension actions, DOM interactions, and errors stored locally for troubleshooting purposes.
- **Active_Tab_Lock**: A mechanism using browser local storage or the BroadcastChannel API to ensure only one browser tab runs the Extension's auto-fill and content script logic at a time, preventing conflicting actions across multiple IRCTC tabs.
- **NGET_UI**: The new Angular-based IRCTC website interface at https://www.irctc.co.in/nget/, which is the only UI version targeted by the Extension.

## Requirements

### Requirement 1: Booking Profile Management

**User Story:** As a frequent traveler, I want to save and manage multiple booking profiles with passenger details and journey preferences, so that I do not have to re-enter the same information for every booking.

#### Acceptance Criteria

1. THE Popup_UI SHALL allow the user to create, edit, and delete Booking_Profile entries.
2. THE Extension SHALL store Booking_Profile data in the browser's local storage.
3. WHEN a Booking_Profile is created, THE Popup_UI SHALL require the user to provide a profile name, at least one passenger's name, age, and gender.
4. THE Booking_Profile SHALL support storing up to 6 passengers per profile (the IRCTC maximum per booking).
5. WHEN a Booking_Profile is saved, THE Extension SHALL validate that all required fields (name, age, gender) are populated for each passenger entry.
6. THE Popup_UI SHALL allow the user to set one Booking_Profile as the default profile.
7. THE Extension SHALL store journey preferences (source station, destination station, preferred class, preferred quota) within each Booking_Profile.
8. THE Booking_Profile SHALL support storing berth preferences (Lower, Middle, Upper, Side Lower, Side Upper, Window Side, Cabin, Coupe, No Preference) for each passenger.
9. THE Booking_Profile SHALL support storing food choice preferences (Veg, Non-Veg, Veg with Egg, Jain, No Food) for each passenger.
10. WHEN a passenger's age is under 5, THE Booking_Profile SHALL automatically set the Berth_Preference to "No Berth Required" for that passenger and SHALL NOT allow the user to select a different berth preference.
11. THE Booking_Profile SHALL support storing one or more Preferred_Train entries (train number) for automatic train selection.
12. THE Booking_Profile SHALL support storing a contact mobile number and email address at the profile level for use during passenger form auto-fill.
13. THE Booking_Profile SHALL support storing ID_Proof details (ID type and ID number) for each passenger, required for Tatkal and Premium Tatkal bookings.

### Requirement 2: IRCTC Login Assistance

**User Story:** As a user, I want the extension to auto-fill my IRCTC login credentials, so that I can log in faster and proceed to booking without delay.

#### Acceptance Criteria

1. WHEN the IRCTC login page is detected, THE Auto_Fill_Engine SHALL populate the username field with the saved IRCTC username from the active Booking_Profile.
2. WHEN encryption is enabled, THE Extension SHALL store the IRCTC username in encrypted form within the browser's local storage. WHEN encryption is disabled, THE Extension SHALL store the IRCTC username in plaintext alongside the profile data.
3. THE Extension SHALL NOT store the IRCTC password in any form; the user must enter the password manually each time.
4. WHEN the IRCTC login page is detected, THE Content_Script SHALL highlight the login form to indicate that auto-fill is available.
5. IF the IRCTC login page structure changes and the Auto_Fill_Engine cannot detect the username field, THEN THE Extension SHALL display a notification informing the user that manual login is required.
6. WHEN the Extension is set up for the first time and encryption is enabled in settings, THE Popup_UI SHALL require the user to create a passphrase that is used to derive the Encryption_Key via PBKDF2 with a minimum of 100,000 iterations and a random salt.
7. THE Extension SHALL store the PBKDF2 salt in browser local storage and SHALL NOT store the user passphrase in any form.
8. WHEN the user opens the Extension after a browser restart and encryption is enabled, THE Popup_UI SHALL prompt the user to re-enter the passphrase to unlock encrypted data for that session.
9. WHEN encryption is disabled in settings, THE Extension SHALL skip the passphrase setup and unlock steps, and store all profile data including the IRCTC username in plaintext in browser local storage.

### Requirement 3: Train Search Auto-Fill

**User Story:** As a user, I want the extension to auto-fill the train search form with my saved journey preferences, so that I can search for trains with a single click.

#### Acceptance Criteria

1. WHEN the IRCTC train search page is loaded and a default Booking_Profile exists, THE Auto_Fill_Engine SHALL populate the source station field with the saved source station.
2. WHEN the IRCTC train search page is loaded and a default Booking_Profile exists, THE Auto_Fill_Engine SHALL populate the destination station field with the saved destination station.
3. WHEN the IRCTC train search page is loaded and a default Booking_Profile exists, THE Auto_Fill_Engine SHALL set the journey class dropdown to the saved preferred class.
4. WHEN the IRCTC train search page is loaded and a default Booking_Profile exists, THE Auto_Fill_Engine SHALL set the quota dropdown to the saved preferred quota.
5. THE Auto_Fill_Engine SHALL NOT auto-fill the date of journey field; the user must select the date manually.
6. WHEN auto-fill is applied to the Search_Form, THE Content_Script SHALL visually indicate which fields were auto-filled by applying a distinct border color to those fields.
7. THE Popup_UI SHALL provide a toggle to enable or disable auto-fill for the Search_Form.
8. IF the IRCTC Search_Form DOM structure changes and the Auto_Fill_Engine cannot detect one or more fields, THEN THE Extension SHALL skip the undetectable fields and display a warning notification listing the fields that could not be auto-filled.
9. WHEN populating the source or destination station field, THE Auto_Fill_Engine SHALL type the station name character by character with an Interaction_Delay, wait for the Station_Autocomplete dropdown to appear, and select the matching station entry from the dropdown.
10. IF the Station_Autocomplete dropdown does not appear within 3 seconds of typing, THEN THE Auto_Fill_Engine SHALL retry the station input once and display a warning notification if the retry also fails.

### Requirement 4: Train Selection Assistance

**User Story:** As a user, I want the extension to highlight my preferred trains and show availability status clearly, so that I can quickly pick the right train from the search results.

#### Acceptance Criteria

1. WHEN the Train_List is displayed and the active Booking_Profile contains Preferred_Train entries, THE Content_Script SHALL highlight the rows of preferred trains with a distinct background color.
2. WHEN the Train_List is displayed, THE Content_Script SHALL add a visual badge next to each preferred train indicating "Preferred" status.
3. WHEN the user clicks on a preferred train's availability link, THE Content_Script SHALL auto-select the preferred class if available.
4. IF no Preferred_Train entries match any train in the Train_List, THEN THE Content_Script SHALL display a notification informing the user that no preferred trains are available on the selected date.
5. THE Popup_UI SHALL provide a toggle to enable or disable train highlighting on the Train_List page.

### Requirement 5: Passenger Details Auto-Fill

**User Story:** As a user, I want the extension to auto-fill passenger details on the booking form, so that I can complete the booking faster without manually entering each passenger's information.

#### Acceptance Criteria

1. WHEN the Passenger_Form is loaded and a Booking_Profile is active, THE Auto_Fill_Engine SHALL populate passenger name, age, gender, berth preference, and food choice for each passenger in the profile.
2. THE Auto_Fill_Engine SHALL fill passenger details in the order they appear in the Booking_Profile.
3. WHEN a passenger in the active Booking_Profile has an age under 5, THE Auto_Fill_Engine SHALL skip the berth preference field for that passenger and select "No Berth Required" on the Passenger_Form.
4. WHEN the Passenger_Form has fewer passenger slots than the Booking_Profile contains, THE Auto_Fill_Engine SHALL fill only the available slots and display a notification indicating the remaining passengers were not added.
5. WHEN auto-fill is applied to the Passenger_Form, THE Content_Script SHALL visually indicate which fields were auto-filled.
6. THE Auto_Fill_Engine SHALL auto-fill the mobile number and email address fields on the Passenger_Form from the active Booking_Profile if those values are saved.
7. IF the Passenger_Form DOM structure changes and the Auto_Fill_Engine cannot detect one or more fields, THEN THE Extension SHALL skip the undetectable fields and display a warning notification.
8. THE Popup_UI SHALL provide a button to trigger auto-fill manually on the Passenger_Form, in addition to automatic filling on page load.
9. WHEN the user modifies an auto-filled field on the Passenger_Form, THE Extension SHALL NOT overwrite the user's manual changes.

### Requirement 6: Payment Page Assistance

**User Story:** As a user, I want the extension to pre-select my preferred payment method on the payment page, so that I can proceed to payment faster.

#### Acceptance Criteria

1. THE Booking_Profile SHALL support storing a preferred payment method (UPI, Net Banking, Credit Card, Debit Card, Wallet).
2. WHEN the Payment_Page is loaded and the active Booking_Profile has a preferred payment method, THE Content_Script SHALL auto-select the corresponding payment method tab.
3. THE Extension SHALL NOT store any payment credentials (card numbers, UPI IDs, bank login details) in any form.
4. WHEN the preferred payment method is auto-selected, THE Content_Script SHALL visually indicate the selection was made by the extension.
5. IF the preferred payment method is not available on the Payment_Page, THEN THE Content_Script SHALL display a notification informing the user to select an alternative payment method manually.

### Requirement 7: Tatkal Booking Mode

**User Story:** As a user, I want a dedicated Tatkal booking mode that optimizes the extension for speed during the Tatkal booking window, so that I have the highest chance of securing a Tatkal ticket.

#### Acceptance Criteria

1. THE Popup_UI SHALL provide a "Tatkal Mode" toggle that the user can enable before the Tatkal booking window opens.
2. WHEN Tatkal Mode is enabled, THE Auto_Fill_Engine SHALL set the quota to "Tatkal" on the Search_Form automatically.
3. WHEN Tatkal Mode is enabled and the Search_Form is submitted, THE Content_Script SHALL auto-fill the Passenger_Form immediately upon page load without waiting for user interaction.
4. WHEN Tatkal Mode is enabled, THE Content_Script SHALL auto-select the preferred payment method on the Payment_Page immediately upon page load.
5. WHEN Tatkal Mode is enabled, THE Popup_UI SHALL display a countdown timer showing the time remaining until the Tatkal booking window opens (10:00 AM for AC classes, 11:00 AM for non-AC classes).
6. IF Tatkal Mode is enabled and the booking window has not yet opened, THEN THE Extension SHALL display a notification reminding the user of the opening time.
7. THE Popup_UI SHALL allow the user to select between "Tatkal" and "Premium Tatkal" quota types when enabling Tatkal Mode.
8. WHEN Premium Tatkal is selected, THE Auto_Fill_Engine SHALL set the quota to "Premium Tatkal" on the Search_Form automatically.
9. WHEN Tatkal Mode is enabled (Tatkal or Premium Tatkal), THE Auto_Fill_Engine SHALL auto-fill ID_Proof type and ID_Proof number for each passenger from the active Booking_Profile on the Passenger_Form.
10. IF a passenger in the active Booking_Profile does not have ID_Proof details saved and Tatkal Mode is enabled, THEN THE Extension SHALL display a warning notification identifying the passenger missing ID_Proof details.

### Requirement 8: Booking Status Notifications

**User Story:** As a user, I want the extension to notify me about important booking events, so that I stay informed throughout the booking process.

#### Acceptance Criteria

1. WHEN the IRCTC website displays a booking confirmation page, THE Content_Script SHALL extract the PNR number and display it in a prominent notification banner.
2. WHEN the IRCTC website displays a booking failure or error message, THE Content_Script SHALL display a notification with the error details and provide a "Retry" button that re-triggers the failed action (re-submitting the form or re-selecting the payment method).
3. WHEN the IRCTC website displays a waitlist status after booking, THE Content_Script SHALL display a notification with the waitlist position.
4. THE Extension SHALL log all booking-related notifications in a history accessible from the Popup_UI.
5. IF the IRCTC website session times out during the booking process, THEN THE Content_Script SHALL display a notification alerting the user to re-login.
6. WHEN a transient error occurs (network timeout, server 5xx response, or page load failure), THE Extension SHALL automatically retry the failed page load up to 2 times with a 3-second delay between retries before displaying the error to the user.
7. IF all automatic retries are exhausted, THEN THE Extension SHALL display a notification with the error details and a manual "Retry" button.

### Requirement 9: Extension Configuration and Settings

**User Story:** As a user, I want to configure the extension's behavior and preferences, so that the extension works according to my needs.

#### Acceptance Criteria

1. THE Popup_UI SHALL provide a settings page where the user can enable or disable individual auto-fill features (search form, passenger form, payment page).
2. THE Popup_UI SHALL provide an option to select the browser notification preference (enabled or disabled).
3. THE Extension SHALL support Chrome and Edge browsers using Manifest V3.
4. WHEN the Extension is installed for the first time, THE Popup_UI SHALL display a setup wizard guiding the user to create a Booking_Profile.
5. THE Extension SHALL request only the minimum required browser permissions: access to irctc.co.in domain, storage, notifications, tabs (for focusing the IRCTC tab during captcha alerts), and downloads (for debug log and profile export).
6. THE Popup_UI SHALL provide an option to export and import Booking_Profile data as a JSON file for backup purposes.
7. WHEN Booking_Profile data is exported, THE Extension SHALL exclude any encrypted credentials (IRCTC username) from the export file.
8. WHEN Booking_Profile data is exported, THE Popup_UI SHALL prompt the user to set an export password, and THE Extension SHALL encrypt the exported JSON file using AES-256 with a key derived from the export password via PBKDF2.
9. WHEN Booking_Profile data is imported, THE Popup_UI SHALL prompt the user to enter the export password used during export to decrypt the file before importing.
10. IF the user declines to set an export password during export, THEN THE Extension SHALL display a warning that the export file contains sensitive personal data (names, ages, contact details) in plaintext and require the user to confirm before proceeding with the unencrypted export.
11. THE Popup_UI settings page SHALL provide a toggle to enable or disable encryption of stored profile data (default: disabled).
12. WHEN the user disables encryption, THE Popup_UI SHALL display a warning that disabling encryption exposes personally identifiable information (names, ages, contact details, ID proof numbers) in plaintext in browser local storage, and require the user to confirm before applying the change.
13. WHEN encryption is toggled from enabled to disabled, THE Extension SHALL decrypt all stored profile data including the IRCTC username and re-store it in plaintext. WHEN encryption is toggled from disabled to enabled, THE Extension SHALL prompt the user to create a passphrase and encrypt all stored profile data including the IRCTC username.

### Requirement 10: Captcha Handling Notification

**User Story:** As a user, I want the extension to alert me when a captcha appears during the booking flow, so that I can solve it promptly and avoid delays.

#### Acceptance Criteria

1. WHEN the IRCTC website displays a captcha challenge during any step of the booking flow, THE Content_Script SHALL display a prominent visual alert and play an audio notification to draw the user's attention.
2. THE Extension SHALL NOT attempt to solve or bypass captcha challenges automatically.
3. WHEN a captcha is detected, THE Content_Script SHALL focus the browser tab containing the IRCTC website to bring it to the foreground.
4. THE Popup_UI SHALL provide an option to enable or disable the audio notification for captcha alerts.
5. THE Content_Script SHALL detect both image-based captcha (used on the IRCTC login page) and text-based captcha (used during booking flow) by monitoring for known captcha DOM elements.
6. WHEN a page containing a captcha is loaded, THE Content_Script SHALL detect and alert the user within 500 milliseconds of the captcha element appearing in the DOM.
7. IF the IRCTC booking flow does not present a captcha on a given page, THEN THE Content_Script SHALL proceed without displaying a captcha alert for that page.

### Requirement 11: Data Security and Privacy

**User Story:** As a user, I want my personal data stored by the extension to be secure, so that my information is protected from unauthorized access.

#### Acceptance Criteria

1. THE Extension SHALL encrypt all personally identifiable information (names, ages, contact details) stored in browser local storage using AES-256 encryption with the Encryption_Key derived from the user's passphrase (as defined in Requirement 2, AC6-AC8), WHEN encryption is enabled in settings.
2. THE Extension SHALL NOT transmit any user data to external servers; all data processing shall occur locally within the browser.
3. WHEN the user chooses to delete a Booking_Profile, THE Extension SHALL permanently remove all associated data from browser storage.
4. THE Extension SHALL NOT inject any third-party tracking scripts or analytics into the IRCTC website.
5. THE Popup_UI SHALL provide a "Clear All Data" option that removes all extension data from browser storage.
6. THE Extension SHALL display a privacy notice during first-time setup explaining what data is stored and how the data is used.
7. WHEN encryption is disabled, THE Extension SHALL store profile data in plaintext in browser local storage. THE Extension SHALL display a persistent indicator in the Popup_UI when encryption is disabled to remind the user that their data is not encrypted.

### Requirement 12: Anti-Bot Awareness and Human-Like Interaction

**User Story:** As a user, I want the extension to interact with the IRCTC website in a human-like manner, so that my booking session is not flagged or blocked by IRCTC's anti-bot detection systems.

#### Acceptance Criteria

1. WHEN the Auto_Fill_Engine fills any form field, THE Auto_Fill_Engine SHALL insert a randomized Interaction_Delay between 50 and 200 milliseconds between each keystroke or field interaction.
2. WHEN the Auto_Fill_Engine fills multiple form fields in sequence, THE Auto_Fill_Engine SHALL insert a randomized delay between 300 and 800 milliseconds between completing one field and starting the next field.
3. THE Auto_Fill_Engine SHALL simulate realistic DOM events (focus, keydown, keypress, input, keyup, change, blur) for each field interaction to match the event sequence produced by human typing.
4. THE Popup_UI SHALL provide a settings option to adjust the Interaction_Delay range (minimum and maximum milliseconds) for auto-fill actions.
5. THE Popup_UI SHALL provide a "Typing Speed" control with presets (Slow, Medium, Fast, Instant) that map to predefined Interaction_Delay ranges: Slow (150–300ms keystroke, 600–1200ms field), Medium (80–180ms keystroke, 400–800ms field), Fast (30–80ms keystroke, 200–400ms field), Instant (0ms keystroke, 0ms field). Selecting a preset SHALL update the raw min/max delay values accordingly.
6. WHEN the user selects a typing speed preset, THE Extension SHALL update the Interaction_Delay range to the corresponding predefined values. WHEN the user manually adjusts the raw min/max delay values, THE Extension SHALL set the preset to "Custom".
7. THE Extension SHALL NOT submit forms automatically without a user-initiated trigger (click or keyboard shortcut); form submission shall require explicit user action.
8. IF the IRCTC website displays an access-denied or bot-detection error page, THEN THE Extension SHALL pause all auto-fill actions, display a notification informing the user, and require the user to manually resume after resolving the block.

### Requirement 13: Auto-Fill Performance

**User Story:** As a user, I want the extension to auto-fill forms within a predictable time frame, so that I can rely on the extension during time-sensitive Tatkal bookings.

#### Acceptance Criteria

1. WHEN auto-fill is triggered on the Passenger_Form with up to 4 passengers, THE Auto_Fill_Engine SHALL complete all field population within 8 seconds (inclusive of Interaction_Delays).
2. WHEN auto-fill is triggered on the Passenger_Form with up to 4 passengers and Tatkal Mode is enabled, THE Auto_Fill_Engine SHALL complete all field population within 5 seconds (using the minimum Interaction_Delay values).
3. WHEN auto-fill is triggered on the Search_Form, THE Auto_Fill_Engine SHALL complete all field population (excluding station autocomplete wait time) within 3 seconds.
4. WHEN Tatkal Mode is enabled, THE Auto_Fill_Engine SHALL use the lower bound of the configured Interaction_Delay range to minimize total fill time while maintaining human-like behavior.
5. THE Extension SHALL measure and log the total auto-fill duration for each form interaction in the Debug_Log.

### Requirement 14: Accessibility

**User Story:** As a user with accessibility needs, I want the extension's popup interface to be fully navigable via keyboard and compatible with screen readers, so that I can use the extension without relying on a mouse.

#### Acceptance Criteria

1. THE Popup_UI SHALL support full keyboard navigation for all interactive elements (buttons, toggles, form fields, tabs) using Tab, Shift+Tab, Enter, Space, and Arrow keys.
2. THE Popup_UI SHALL provide visible focus indicators on all interactive elements during keyboard navigation.
3. THE Popup_UI SHALL use ARIA labels, roles, and live regions so that screen readers can announce all interactive elements, status changes, and notifications.
4. WHEN the Content_Script displays a notification or alert on the IRCTC website, THE Content_Script SHALL use an ARIA live region with "assertive" politeness so that screen readers announce the notification immediately.
5. THE Popup_UI SHALL maintain a minimum color contrast ratio of 4.5:1 for all text content against its background.
6. THE Popup_UI SHALL ensure all form inputs have associated visible labels and programmatic label associations (using "for" and "id" attributes or aria-labelledby).

### Requirement 15: Debug Logging

**User Story:** As a user reporting an issue, I want to export a debug log of the extension's recent actions, so that I can share it with the developer for troubleshooting.

#### Acceptance Criteria

1. THE Extension SHALL maintain a Debug_Log of the last 500 actions, including timestamps, action type (auto-fill, DOM detection, notification, error), target page URL, and outcome (success or failure with error details).
2. THE Extension SHALL NOT include any personally identifiable information (names, ages, contact details, credentials) in the Debug_Log; field values shall be replaced with placeholder tokens (e.g., "[REDACTED]").
3. THE Popup_UI SHALL provide an "Export Debug Log" button that downloads the Debug_Log as a JSON file.
4. WHEN the Debug_Log exceeds 500 entries, THE Extension SHALL remove the oldest entries to maintain the 500-entry limit.
5. THE Popup_UI SHALL provide a toggle to enable or disable debug logging (disabled by default).

### Requirement 16: Profile Data Migration and Updates

**User Story:** As a user, I want the extension to handle version upgrades gracefully, so that my saved profiles are preserved and migrated when the extension is updated.

#### Acceptance Criteria

1. THE Extension SHALL store a schema version number alongside all Booking_Profile data in browser local storage.
2. WHEN the Extension is updated and the stored schema version is older than the current schema version, THE Extension SHALL automatically migrate stored Booking_Profile data to the new schema format.
3. WHEN a data migration is performed, THE Extension SHALL check available browser local storage capacity before creating a backup; IF sufficient space is available, THE Extension SHALL create a backup of the pre-migration data in browser local storage before applying the migration.
4. IF a data migration fails and a pre-migration backup exists, THEN THE Extension SHALL restore the pre-migration backup, display a notification informing the user of the failure, and provide an option to export the raw data for manual recovery.
5. IF insufficient storage space is available to create a pre-migration backup, THEN THE Extension SHALL skip the backup, display a warning notification informing the user that migration will proceed without a backup due to storage constraints, and prompt the user to export the current data manually before confirming the migration.
6. WHEN a data migration adds new required fields to the Booking_Profile schema, THE Extension SHALL populate the new fields with default values and prompt the user to review and update the migrated profiles.

### Requirement 17: Station Autocomplete Interaction

**User Story:** As a user, I want the extension to correctly interact with IRCTC's station autocomplete dropdowns, so that station names are reliably selected during auto-fill without errors.

#### Acceptance Criteria

1. WHEN the Auto_Fill_Engine populates a station field, THE Auto_Fill_Engine SHALL type a minimum of 3 characters of the station name before waiting for the Station_Autocomplete dropdown to appear.
2. WHEN the Station_Autocomplete dropdown appears, THE Auto_Fill_Engine SHALL search the dropdown entries for an exact match on the station code or station name stored in the Booking_Profile.
3. WHEN a matching entry is found in the Station_Autocomplete dropdown, THE Auto_Fill_Engine SHALL programmatically click the matching entry to select it.
4. IF no matching entry is found in the Station_Autocomplete dropdown, THEN THE Auto_Fill_Engine SHALL clear the station field, display a warning notification with the station name that could not be matched, and leave the field for manual entry.
5. THE Booking_Profile SHALL store both the station name and the station code (e.g., "NDLS" for New Delhi) for source and destination stations to improve autocomplete matching accuracy.
6. WHEN the Auto_Fill_Engine interacts with the Station_Autocomplete dropdown, THE Auto_Fill_Engine SHALL apply Interaction_Delays between typing characters and before clicking the dropdown entry to maintain human-like behavior.


### Requirement 18: Multi-Tab Conflict Prevention

**User Story:** As a user, I want the extension to be active in only one IRCTC tab at a time, so that conflicting auto-fill actions do not occur across multiple tabs.

#### Acceptance Criteria

1. WHEN the user has the IRCTC website open in multiple browser tabs, THE Extension SHALL activate the Content_Script in only one tab at a time using the Active_Tab_Lock mechanism.
2. WHEN the Extension activates in a tab, THE Extension SHALL acquire the Active_Tab_Lock and release the lock when the tab is closed or navigated away from the IRCTC website.
3. IF the user opens a second IRCTC tab while the Active_Tab_Lock is held by another tab, THEN THE Content_Script in the second tab SHALL display a notification informing the user that the extension is active in another tab and provide a button to transfer the active session to the current tab.
4. WHEN the user clicks the "Transfer Session" button in an inactive tab, THE Extension SHALL release the Active_Tab_Lock from the previously active tab and acquire the lock in the current tab.
5. IF the tab holding the Active_Tab_Lock is closed or crashes, THEN THE Extension SHALL release the stale lock within 5 seconds and allow another open IRCTC tab to acquire the lock.

### Requirement 19: IRCTC Website Version Detection

**User Story:** As a user, I want the extension to detect which version of the IRCTC website is loaded, so that the extension only operates on the supported Angular-based NGET_UI and warns me if an unsupported version is detected.

#### Acceptance Criteria

1. THE Extension SHALL target only the NGET_UI (Angular-based interface at https://www.irctc.co.in/nget/) for all auto-fill and content script operations.
2. WHEN an IRCTC page is loaded, THE Content_Script SHALL detect whether the page is the NGET_UI by checking for Angular-specific DOM markers (e.g., ng-version attribute, app-root element).
3. IF the Content_Script detects the old (non-Angular) IRCTC UI, THEN THE Extension SHALL disable all auto-fill actions on that page and display a notification informing the user that the extension supports only the new IRCTC website (NGET_UI) and provide a link to https://www.irctc.co.in/nget/train-search.
4. THE Extension SHALL support the English language version of the NGET_UI as the primary target; IF the IRCTC website is loaded in Hindi or another language, THEN THE Extension SHALL display a notification recommending the user switch to English for reliable auto-fill operation.

### Requirement 20: Browser Storage Quota Handling

**User Story:** As a user, I want the extension to handle browser storage limits gracefully, so that I do not lose data or encounter errors when storage is near capacity.

#### Acceptance Criteria

1. WHEN the Extension attempts to write data to browser local storage and the write operation fails due to a storage quota error, THE Extension SHALL display a notification informing the user that storage is full and suggest clearing old profiles or debug logs to free space.
2. THE Extension SHALL check available storage usage before performing large write operations (profile creation, data migration backup, debug log writes) and display a warning if storage usage exceeds 80% of the available quota.
3. THE Popup_UI SHALL display the current storage usage (in KB or MB) on the settings page so the user can monitor storage consumption.
4. IF a storage quota error occurs during a critical operation (profile save or data migration), THEN THE Extension SHALL preserve the existing data without corruption and inform the user of the specific operation that failed.
