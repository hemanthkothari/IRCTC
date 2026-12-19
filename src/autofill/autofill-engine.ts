// ============================================================
// Auto-Fill Engine — Orchestrates form auto-fill on IRCTC pages
// Requirements: 2.1, 2.4, 2.5, 3.1-3.10, 5.1-5.9, 6.2-6.5, 13.5, 17.1-17.6
// ============================================================

import type {
  BookingProfile,
  AutoFillSettings,
  FillResult,
  PageType,
  Station,
  DetectedFields,
} from '../types/index';

// Dependency interfaces for testability
export interface DOMInteractionDeps {
  typeText(element: HTMLInputElement, text: string, delayRange: [number, number], skipBlur?: boolean): Promise<void>;
  selectDropdownOption(dropdown: HTMLElement, value: string): Promise<boolean>;
  setSelectValue(select: HTMLSelectElement, value: string): Promise<void>;
  markAutoFilled(element: HTMLElement): void;
  waitForAutocomplete(timeoutMs: number): Promise<HTMLElement | null>;
}

export interface DelayCalculatorDeps {
  keystrokeDelay(settings: AutoFillSettings): number;
  fieldDelay(settings: AutoFillSettings): number;
}

export interface PageDetectorDeps {
  getPageType(): PageType;
  matchStationEntry(entries: HTMLElement[], station: { name: string; code: string }): HTMLElement | null;
  detectFormFields(pageType: PageType): DetectedFields;
}

export interface DebugLoggerDeps {
  log(entry: { actionType: string; targetPage: string; outcome: string; details: string; durationMs?: number }): void;
}

export interface NotificationDeps {
  showBanner(message: string, type: 'info' | 'warning' | 'error' | 'success'): void;
}

export interface AutoFillEngineDeps {
  dom: DOMInteractionDeps;
  delay: DelayCalculatorDeps;
  pageDetector: PageDetectorDeps;
  logger: DebugLoggerDeps;
  notifications: NotificationDeps;
}

/**
 * Attribute set on fields that the user has manually modified,
 * used to skip overwriting user changes during auto-fill.
 */
const USER_MODIFIED_ATTR = 'data-irctc-ext-user-modified';

function createFillResult(): FillResult {
  return { success: true, filledFields: [], skippedFields: [], durationMs: 0, warnings: [] };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isUserModified(el: HTMLElement): boolean {
  return el.getAttribute(USER_MODIFIED_ATTR) === 'true';
}

export class AutoFillEngine {
  private deps: AutoFillEngineDeps;

  constructor(deps: AutoFillEngineDeps) {
    this.deps = deps;
  }

  private log(page: string, outcome: 'success' | 'failure', details: string, durationMs?: number) {
    this.deps.logger.log({ actionType: 'autofill', targetPage: page, outcome, details, durationMs });
  }

  // --- Page detection (delegates to PageDetector) ---

  detectPageType(): PageType {
    return this.deps.pageDetector.getPageType();
  }

  // --- Station field fill ---
  // Req 17.1-17.6, 3.9, 3.10

  async fillStationField(
    field: HTMLInputElement,
    station: Station,
    settings: AutoFillSettings,
  ): Promise<FillResult> {
    const result = createFillResult();
    const start = Date.now();

    const delayRange: [number, number] = [settings.keystrokeDelayMin, settings.keystrokeDelayMax];

    this.log('search', 'success', `[Station] Typing "${station.name}" (code: ${station.code}) into field id="${field.id}" class="${field.className}"`);

    // Extract just the station name for typing — strip code suffix like " - SBC" or " - BKN (BIKANER)"
    let typingText = station.name;
    const dashIdx = typingText.indexOf(' - ');
    if (dashIdx > 0) {
      typingText = typingText.substring(0, dashIdx).trim();
    }
    // If the name is very short (< 3 chars), use the code instead
    if (typingText.length < 3) {
      typingText = station.code;
    }

    this.log('search', 'success', `[Station] Typing "${typingText}" (extracted from "${station.name}")`);

    // Type station name char-by-char with delays, skip blur to keep autocomplete open
    await this.deps.dom.typeText(field, typingText, delayRange, true);
    this.log('search', 'success', `[Station] Typed "${typingText}" (no blur). Waiting for autocomplete items...`);

    // Wait for autocomplete items to appear (not just the panel)
    const entries = await this.waitForAutocompleteItems(settings.autocompleteTimeout);

    if (entries.length === 0) {
      // Retry once
      this.log('search', 'failure', `[Station] No autocomplete items for "${typingText}". Retrying...`);
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      await this.deps.dom.typeText(field, typingText, delayRange, true);
      const retryEntries = await this.waitForAutocompleteItems(settings.autocompleteTimeout);

      if (retryEntries.length === 0) {
        result.warnings.push(`Station autocomplete timeout for "${typingText}" after retry`);
        result.success = false;
        result.durationMs = Date.now() - start;
        this.deps.notifications.showBanner(
          `Could not select station "${station.name}" — autocomplete did not appear. Please select manually.`,
          'warning',
        );
        return result;
      }
      // Use retry entries
      return this.selectStationFromEntries(field, station, retryEntries, result, start);
    }

    return this.selectStationFromEntries(field, station, entries, result, start);
  }

  /** Wait for autocomplete list items to actually appear in the DOM */
  private waitForAutocompleteItems(timeoutMs: number): Promise<HTMLElement[]> {
    const itemSelectors = [
      '.ui-autocomplete-panel li',
      '.ui-autocomplete-list-item',
      '.ui-autocomplete li',
      '.p-autocomplete-panel li',
      '.p-autocomplete-items li',
      '[role="listbox"] [role="option"]',
    ];

    return new Promise((resolve) => {
      // Check immediately
      for (const sel of itemSelectors) {
        const items = document.querySelectorAll<HTMLElement>(sel);
        if (items.length > 0) {
          this.log('search', 'success', `[Station] Found ${items.length} autocomplete items immediately via "${sel}"`);
          resolve(Array.from(items));
          return;
        }
      }

      let resolved = false;
      const observer = new MutationObserver(() => {
        for (const sel of itemSelectors) {
          const items = document.querySelectorAll<HTMLElement>(sel);
          if (items.length > 0 && !resolved) {
            resolved = true;
            observer.disconnect();
            this.log('search', 'success', `[Station] Found ${items.length} autocomplete items via "${sel}" after mutation`);
            resolve(Array.from(items));
            return;
          }
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          observer.disconnect();
          this.log('search', 'failure', `[Station] Autocomplete items timeout after ${timeoutMs}ms`);
          resolve([]);
        }
      }, timeoutMs);
    });
  }

  /** Select a station from autocomplete entries */
  private selectStationFromEntries(
    field: HTMLInputElement,
    station: Station,
    entries: HTMLElement[],
    result: FillResult,
    start: number,
  ): FillResult {
    const match = this.deps.pageDetector.matchStationEntry(entries, station);
    const sampleTexts = entries.slice(0, 3).map(e => (e.textContent ?? '').trim().substring(0, 40)).join(' | ');
    this.log('search', match ? 'success' : 'failure', `[Station] ${entries.length} items. Samples: [${sampleTexts}]. Match for "${station.code}": ${match ? 'YES' : 'NO'}`);

    if (match) {
      match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      match.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      this.deps.dom.markAutoFilled(field);
      result.filledFields.push('station');
    } else {
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      result.warnings.push(`No matching station entry for "${station.name}" (${station.code})`);
      result.success = false;
      this.deps.notifications.showBanner(
        `Station "${station.name}" (${station.code}) not found in autocomplete. Please select manually.`,
        'warning',
      );
    }

    result.durationMs = Date.now() - start;
    return result;
  }

  // --- Search form auto-fill ---
  // Req 3.1-3.6, 3.8-3.10, 13.5

  async fillSearchForm(
    profile: BookingProfile,
    settings: AutoFillSettings,
  ): Promise<FillResult> {
    const result = createFillResult();
    const start = Date.now();

    const fields = this.deps.pageDetector.detectFormFields('search');
    this.log('search', 'success', `[SearchForm] Detected fields: found=[${Array.from(fields.found.keys()).join(', ')}], missing=[${fields.missing.join(', ')}]`);

    // Source station (Req 3.1)
    const sourceField = fields.found.get('source') as HTMLInputElement | undefined;
    if (sourceField) {
      const stationResult = await this.fillStationField(sourceField, profile.journey.sourceStation, settings);
      result.filledFields.push(...stationResult.filledFields.map((f) => `source_${f}`));
      result.warnings.push(...stationResult.warnings);
      await sleep(this.deps.delay.fieldDelay(settings));
    } else {
      result.skippedFields.push('source');
      result.warnings.push('Source station field not found');
    }

    // Destination station (Req 3.2)
    const destField = fields.found.get('destination') as HTMLInputElement | undefined;
    if (destField) {
      const stationResult = await this.fillStationField(destField, profile.journey.destinationStation, settings);
      result.filledFields.push(...stationResult.filledFields.map((f) => `destination_${f}`));
      result.warnings.push(...stationResult.warnings);
      await sleep(this.deps.delay.fieldDelay(settings));
    } else {
      result.skippedFields.push('destination');
      result.warnings.push('Destination station field not found');
    }

    // Class dropdown (Req 3.3) — handles native <select> and PrimeNG <p-dropdown>
    const classEl = fields.found.get('classSelect') as HTMLElement | undefined;
    if (classEl) {
      this.log('search', 'success', `[SearchForm] Filling class dropdown: "${profile.journey.preferredClass}" (element: ${classEl.tagName} id="${classEl.id}")`);
      await this.fillDropdown(classEl, profile.journey.preferredClass);
      this.deps.dom.markAutoFilled(classEl);
      result.filledFields.push('class');
      await sleep(this.deps.delay.fieldDelay(settings));
    } else {
      result.skippedFields.push('class');
      result.warnings.push('Class dropdown not found');
    }

    // Quota dropdown (Req 3.4)
    const quotaEl = fields.found.get('quotaSelect') as HTMLElement | undefined;
    if (quotaEl) {
      this.log('search', 'success', `[SearchForm] Filling quota dropdown: "${profile.journey.preferredQuota}" (element: ${quotaEl.tagName} id="${quotaEl.id}")`);
      await this.fillDropdown(quotaEl, profile.journey.preferredQuota);
      this.deps.dom.markAutoFilled(quotaEl);
      result.filledFields.push('quota');
    } else {
      result.skippedFields.push('quota');
      result.warnings.push('Quota dropdown not found');
    }

    // Date field: use profile's departure date if set, or tomorrow for Tatkal
    const departureDate = profile.journey.departureDate;
    if (departureDate || settings.tatkalMode) {
      let dateStr = departureDate ?? '';
      if (!dateStr && settings.tatkalMode) {
        const now = new Date();
        const istOffset = 5.5 * 60 * 60 * 1000;
        const istNow = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60 * 1000);
        const tomorrow = new Date(istNow);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const dd = String(tomorrow.getDate()).padStart(2, '0');
        const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
        dateStr = `${dd}/${mm}/${tomorrow.getFullYear()}`;
      }
      if (dateStr) {
        this.log('search', 'success', `[Date] Selecting date "${dateStr}" via p-calendar click`);
        const filled = await this.selectCalendarDate(dateStr);
        if (filled) {
          result.filledFields.push('date');
        } else {
          // Fallback: try direct value set
          const dateField = fields.found.get('date') as HTMLInputElement | undefined;
          if (dateField) {
            dateField.value = dateStr;
            dateField.dispatchEvent(new Event('input', { bubbles: true }));
            dateField.dispatchEvent(new Event('change', { bubbles: true }));
            this.deps.dom.markAutoFilled(dateField);
            result.filledFields.push('date');
            this.log('search', 'success', `[Date] Fallback: set value directly to "${dateStr}"`);
          } else {
            result.skippedFields.push('date');
          }
        }
      } else {
        result.skippedFields.push('date');
      }
    } else {
      result.skippedFields.push('date');
    }

    // Warn about missing fields (Req 3.8)
    if (fields.missing.length > 0) {
      const missingNonDate = fields.missing.filter((f) => f !== 'date');
      if (missingNonDate.length > 0) {
        this.log('search', 'success', `[SearchForm] Some fields not found (ignored): ${missingNonDate.join(', ')}`);
      }
    }

    result.durationMs = Date.now() - start;
    result.success = result.warnings.length === 0;

    // Log duration (Req 13.5)
    this.deps.logger.log({
      actionType: 'autofill',
      targetPage: 'search',
      outcome: result.success ? 'success' : 'failure',
      details: `Search form auto-fill completed. Filled: ${result.filledFields.join(', ')}. Skipped: ${result.skippedFields.join(', ')}.`,
      durationMs: result.durationMs,
    });

    return result;
  }

  // --- Passenger form auto-fill ---
  // Req 5.1-5.7, 5.9

  async fillPassengerForm(
    profile: BookingProfile,
    settings: AutoFillSettings,
  ): Promise<FillResult> {
    const result = createFillResult();
    const start = Date.now();

    const fields = this.deps.pageDetector.detectFormFields('passenger');
    const delayRange: [number, number] = [settings.keystrokeDelayMin, settings.keystrokeDelayMax];
    this.log('passenger', 'success', `[PassengerForm] Starting. Profile has ${profile.passengers.length} passengers. Delay: ${delayRange[0]}-${delayRange[1]}ms. Fields found: [${Array.from(fields.found.keys()).join(', ')}], missing: [${fields.missing.join(', ')}]`);

    // Detect available passenger slots — use broad selectors for IRCTC's Angular/PrimeNG forms
    const nameFields = document.querySelectorAll<HTMLInputElement>(
      'input[id*="psgn-name"], input[formcontrolname*="passengerName"], input[formcontrolname*="psgn"], input[placeholder*="Passenger Name"], input[placeholder*="Name"], app-passenger input[type="text"], .psgn-name input',
    );
    const ageFields = document.querySelectorAll<HTMLInputElement>(
      'input[id*="psgn-age"], input[formcontrolname*="passengerAge"], input[formcontrolname*="age"], input[placeholder*="Age"], input[type="number"][maxlength="3"], app-passenger input[type="number"]',
    );
    const genderSelects = document.querySelectorAll<HTMLElement>(
      'select[formcontrolname="passengerGender"], select[formcontrolname*="passengerGender"], select[formcontrolname*="gender" i], select[id*="psgn-gender"], p-dropdown[formcontrolname*="gender" i]',
    );
    const berthSelects = document.querySelectorAll<HTMLElement>(
      'select[formcontrolname="passengerBerthChoice"], select[formcontrolname*="BerthChoice"], select[formcontrolname*="berthChoice"], select[formcontrolname*="berth" i], select[id*="psgn-berth"], p-dropdown[formcontrolname*="berth" i]',
    );
    const foodSelects = document.querySelectorAll<HTMLElement>(
      'select[formcontrolname*="foodChoice"], select[formcontrolname*="FoodChoice"], select[formcontrolname*="food" i], select[id*="psgn-food"], p-dropdown[formcontrolname*="food" i]',
    );

    // If standard selectors found nothing for berth/food, try a DOM dump to discover fields
    if (berthSelects.length === 0 || foodSelects.length === 0) {
      const allDropdowns = document.querySelectorAll<HTMLElement>('p-dropdown, select');
      const dropdownInfo = Array.from(allDropdowns).map(d => {
        const fc = d.getAttribute('formcontrolname') ?? '';
        const id = d.getAttribute('id') ?? '';
        const label = d.closest('.form-group, .field, .col')?.querySelector('label')?.textContent?.trim() ?? '';
        return `<${d.tagName.toLowerCase()} fc="${fc}" id="${id}" label="${label}">`;
      }).join(', ');
      this.log('passenger', 'success', `[PassengerForm] All dropdowns on page: [${dropdownInfo}]`);
    }

    this.log('passenger', 'success', `[PassengerForm] Found: ${nameFields.length} name, ${ageFields.length} age, ${genderSelects.length} gender, ${berthSelects.length} berth, ${foodSelects.length} food fields`);

    const availableSlots = nameFields.length;
    const passengersToFill = Math.min(profile.passengers.length, availableSlots);

    // Notify if fewer slots than passengers (Req 5.4)
    if (profile.passengers.length > availableSlots) {
      const remaining = profile.passengers.length - availableSlots;
      this.deps.notifications.showBanner(
        `Only ${availableSlots} passenger slot(s) available. ${remaining} passenger(s) from profile were not added.`,
        'warning',
      );
      result.warnings.push(`${remaining} passenger(s) could not be added — insufficient slots`);
    }

    // Fill each passenger in order (Req 5.1, 5.2)
    for (let i = 0; i < passengersToFill; i++) {
      const passenger = profile.passengers[i];

      // Name
      if (nameFields[i] && !isUserModified(nameFields[i])) {
        await this.deps.dom.typeText(nameFields[i], passenger.name, delayRange);
        this.deps.dom.markAutoFilled(nameFields[i]);
        result.filledFields.push(`passenger_${i}_name`);
        await sleep(this.deps.delay.fieldDelay(settings));
      } else if (nameFields[i] && isUserModified(nameFields[i])) {
        result.skippedFields.push(`passenger_${i}_name`);
      }

      // Age
      if (ageFields[i] && !isUserModified(ageFields[i])) {
        await this.deps.dom.typeText(ageFields[i], String(passenger.age), delayRange);
        this.deps.dom.markAutoFilled(ageFields[i]);
        result.filledFields.push(`passenger_${i}_age`);
        await sleep(this.deps.delay.fieldDelay(settings));
      } else if (ageFields[i] && isUserModified(ageFields[i])) {
        result.skippedFields.push(`passenger_${i}_age`);
      }

      // Gender — handle both native <select> and PrimeNG p-dropdown
      if (genderSelects[i] && !isUserModified(genderSelects[i])) {
        const genderEl = genderSelects[i];
        const genderTag = genderEl.tagName.toLowerCase();
        if (genderTag === 'select') {
          await this.deps.dom.setSelectValue(genderEl as HTMLSelectElement, passenger.gender);
        } else {
          // PrimeNG p-dropdown or wrapper — use fillDropdown
          await this.fillDropdown(genderEl, passenger.gender);
        }
        this.deps.dom.markAutoFilled(genderEl);
        result.filledFields.push(`passenger_${i}_gender`);
        await sleep(this.deps.delay.fieldDelay(settings));
      } else if (genderSelects[i] && isUserModified(genderSelects[i])) {
        result.skippedFields.push(`passenger_${i}_gender`);
      }

      // Berth preference — auto-select "No Berth Required" for age < 5 (Req 5.3)
      if (berthSelects[i] && !isUserModified(berthSelects[i])) {
        const berthValue = passenger.age < 5 ? 'No Berth Required' : passenger.berthPreference;
        const berthEl = berthSelects[i];
        const berthTag = berthEl.tagName.toLowerCase();
        if (berthTag === 'select') {
          await this.deps.dom.setSelectValue(berthEl as HTMLSelectElement, berthValue);
        } else {
          await this.fillDropdown(berthEl, berthValue);
        }
        this.deps.dom.markAutoFilled(berthEl);
        result.filledFields.push(`passenger_${i}_berth`);
        await sleep(this.deps.delay.fieldDelay(settings));
      } else if (berthSelects[i] && isUserModified(berthSelects[i])) {
        result.skippedFields.push(`passenger_${i}_berth`);
      }

      // Food choice — handle both native <select> and PrimeNG p-dropdown
      if (foodSelects[i] && !isUserModified(foodSelects[i])) {
        const foodEl = foodSelects[i];
        const foodTag = foodEl.tagName.toLowerCase();
        if (foodTag === 'select') {
          await this.deps.dom.setSelectValue(foodEl as HTMLSelectElement, passenger.foodChoice);
        } else {
          await this.fillDropdown(foodEl, passenger.foodChoice);
        }
        this.deps.dom.markAutoFilled(foodEl);
        result.filledFields.push(`passenger_${i}_food`);
        await sleep(this.deps.delay.fieldDelay(settings));
      } else if (foodSelects[i] && isUserModified(foodSelects[i])) {
        result.skippedFields.push(`passenger_${i}_food`);
      }
    }

    // Contact fields — mobile and email (Req 5.6)
    const mobileField = fields.found.get('mobile') as HTMLInputElement | undefined;
    if (mobileField && !isUserModified(mobileField)) {
      await this.deps.dom.typeText(mobileField, profile.contact.mobile, delayRange);
      this.deps.dom.markAutoFilled(mobileField);
      result.filledFields.push('mobile');
      await sleep(this.deps.delay.fieldDelay(settings));
    } else if (mobileField && isUserModified(mobileField)) {
      result.skippedFields.push('mobile');
    }

    const emailField = fields.found.get('email') as HTMLInputElement | undefined;
    if (emailField && !isUserModified(emailField)) {
      await this.deps.dom.typeText(emailField, profile.contact.email, delayRange);
      this.deps.dom.markAutoFilled(emailField);
      result.filledFields.push('email');
    } else if (emailField && isUserModified(emailField)) {
      result.skippedFields.push('email');
    }

    // Booking options: Auto Upgradation & Confirm Berths Only
    // IRCTC may use native checkboxes, PrimeNG p-checkbox, or custom Angular components
    if (profile.bookingOptions) {
      await this.handleBookingOption(
        'autoUpgradation',
        profile.bookingOptions.autoUpgradation,
        ['input#autoUpgradation', 'input[formcontrolname="autoUpgradationSelected"]', 'input[formcontrolname="autoUpgradation"]', 'input[id*="autoUpgrade"]', 'input[name*="autoUpgrade"]', 'p-checkbox[formcontrolname*="upgrade" i]'],
        'auto upgradation',
        result,
      );

      await this.handleBookingOption(
        'confirmBerthsOnly',
        profile.bookingOptions.confirmBerthsOnly,
        ['input[formcontrolname="confirmBerths"]', 'input[id*="confirmberths"]', 'input[name*="confirmberths"]', 'input[id*="onlyConfirm"]', 'p-checkbox[formcontrolname*="confirm" i]'],
        'confirm berths',
        result,
      );
    }

    // Warn about missing fields (Req 5.7)
    if (fields.missing.length > 0) {
      // Log silently — don't show banner for missing fields (they may not exist on this page)
      this.log('passenger', 'success', `[PassengerForm] Some fields not found (ignored): ${fields.missing.join(', ')}`);
    }

    result.durationMs = Date.now() - start;
    result.success = result.warnings.length === 0;

    // Log duration (Req 13.5)
    this.deps.logger.log({
      actionType: 'autofill',
      targetPage: 'passenger',
      outcome: result.success ? 'success' : 'failure',
      details: `Passenger form auto-fill completed. Filled: ${result.filledFields.join(', ')}. Skipped: ${result.skippedFields.join(', ')}.`,
      durationMs: result.durationMs,
    });

    return result;
  }

  /**
   * Handle a booking option checkbox — finds by selectors or by label text,
   * supports native checkboxes and PrimeNG p-checkbox.
   */
  private async handleBookingOption(
    fieldName: string,
    desiredState: boolean,
    selectors: string[],
    labelSearchText: string,
    result: FillResult,
  ): Promise<void> {
    // Strategy 1: Find by CSS selectors
    let checkbox: HTMLInputElement | null = null;
    for (const sel of selectors) {
      checkbox = document.querySelector<HTMLInputElement>(sel);
      if (checkbox) break;
    }

    // Strategy 2: Find by label text — look for text containing the search term
    if (!checkbox) {
      const allLabels = document.querySelectorAll('label, span, p, div');
      for (const label of Array.from(allLabels)) {
        const text = (label.textContent ?? '').trim().toLowerCase();
        if (text.includes(labelSearchText) && text.length < 100) {
          // Found the label — look for checkbox nearby
          const parent = label.closest('.form-group, .col, div, p, label');
          if (parent) {
            checkbox = parent.querySelector<HTMLInputElement>('input[type="checkbox"]');
            if (!checkbox) {
              // PrimeNG: look for p-checkbox and click its label/box
              const pCheckbox = parent.querySelector<HTMLElement>('p-checkbox, .ui-chkbox, .p-checkbox');
              if (pCheckbox) {
                const box = pCheckbox.querySelector<HTMLElement>('.ui-chkbox-box, .p-checkbox-box, span');
                if (box) {
                  box.click();
                  this.log('passenger', 'success', `[BookingOption] Clicked PrimeNG checkbox for "${fieldName}"`);
                  result.filledFields.push(fieldName);
                  return;
                }
              }
            }
          }
          break;
        }
      }
    }

    if (checkbox) {
      if (checkbox.checked !== desiredState) {
        checkbox.checked = desiredState;
        checkbox.click();
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        this.deps.dom.markAutoFilled(checkbox);
        this.log('passenger', 'success', `[BookingOption] Set "${fieldName}" to ${desiredState}`);
      }
      result.filledFields.push(fieldName);
    } else {
      this.log('passenger', 'success', `[BookingOption] "${fieldName}" checkbox not found (may not be on this page)`);
    }
  }

  // --- Payment method selection ---
  // Req 6.2-6.5

  async selectPaymentMethod(
    method: string,
  ): Promise<FillResult> {
    const result = createFillResult();
    const start = Date.now();

    const fields = this.deps.pageDetector.detectFormFields('payment');
    const paymentContainer = fields.found.get('paymentTab');

    if (!paymentContainer) {
      result.success = false;
      result.warnings.push('Payment tab container not found');
      this.deps.notifications.showBanner(
        'Payment options not found. Please select payment method manually.',
        'warning',
      );
      result.durationMs = Date.now() - start;
      return result;
    }

    // Search for a tab/button matching the payment method
    const tabs = paymentContainer.querySelectorAll<HTMLElement>(
      'a, button, div[class*="pay"], li, span, [role="tab"]',
    );
    const methodLower = method.toLowerCase();
    let matched = false;

    for (const tab of Array.from(tabs)) {
      const text = (tab.textContent ?? '').toLowerCase().trim();
      if (text.includes(methodLower)) {
        tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        tab.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        tab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        this.deps.dom.markAutoFilled(tab);
        result.filledFields.push('paymentMethod');
        matched = true;
        break;
      }
    }

    if (!matched) {
      result.success = false;
      result.warnings.push(`Payment method "${method}" not available`);
      this.deps.notifications.showBanner(
        `Preferred payment method "${method}" is not available. Please select an alternative manually.`,
        'warning',
      );
    }

    result.durationMs = Date.now() - start;

    this.deps.logger.log({
      actionType: 'autofill',
      targetPage: 'payment',
      outcome: matched ? 'success' : 'failure',
      details: `Payment method selection: ${method}. ${matched ? 'Selected' : 'Not found'}.`,
      durationMs: result.durationMs,
    });

    return result;
  }

  // --- Login username fill ---
  // Req 2.1, 2.4, 2.5

  async fillLoginUsername(
    username: string,
    password?: string,
  ): Promise<FillResult> {
    const result = createFillResult();
    const start = Date.now();

    const fields = this.deps.pageDetector.detectFormFields('login');
    const usernameField = fields.found.get('username') as HTMLInputElement | undefined;

    if (!usernameField) {
      result.success = false;
      result.warnings.push('Username field not found');
      this.deps.notifications.showBanner(
        'Login username field not detected. Please enter credentials manually.',
        'warning',
      );
      result.durationMs = Date.now() - start;
      return result;
    }

    // Populate username (Req 2.1)
    await this.deps.dom.typeText(usernameField, username, [50, 150]);
    this.deps.dom.markAutoFilled(usernameField);
    result.filledFields.push('username');

    // Populate password if provided
    if (password) {
      const passwordField = fields.found.get('password') as HTMLInputElement | undefined;
      if (passwordField) {
        await this.deps.dom.typeText(passwordField, password, [50, 150]);
        this.deps.dom.markAutoFilled(passwordField);
        result.filledFields.push('password');
      }
    }

    // Highlight login form to indicate auto-fill available (Req 2.4)
    const loginForm = usernameField.closest('form') ?? usernameField.parentElement;
    if (loginForm) {
      (loginForm as HTMLElement).style.boxShadow = '0 0 8px 2px rgba(76, 175, 80, 0.4)';
      (loginForm as HTMLElement).style.borderRadius = '4px';
    }

    result.durationMs = Date.now() - start;

    this.deps.logger.log({
      actionType: 'autofill',
      targetPage: 'login',
      outcome: 'success',
      details: 'Login username auto-filled.',
      durationMs: result.durationMs,
    });

    return result;
  }

  /**
   * Select a date in IRCTC's p-calendar by clicking the calendar input to open it,
   * navigating to the right month, and clicking the day.
   */
  private async selectCalendarDate(dateStr: string): Promise<boolean> {
    // Parse DD/MM/YYYY
    const [ddStr, mmStr, yyyyStr] = dateStr.split('/');
    const targetDay = parseInt(ddStr, 10);
    const targetMonth = parseInt(mmStr, 10) - 1; // 0-indexed
    const targetYear = parseInt(yyyyStr, 10);

    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const targetMonthName = months[targetMonth] ?? '';

    this.log('search', 'success', `[Calendar] Opening calendar to select ${targetDay} ${targetMonthName} ${targetYear}`);

    // Click the calendar input to open the datepicker
    const calendarInput = document.querySelector<HTMLInputElement>('p-calendar input, .p-calendar input, input[formcontrolname="journeyDate"]');
    if (!calendarInput) {
      this.log('search', 'failure', `[Calendar] Calendar input not found`);
      return false;
    }

    calendarInput.click();
    calendarInput.dispatchEvent(new Event('focus', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));

    // Navigate to the correct month/year
    for (let attempts = 0; attempts < 12; attempts++) {
      // Check current month/year displayed in the calendar header
      const header = document.querySelector<HTMLElement>('.ui-datepicker-title, .p-datepicker-title, .p-datepicker-header');
      const headerText = (header?.textContent ?? '').trim();
      this.log('search', 'success', `[Calendar] Current header: "${headerText}"`);

      if (headerText.toLowerCase().includes(targetMonthName.toLowerCase()) && headerText.includes(String(targetYear))) {
        // Correct month — find and click the day
        const dayCells = document.querySelectorAll<HTMLElement>(
          '.ui-datepicker-calendar td a, .ui-datepicker-calendar td span, ' +
          '.p-datepicker-calendar td span, .p-datepicker-calendar td a, ' +
          'table.p-datepicker-calendar td > span'
        );

        for (const cell of Array.from(dayCells)) {
          const cellText = (cell.textContent ?? '').trim();
          const cellDay = parseInt(cellText, 10);
          // Make sure it's not a disabled/other-month cell
          const isDisabled = cell.closest('td')?.classList.contains('ui-datepicker-other-month') ||
                            cell.closest('td')?.classList.contains('p-datepicker-other-month') ||
                            cell.closest('td')?.classList.contains('ui-state-disabled');
          if (cellDay === targetDay && !isDisabled) {
            this.log('search', 'success', `[Calendar] Clicking day ${targetDay}`);
            cell.click();
            return true;
          }
        }

        this.log('search', 'failure', `[Calendar] Day ${targetDay} not found in calendar`);
        return false;
      }

      // Click next month button
      const nextBtn = document.querySelector<HTMLElement>(
        '.ui-datepicker-next, .p-datepicker-next, a.ui-datepicker-next, button.p-datepicker-next'
      );
      if (nextBtn) {
        nextBtn.click();
        await new Promise((r) => setTimeout(r, 300));
      } else {
        this.log('search', 'failure', `[Calendar] Next month button not found`);
        return false;
      }
    }

    this.log('search', 'failure', `[Calendar] Could not navigate to ${targetMonthName} ${targetYear}`);
    return false;
  }

  /**
   * Fill a dropdown — handles native <select> and PrimeNG <p-dropdown>.
   * For p-dropdown: clicks to open, waits for overlay, selects matching item.
   */
  private async fillDropdown(el: HTMLElement, value: string): Promise<void> {
    const tag = el.tagName.toLowerCase();
    this.log('search', 'success', `[Dropdown] Filling <${tag}> with "${value}" (id="${el.id}")`);

    // Native <select>
    if (tag === 'select') {
      await this.deps.dom.setSelectValue(el as HTMLSelectElement, value);
      this.log('search', 'success', `[Dropdown] Native <select> set to "${value}"`);
      return;
    }

    // PrimeNG p-dropdown: find and click the trigger to open
    const trigger = el.querySelector('.ui-dropdown-trigger, .p-dropdown-trigger, .ui-dropdown-label, [role="button"]') ?? el;
    this.log('search', 'success', `[Dropdown] Clicking trigger: <${(trigger as HTMLElement).tagName} class="${(trigger as HTMLElement).className?.substring(0, 40)}">`);
    (trigger as HTMLElement).click();

    // Wait for overlay to render
    await new Promise((r) => setTimeout(r, 600));

    // Search ALL visible dropdown items in the entire document (overlay is appended to body)
    const allSelectors = [
      'li.ui-dropdown-item',
      '.ui-dropdown-item',
      'li.p-dropdown-item',
      '.p-dropdown-item',
      '.ui-dropdown-items-wrapper li',
      '[role="option"]',
    ];

    const valueLower = value.toLowerCase().trim();
    let allItems: HTMLElement[] = [];

    for (const sel of allSelectors) {
      const items = document.querySelectorAll<HTMLElement>(sel);
      if (items.length > 0) {
        allItems = Array.from(items);
        const texts = allItems.slice(0, 8).map(i => `"${(i.textContent ?? '').trim()}"`).join(', ');
        this.log('search', 'success', `[Dropdown] Found ${items.length} items via "${sel}": [${texts}]`);
        break;
      }
    }

    if (allItems.length === 0) {
      this.log('search', 'failure', `[Dropdown] No overlay items found after clicking. Trying fallback.`);
      // Try clicking the inner input and setting its value
      const innerInput = el.querySelector('input');
      if (innerInput) {
        innerInput.value = value;
        innerInput.dispatchEvent(new Event('input', { bubbles: true }));
        innerInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    // Match: exact match first, then partial (value appears in item text), then item text contains value in parentheses
    for (const item of allItems) {
      const text = (item.textContent ?? '').trim().toLowerCase();
      if (text === valueLower) {
        item.click();
        this.log('search', 'success', `[Dropdown] Exact match: "${(item.textContent ?? '').trim()}"`);
        return;
      }
    }
    for (const item of allItems) {
      const text = (item.textContent ?? '').trim().toLowerCase();
      // Match "3A" in "AC 3 Tier (3A)" or "GENERAL" in "GENERAL"
      if (text.includes(valueLower) || text.includes(`(${valueLower})`)) {
        item.click();
        this.log('search', 'success', `[Dropdown] Partial match: "${(item.textContent ?? '').trim()}" contains "${value}"`);
        return;
      }
    }

    this.log('search', 'failure', `[Dropdown] No match for "${value}" in ${allItems.length} items. Closing overlay.`);
    // Close overlay by pressing Escape
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
}
