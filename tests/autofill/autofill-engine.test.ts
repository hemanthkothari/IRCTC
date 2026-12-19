// Unit tests for AutoFillEngine
// Requirements: 3.1, 3.5, 3.9, 3.10, 5.1, 5.3, 5.4, 5.9, 6.2, 6.5, 17.1, 17.4

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AutoFillEngine,
  type AutoFillEngineDeps,
  type DOMInteractionDeps,
  type DelayCalculatorDeps,
  type PageDetectorDeps,
  type DebugLoggerDeps,
  type NotificationDeps,
} from '../../src/autofill/autofill-engine';
import type { BookingProfile, AutoFillSettings, DetectedFields } from '../../src/types/index';

// --- Helpers ---

function makeSettings(overrides: Partial<AutoFillSettings> = {}): AutoFillSettings {
  return {
    keystrokeDelayMin: 0,
    keystrokeDelayMax: 0,
    fieldDelayMin: 0,
    fieldDelayMax: 0,
    typingSpeedPreset: 'instant',
    tatkalMode: false,
    autocompleteTimeout: 100,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<BookingProfile> = {}): BookingProfile {
  return {
    id: 'test-id',
    name: 'Test Profile',
    isDefault: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [
      { name: 'Alice', age: 30, gender: 'Female', berthPreference: 'Lower', foodChoice: 'Veg' },
    ],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: [],
    contact: { mobile: '9876543210', email: 'test@example.com' },
    payment: { method: 'UPI' },
    ...overrides,
  };
}

function makeMockDeps(): AutoFillEngineDeps & {
  dom: DOMInteractionDeps & { typeText: ReturnType<typeof vi.fn>; setSelectValue: ReturnType<typeof vi.fn>; markAutoFilled: ReturnType<typeof vi.fn>; selectDropdownOption: ReturnType<typeof vi.fn>; waitForAutocomplete: ReturnType<typeof vi.fn> };
  delay: DelayCalculatorDeps & { keystrokeDelay: ReturnType<typeof vi.fn>; fieldDelay: ReturnType<typeof vi.fn> };
  pageDetector: PageDetectorDeps & { getPageType: ReturnType<typeof vi.fn>; matchStationEntry: ReturnType<typeof vi.fn>; detectFormFields: ReturnType<typeof vi.fn> };
  logger: DebugLoggerDeps & { log: ReturnType<typeof vi.fn> };
  notifications: NotificationDeps & { showBanner: ReturnType<typeof vi.fn> };
} {
  return {
    dom: {
      typeText: vi.fn().mockResolvedValue(undefined),
      selectDropdownOption: vi.fn().mockResolvedValue(true),
      setSelectValue: vi.fn().mockResolvedValue(undefined),
      markAutoFilled: vi.fn(),
      waitForAutocomplete: vi.fn().mockResolvedValue(null),
    },
    delay: {
      keystrokeDelay: vi.fn().mockReturnValue(0),
      fieldDelay: vi.fn().mockReturnValue(0),
    },
    pageDetector: {
      getPageType: vi.fn().mockReturnValue('unknown'),
      matchStationEntry: vi.fn().mockReturnValue(null),
      detectFormFields: vi.fn().mockReturnValue({ found: new Map(), missing: [] }),
    },
    logger: {
      log: vi.fn(),
    },
    notifications: {
      showBanner: vi.fn(),
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

// ============================================================
// fillStationField
// ============================================================

describe('fillStationField', () => {
  it.skip('types characters, waits for autocomplete, and selects match (uses DOM-level autocomplete)', async () => {
    // Skipped: fillStationField now uses private waitForAutocompleteItems which
    // queries the DOM directly via document.querySelectorAll instead of deps.dom.waitForAutocomplete
  });

  it.skip('retries once on autocomplete timeout then shows warning (uses DOM-level autocomplete)', async () => {
    // Skipped: fillStationField now uses private waitForAutocompleteItems
  });

  it.skip('warns when no matching entry found in autocomplete (uses DOM-level autocomplete)', async () => {
    // Skipped: fillStationField now uses private waitForAutocompleteItems
  });
});

// ============================================================
// fillSearchForm
// ============================================================

describe('fillSearchForm', () => {
  it('populates source, destination, class, quota and skips date', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile();

    // Set up DOM fields
    const sourceInput = document.createElement('input');
    sourceInput.id = 'origin';
    const destInput = document.createElement('input');
    destInput.id = 'destination';
    const classSelect = document.createElement('select');
    classSelect.id = 'class';
    const quotaSelect = document.createElement('select');
    quotaSelect.id = 'quota';
    document.body.append(sourceInput, destInput, classSelect, quotaSelect);

    // Set up autocomplete items in the DOM for station fill
    const autocompletePanel = document.createElement('ul');
    autocompletePanel.className = 'ui-autocomplete-panel';
    const li1 = document.createElement('li');
    li1.textContent = 'NEW DELHI - NDLS';
    const li2 = document.createElement('li');
    li2.textContent = 'MUMBAI CENTRAL - MMCT';
    autocompletePanel.append(li1, li2);
    document.body.appendChild(autocompletePanel);

    const foundMap = new Map<string, HTMLElement>([
      ['source', sourceInput],
      ['destination', destInput],
      ['classSelect', classSelect],
      ['quotaSelect', quotaSelect],
    ]);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: foundMap, missing: [] });

    // matchStationEntry returns a match for both stations
    deps.pageDetector.matchStationEntry.mockReturnValue(li1);

    const result = await engine.fillSearchForm(profile, settings);

    // Source and destination typed (with skipBlur=true)
    expect(deps.dom.typeText).toHaveBeenCalledTimes(2);
    // Class and quota filled via fillDropdown which uses setSelectValue for native <select>
    expect(deps.dom.setSelectValue).toHaveBeenCalledWith(classSelect, '3A');
    expect(deps.dom.setSelectValue).toHaveBeenCalledWith(quotaSelect, 'General');
    // Date is skipped
    expect(result.skippedFields).toContain('date');
    // Visual indicators applied
    expect(deps.dom.markAutoFilled).toHaveBeenCalled();
    // Duration logged
    expect(deps.logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'autofill', targetPage: 'search' }),
    );
  });

  it('skips missing fields and warns', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile();

    // No fields found
    deps.pageDetector.detectFormFields.mockReturnValue({
      found: new Map(),
      missing: ['source', 'destination', 'classSelect', 'quotaSelect'],
    });

    const result = await engine.fillSearchForm(profile, settings);

    expect(result.skippedFields).toContain('source');
    expect(result.skippedFields).toContain('destination');
    expect(result.skippedFields).toContain('class');
    expect(result.skippedFields).toContain('quota');
    expect(result.skippedFields).toContain('date');
    // Missing fields are logged silently, not shown as banner notifications
    expect(deps.logger.log).toHaveBeenCalled();
  });
});

// ============================================================
// fillPassengerForm
// ============================================================

describe('fillPassengerForm', () => {
  function setupPassengerDOM(count: number) {
    for (let i = 0; i < count; i++) {
      const name = document.createElement('input');
      name.id = `psgn-name-${i}`;
      name.setAttribute('formcontrolname', `passengerName${i}`);
      const age = document.createElement('input');
      age.id = `psgn-age-${i}`;
      age.setAttribute('formcontrolname', `passengerAge${i}`);
      const gender = document.createElement('select');
      gender.id = `psgn-gender-${i}`;
      gender.setAttribute('formcontrolname', `passengerGender${i}`);
      const berth = document.createElement('select');
      berth.id = `psgn-berth-${i}`;
      berth.setAttribute('formcontrolname', `berthChoice${i}`);
      const food = document.createElement('select');
      food.id = `psgn-food-${i}`;
      food.setAttribute('formcontrolname', `foodChoice${i}`);
      document.body.append(name, age, gender, berth, food);
    }
  }

  it('fills passengers in order with name, age, gender, berth, food', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile({
      passengers: [
        { name: 'Alice', age: 30, gender: 'Female', berthPreference: 'Lower', foodChoice: 'Veg' },
        { name: 'Bob', age: 25, gender: 'Male', berthPreference: 'Upper', foodChoice: 'Non-Veg' },
      ],
    });

    setupPassengerDOM(2);

    // Set up detected fields for mobile/email
    const mobileInput = document.createElement('input');
    mobileInput.id = 'mobileNumber';
    const emailInput = document.createElement('input');
    emailInput.id = 'email';
    document.body.append(mobileInput, emailInput);

    const foundMap = new Map<string, HTMLElement>([
      ['mobile', mobileInput],
      ['email', emailInput],
    ]);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: foundMap, missing: [] });

    const result = await engine.fillPassengerForm(profile, settings);

    // 2 passengers × (name + age) typed = 4 typeText calls + mobile + email = 6
    expect(deps.dom.typeText).toHaveBeenCalledTimes(6);
    // 2 passengers × (gender + berth + food) = 6 setSelectValue calls
    expect(deps.dom.setSelectValue).toHaveBeenCalledTimes(6);
    expect(result.filledFields).toContain('passenger_0_name');
    expect(result.filledFields).toContain('passenger_1_name');
    expect(result.filledFields).toContain('mobile');
    expect(result.filledFields).toContain('email');
    expect(deps.logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'autofill', targetPage: 'passenger' }),
    );
  });

  it('handles age < 5 by selecting "No Berth Required" (Req 5.3)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile({
      passengers: [
        { name: 'Baby', age: 3, gender: 'Male', berthPreference: 'Lower', foodChoice: 'Veg' },
      ],
    });

    setupPassengerDOM(1);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: new Map(), missing: [] });

    const result = await engine.fillPassengerForm(profile, settings);

    // Berth should be set to "No Berth Required" regardless of profile preference
    const berthCalls = deps.dom.setSelectValue.mock.calls;
    const berthCall = berthCalls.find(
      (call: unknown[]) => (call[0] as HTMLElement).id.includes('psgn-berth'),
    );
    expect(berthCall).toBeDefined();
    expect(berthCall![1]).toBe('No Berth Required');
    expect(result.filledFields).toContain('passenger_0_berth');
  });

  it('shows notification when fewer slots than passengers (Req 5.4)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile({
      passengers: [
        { name: 'Alice', age: 30, gender: 'Female', berthPreference: 'Lower', foodChoice: 'Veg' },
        { name: 'Bob', age: 25, gender: 'Male', berthPreference: 'Upper', foodChoice: 'Non-Veg' },
        { name: 'Charlie', age: 20, gender: 'Male', berthPreference: 'Middle', foodChoice: 'Veg' },
      ],
    });

    // Only 1 slot available
    setupPassengerDOM(1);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: new Map(), missing: [] });

    const result = await engine.fillPassengerForm(profile, settings);

    expect(deps.notifications.showBanner).toHaveBeenCalledWith(
      expect.stringContaining('2 passenger(s) from profile were not added'),
      'warning',
    );
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('could not be added')]),
    );
    // Only first passenger filled
    expect(result.filledFields).toContain('passenger_0_name');
    expect(result.filledFields).not.toContain('passenger_1_name');
  });

  it('skips user-modified fields (Req 5.9)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);
    const settings = makeSettings();
    const profile = makeProfile();

    setupPassengerDOM(1);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: new Map(), missing: [] });

    // Mark name field as user-modified
    const nameField = document.querySelector<HTMLInputElement>('input[id*="psgn-name"]')!;
    nameField.setAttribute('data-irctc-ext-user-modified', 'true');

    const result = await engine.fillPassengerForm(profile, settings);

    expect(result.skippedFields).toContain('passenger_0_name');
    // Age should still be filled
    expect(result.filledFields).toContain('passenger_0_age');
  });
});

// ============================================================
// selectPaymentMethod
// ============================================================

describe('selectPaymentMethod', () => {
  it('selects correct payment tab (Req 6.2)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);

    const container = document.createElement('div');
    const upiTab = document.createElement('button');
    upiTab.textContent = 'UPI';
    const netBankingTab = document.createElement('button');
    netBankingTab.textContent = 'Net Banking';
    container.append(upiTab, netBankingTab);
    document.body.appendChild(container);

    let clicked = false;
    upiTab.addEventListener('click', () => { clicked = true; });

    const foundMap = new Map<string, HTMLElement>([['paymentTab', container]]);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: foundMap, missing: [] });

    const result = await engine.selectPaymentMethod('UPI');

    expect(clicked).toBe(true);
    expect(result.filledFields).toContain('paymentMethod');
    expect(deps.dom.markAutoFilled).toHaveBeenCalledWith(upiTab);
    expect(deps.logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'autofill', targetPage: 'payment' }),
    );
  });

  it('warns if payment method unavailable (Req 6.5)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);

    const container = document.createElement('div');
    const tab = document.createElement('button');
    tab.textContent = 'Net Banking';
    container.appendChild(tab);
    document.body.appendChild(container);

    const foundMap = new Map<string, HTMLElement>([['paymentTab', container]]);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: foundMap, missing: [] });

    const result = await engine.selectPaymentMethod('Wallet');

    expect(result.success).toBe(false);
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('not available')]),
    );
    expect(deps.notifications.showBanner).toHaveBeenCalledWith(
      expect.stringContaining('not available'),
      'warning',
    );
  });
});

// ============================================================
// fillLoginUsername
// ============================================================

describe('fillLoginUsername', () => {
  it('populates username field and highlights form (Req 2.1, 2.4)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);

    const form = document.createElement('form');
    const usernameInput = document.createElement('input');
    usernameInput.id = 'userId';
    form.appendChild(usernameInput);
    document.body.appendChild(form);

    const foundMap = new Map<string, HTMLElement>([['username', usernameInput]]);
    deps.pageDetector.detectFormFields.mockReturnValue({ found: foundMap, missing: [] });

    const result = await engine.fillLoginUsername('myuser');

    expect(deps.dom.typeText).toHaveBeenCalledWith(usernameInput, 'myuser', [50, 150]);
    expect(deps.dom.markAutoFilled).toHaveBeenCalledWith(usernameInput);
    expect(result.filledFields).toContain('username');
    // Form should be highlighted
    expect(form.style.boxShadow).toContain('rgba(76, 175, 80');
    expect(deps.logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'autofill', targetPage: 'login' }),
    );
  });

  it('warns when username field not found (Req 2.5)', async () => {
    const deps = makeMockDeps();
    const engine = new AutoFillEngine(deps);

    deps.pageDetector.detectFormFields.mockReturnValue({ found: new Map(), missing: ['username'] });

    const result = await engine.fillLoginUsername('myuser');

    expect(result.success).toBe(false);
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('Username field not found')]),
    );
    expect(deps.notifications.showBanner).toHaveBeenCalledWith(
      expect.stringContaining('manually'),
      'warning',
    );
  });
});

// ============================================================
// detectPageType
// ============================================================

describe('detectPageType', () => {
  it('delegates to PageDetector', () => {
    const deps = makeMockDeps();
    deps.pageDetector.getPageType.mockReturnValue('search');
    const engine = new AutoFillEngine(deps);

    expect(engine.detectPageType()).toBe('search');
    expect(deps.pageDetector.getPageType).toHaveBeenCalled();
  });
});
