// ============================================================
// Smart Handler — Watches IRCTC DOM continuously and acts
// Single source of truth for all page-specific logic:
// login popups, confirm dialogs, search button click,
// train selection, availability booking, passenger fill,
// payment selection, confirmation PNR extraction,
// error detection (bot/session/booking errors)
// ============================================================

import type { BookingProfile, ExtensionSettings, AutoFillSettings } from '../types/index';

export interface SmartHandlerDeps {
  document: Document;
  autoFill: {
    fillLoginUsername(username: string, password?: string): Promise<any>;
    fillSearchForm(profile: BookingProfile, settings: AutoFillSettings): Promise<any>;
    fillPassengerForm(profile: BookingProfile, settings: AutoFillSettings): Promise<any>;
    selectPaymentMethod(method: string): Promise<any>;
  };
  logger: { log(entry: { actionType: string; targetPage: string; outcome: string; details: string }): void };
  notifications: { showBanner(msg: string, type: string, actions?: Array<{ label: string; callback: () => void }>): void };
}

interface SmartHandlerConfig {
  profile: BookingProfile;
  settings: ExtensionSettings;
  autoFillSettings: AutoFillSettings;
}

// --- Bot-detection / access-denied patterns ---
const BOT_DETECTION_PATTERNS = [
  /irctc[\s\S]{0,50}access[\s-]*denied/i,
  /bot[\s-]*detect(?:ed|ion)/i,
  /your[\s\S]{0,20}(?:ip|access)[\s\S]{0,20}blocked/i,
  /unusual[\s-]*traffic[\s-]*detected/i,
];

// --- Session timeout patterns ---
const SESSION_TIMEOUT_PATTERNS = [
  /your\s+session\s+(?:has\s+)?(?:expired|timed?\s*out)/i,
  /session\s+(?:has\s+)?expired[\s.,!]/i,
  /please\s+(?:re-?)?login\s+again\s+to\s+continue/i,
];

// --- Booking error patterns ---
const BOOKING_ERROR_PATTERNS = [
  /booking\s+(?:has\s+)?fail(?:ed)?/i,
  /transaction\s+(?:has\s+)?fail(?:ed)?/i,
  /payment\s+(?:has\s+)?fail(?:ed)?/i,
  /unable\s+to\s+process\s+(?:your\s+)?(?:booking|request|transaction)/i,
];

// --- Waitlist pattern ---
const WAITLIST_PATTERN = /waitlist|WL\s*(\d+)/i;

/**
 * Creates a MutationObserver that watches the IRCTC page and handles
 * popups, dialogs, train selection, and page transitions automatically.
 */
export function createSmartHandler(deps: SmartHandlerDeps, config: SmartHandlerConfig): { destroy(): void } {
  const { profile, settings } = config;
  const doc = deps.document;
  const handled = new Set<string>(); // track what we've already handled
  let autofillPaused = false;

  function log(details: string) {
    deps.logger.log({ actionType: 'autofill', targetPage: 'smart-handler', outcome: 'success', details });
  }

  function logFail(details: string) {
    deps.logger.log({ actionType: 'autofill', targetPage: 'smart-handler', outcome: 'failure', details });
  }

  function once(key: string, fn: () => void) {
    if (handled.has(key)) return;
    handled.add(key);
    fn();
  }

  // --- Error detection (Req 8.2, 8.5, 12.8) ---
  function handleErrorDetection() {
    const bodyText = doc.body?.textContent ?? '';

    // Req 12.8: bot-detection / access-denied → pause all auto-fill
    if (BOT_DETECTION_PATTERNS.some((p) => p.test(bodyText))) {
      once('bot-detection', () => {
        autofillPaused = true;
        deps.notifications.showBanner(
          'IRCTC has detected unusual activity. Auto-fill has been paused. Please resolve the block and click "Resume" to continue.',
          'error',
          [{
            label: 'Resume',
            callback: () => {
              autofillPaused = false;
              log('Auto-fill resumed by user after bot-detection pause');
            },
          }],
        );
        logFail('Bot-detection/access-denied page detected. Auto-fill paused.');
      });
      return true; // signal callers to skip further processing
    }

    // IRCTC error page ("Sorry!!! Please Try again!!") — auto-redirect and restart flow
    if (window.location.href.includes('/nget/error') || /sorry[\s!]*please\s+try\s+again/i.test(bodyText)) {
      once('irctc-error-page', () => {
        log('[Error] IRCTC error page detected. Restarting booking flow...');
        deps.notifications.showBanner(
          'IRCTC session error. Restarting booking flow...',
          'warning',
        );
        // Redirect to search page after a short delay — the smart handler
        // will automatically start the full flow (search fill → train list → passenger)
        setTimeout(() => {
          window.location.href = 'https://www.irctc.co.in/nget/train-search';
          log('[Error] Redirected to search page to restart flow');
        }, 1500);
      });
      return true;
    }

    // Req 8.5: session timeout → show re-login notification
    if (SESSION_TIMEOUT_PATTERNS.some((p) => p.test(bodyText))) {
      once('session-timeout', () => {
        deps.notifications.showBanner(
          'Your IRCTC session has timed out. Please log in again to continue.',
          'error',
        );
        logFail('Session timeout detected');
      });
      return true;
    }

    // Req 8.2: booking error
    for (const pattern of BOOKING_ERROR_PATTERNS) {
      const match = bodyText.match(pattern);
      if (match) {
        once('booking-error', () => {
          deps.notifications.showBanner(
            `Booking error: ${match[0]}. Please try again.`,
            'error',
          );
          logFail(`Booking error detected: ${match[0]}`);
        });
        return true;
      }
    }

    return false;
  }

  // --- Login popup/modal detection ---
  function handleLoginPopup() {
    const loginFields = doc.querySelectorAll<HTMLInputElement>(
      'input[formcontrolname="userid"], input[name="userid"], #userId'
    );
    for (const field of Array.from(loginFields)) {
      if (field.dataset.irctcExtFilled) continue;
      field.dataset.irctcExtFilled = 'true';
      const username = profile.irctcUsername || settings.globalIrctcUsername;
      const password = profile.irctcPassword || settings.globalIrctcPassword;
      if (username) {
        log(`[Login] Detected login field. Auto-filling credentials.`);
        deps.autoFill.fillLoginUsername(username, password).then(() => {
          if (settings.autoClickLogin !== false) {
            // Wait at least 500ms for Angular to process the credential fields
            setTimeout(() => {
              // Find button by text — IRCTC uses "SIGN IN"
              const allBtns = doc.querySelectorAll<HTMLElement>('button, a.ui-button, input[type="submit"]');
              for (const b of Array.from(allBtns)) {
                const txt = (b.textContent ?? '').trim().toUpperCase();
                if (txt === 'SIGN IN' || txt === 'LOGIN' || txt === 'LOG IN' || txt.includes('SIGN IN')) {
                  b.click();
                  log(`[Login] Clicked "${(b.textContent ?? '').trim()}" button`);
                  return;
                }
              }
              log('[Login] Sign In button not found by text');
            }, Math.max(config.autoFillSettings.fieldDelayMax, 500));
          }
        });
      }
    }
  }

  // --- Yes/No confirmation dialogs ---
  function handleConfirmDialogs() {
    // Only handle dialogs that are in overlay/modal containers — not regular page buttons
    const dialogs = doc.querySelectorAll<HTMLElement>('.ui-dialog, .p-dialog, p-confirmdialog, p-dialog, .ui-confirmdialog, .cdk-overlay-container [class*="dialog"], [role="dialog"]');

    for (const dialog of Array.from(dialogs)) {
      if (dialog.getBoundingClientRect().height === 0) continue; // not visible

      const buttons = dialog.querySelectorAll<HTMLElement>('button, a.ui-button, span.ui-button-text');
      for (const btn of Array.from(buttons)) {
        if (btn.dataset.irctcExtClicked) continue;
        const text = (btn.textContent ?? '').trim();
        const textLower = text.toLowerCase();
        const label = (btn.getAttribute('label') ?? '').toLowerCase();

        const isConfirmBtn =
          textLower === 'yes' || label === 'yes' ||
          textLower === 'ok' || label === 'ok' ||
          btn.classList.contains('ui-confirmdialog-yes') ||
          btn.classList.contains('p-confirmdialog-yes');

        if (!isConfirmBtn) continue;

        btn.dataset.irctcExtClicked = 'true';
        log(`[Dialog] Found "${text}" button in dialog. Clicking...`);
        setTimeout(() => btn.click(), 150);
        return;
      }
    }
  }

  // --- Train list: Step 1 — click the class tab (e.g. "AC 3 Tier (3A)") on the preferred train ---
  function handleTrainList() {
    const url = window.location.href;
    if (!url.includes('train-list')) return;
    if (!profile.preferredTrains?.length) return;
    if (handled.has('train-class-clicked-done')) return;
    if (handled.has('train-class-clicking')) return; // prevent re-entry during retry

    const trainNum = profile.preferredTrains[0];
    const classCode = profile.journey.preferredClass;

    // Strategy: find all .pre-avl elements, match by class code text,
    // then verify the train number is in a shared ancestor.
    const allPreAvl = doc.querySelectorAll<HTMLElement>('.pre-avl');

    if (allPreAvl.length === 0) return; // train list not rendered yet

    log(`[TrainList] Found ${allPreAvl.length} .pre-avl elements. Looking for class "${classCode}" on train "${trainNum}"`);

    for (const preAvl of Array.from(allPreAvl)) {
      const text = (preAvl.textContent ?? '').trim();
      if (!text.includes(`(${classCode})`)) continue;

      // Walk up to find a common ancestor that also contains the train number
      let ancestor = preAvl.parentElement;
      for (let i = 0; i < 15 && ancestor; i++) {
        if ((ancestor.textContent ?? '').includes(trainNum)) {
          handled.add('train-class-clicking');
          log(`[TrainList] Clicking class tab for train ${trainNum}: "${text.substring(0, 30)}"`);
          clickClassTab(preAvl, trainNum);
          return;
        }
        ancestor = ancestor.parentElement;
      }
    }

    // Fallback: click any .pre-avl with the class code
    for (const preAvl of Array.from(allPreAvl)) {
      const text = (preAvl.textContent ?? '').trim();
      if (text.includes(`(${classCode})`)) {
        handled.add('train-class-clicking');
        log(`[TrainList] Fallback: clicking class tab "${text.substring(0, 30)}"`);
        clickClassTab(preAvl, trainNum);
        return;
      }
    }
  }

  /**
   * Click a class tab and wait for availability data to appear.
   * IRCTC renders availability (dates, WL/RAC/Available, Book Now) only after
   * Angular processes the click. We retry up to 3 times with different click strategies.
   */
  function clickClassTab(preAvl: HTMLElement, trainNum: string) {
    let attempt = 0;
    const maxAttempts = 3;

    function tryClick() {
      attempt++;
      log(`[TrainList] Class tab click attempt ${attempt}/${maxAttempts}`);

      if (attempt === 1) {
        // Attempt 1: direct .click() — simplest, works if Angular binds (click) on the element
        preAvl.click();
      } else if (attempt === 2) {
        // Attempt 2: full pointer+mouse event sequence with coordinates
        const rect = preAvl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const opts: MouseEventInit & { view: Window } = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: window };
        preAvl.dispatchEvent(new PointerEvent('pointerdown', opts));
        preAvl.dispatchEvent(new MouseEvent('mousedown', opts));
        preAvl.dispatchEvent(new PointerEvent('pointerup', opts));
        preAvl.dispatchEvent(new MouseEvent('mouseup', opts));
        preAvl.dispatchEvent(new MouseEvent('click', opts));
      } else {
        // Attempt 3: click the inner <strong> text element instead
        const strong = preAvl.querySelector('strong, span, div');
        if (strong) {
          (strong as HTMLElement).click();
          log(`[TrainList] Attempt 3: clicked inner <${strong.tagName}>`);
        } else {
          preAvl.click();
        }
      }

      // Wait and check if availability data appeared
      setTimeout(() => {
        // Look for availability indicators near this train:
        // - Date cells like "Fri, 10 Apr"
        // - Status like "WL41", "Available", "RAC", "REGRET"
        // - "Book Now" button
        // These appear in a sibling/child area after the class tabs
        let trainContainer = preAvl.parentElement;
        for (let i = 0; i < 10 && trainContainer; i++) {
          if ((trainContainer.textContent ?? '').includes(trainNum)) break;
          trainContainer = trainContainer.parentElement;
        }

        const containerText = (trainContainer?.textContent ?? '').toLowerCase();
        const hasAvailability =
          containerText.includes('book now') ||
          containerText.includes('available') ||
          /wl\s*\d+/i.test(containerText) ||
          /rac\s*\d*/i.test(containerText) ||
          containerText.includes('regret');

        if (hasAvailability) {
          handled.add('train-class-clicked-done');
          log(`[TrainList] ✓ Availability data detected after attempt ${attempt}. Now clicking date box...`);
          // After class tab is clicked, click the date availability box
          clickDateBox(trainNum);
        } else if (attempt < maxAttempts) {
          log(`[TrainList] No availability data yet after attempt ${attempt}. Retrying...`);
          handled.delete('train-class-clicking');
          setTimeout(tryClick, 800);
        } else {
          // Give up retrying but still mark as done so Book Now handler can try
          handled.add('train-class-clicked-done');
          log(`[TrainList] No availability after ${maxAttempts} attempts. Proceeding anyway.`);
        }
      }, 2000);
    }

    tryClick();
  }

  /**
   * After class tab is clicked and availability appears, click the date box
   * (e.g., "Fri, 10 Apr / WL41") to select it. IRCTC requires this before Book Now works.
   */
  function clickDateBox(trainNum: string) {
    // Find date availability boxes — they are <td class="link"> or <div class="pre-avl"> 
    // containing date + status (WL/Available/RAC/REGRET)
    const candidates = doc.querySelectorAll<HTMLElement>('td.link, td[class*="link"]');

    for (const el of Array.from(candidates)) {
      const text = (el.textContent ?? '').trim();
      // Must contain a status indicator
      if (!/wl|available|rac|regret/i.test(text)) continue;
      // Skip class tabs (they contain "Tier", "Sleeper", "Chair")
      if (/tier|sleeper|chair/i.test(text)) continue;

      // Verify it belongs to the right train
      let parent = el.parentElement;
      let isRightTrain = false;
      for (let i = 0; i < 15 && parent; i++) {
        if ((parent.textContent ?? '').includes(trainNum)) { isRightTrain = true; break; }
        parent = parent.parentElement;
      }
      if (!isRightTrain) continue;

      log(`[TrainList] Clicking date box: "${text.substring(0, 30)}" for train ${trainNum}`);
      el.click();

      // Wait then mark as ready for Book Now
      setTimeout(() => {
        handled.add('date-box-clicked');
        log(`[TrainList] Date box clicked. Ready for Book Now.`);
      }, 1500);
      return;
    }

    // Fallback: try div.pre-avl date boxes (not class tabs)
    const preAvls = doc.querySelectorAll<HTMLElement>('div.pre-avl');
    for (const el of Array.from(preAvls)) {
      const text = (el.textContent ?? '').trim();
      if (!/wl|available|rac/i.test(text)) continue;
      if (/tier|sleeper|chair/i.test(text)) continue;

      let parent = el.parentElement;
      for (let i = 0; i < 15 && parent; i++) {
        if ((parent.textContent ?? '').includes(trainNum)) {
          log(`[TrainList] Clicking date pre-avl: "${text.substring(0, 30)}"`);
          el.click();
          setTimeout(() => {
            handled.add('date-box-clicked');
            log(`[TrainList] Date pre-avl clicked. Ready for Book Now.`);
          }, 1500);
          return;
        }
        parent = parent.parentElement;
      }
    }

    // If no date box found, still allow Book Now to proceed
    log(`[TrainList] No date box found to click. Proceeding to Book Now anyway.`);
    handled.add('date-box-clicked');
  }

  // --- Train list: Step 2 — after date box is clicked, click "Book Now" button ---
  function handleAvailabilityBooking() {
    if (!handled.has('train-class-clicked-done')) return;
    if (!handled.has('date-box-clicked')) return;
    if (handled.has('book-now-clicked')) return;

    const trainNum = profile.preferredTrains?.[0];

    // Look for visible "Book Now" buttons
    const allBtns = doc.querySelectorAll<HTMLElement>('button, a, input[type="button"], input[type="submit"]');
    for (const btn of Array.from(allBtns)) {
      const text = (btn.textContent ?? '').trim().toLowerCase();
      const value = ((btn as HTMLInputElement).value ?? '').toLowerCase();
      if (text !== 'book now' && !value.includes('book now')) continue;

      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      // Skip if button has disable-book class (not logged in)
      if (btn.classList.contains('disable-book')) {
        log(`[BookNow] Book Now button has disable-book class — not logged in. Skipping.`);
        return; // don't mark as handled — will retry on next mutation
      }

      // Verify this Book Now is for the right train
      if (trainNum) {
        let ancestor = btn.parentElement;
        let foundTrain = false;
        for (let i = 0; i < 20 && ancestor; i++) {
          if ((ancestor.textContent ?? '').includes(trainNum)) {
            foundTrain = true;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        if (!foundTrain) continue;
      }

      handled.add('book-now-clicked');
      log(`[BookNow] Found enabled "Book Now" for train ${trainNum}. Clicking...`);

      // Delay then click — minimum 500ms for Angular to process date selection
      const delay = Math.max(config.autoFillSettings.fieldDelayMax, 500);
      setTimeout(() => {
        const r = btn.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const opts: MouseEventInit & { view: Window } = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: window };
        btn.dispatchEvent(new PointerEvent('pointerdown', opts));
        btn.dispatchEvent(new MouseEvent('mousedown', opts));
        btn.dispatchEvent(new PointerEvent('pointerup', opts));
        btn.dispatchEvent(new MouseEvent('mouseup', opts));
        btn.dispatchEvent(new MouseEvent('click', opts));
        btn.click();
        log(`[BookNow] Click dispatched.`);
      }, delay);
      return;
    }
  }

  // --- Search page: auto-fill search form + auto-click Search Trains button ---
  function handleSearchPage() {
    const url = window.location.href;
    if (!url.includes('train-search')) return;

    // Step 1: Fill the search form (once)
    once('search-fill', () => {
      if (!settings.autoFillSearch) return;
      log(`[Search] Detected search page. Auto-filling search form...`);
      deps.autoFill.fillSearchForm(profile, config.autoFillSettings).then(() => {
        log(`[Search] Search form fill completed.`);
        
        // Step 2: Click Search Trains button AFTER form fill completes
        if (settings.autoClickSearch === false) return;
        
        const delay = Math.max(config.autoFillSettings.fieldDelayMax * 2, 1500);
        setTimeout(() => {
          // Close any open overlays
          try {
            (doc.activeElement as HTMLElement)?.blur?.();
            doc.querySelectorAll('.ui-autocomplete-panel, .ui-dropdown-panel, .p-autocomplete-panel, .p-dropdown-panel').forEach((el) => {
              (el as HTMLElement).style.display = 'none';
            });
            doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          } catch {}

          // Find and click the search button by text
          setTimeout(() => {
            const allBtns = doc.querySelectorAll<HTMLElement>('button, a.ui-button, input[type="submit"]');
            for (const btn of Array.from(allBtns)) {
              const txt = (btn.textContent ?? '').trim();
              const txtLower = txt.toLowerCase();
              if (txtLower === 'search trains' || txtLower === 'search' || txtLower.includes('search train') || txtLower.includes('find train')) {
                log(`[Search] Clicking "${txt}" button`);
                btn.click();
                return;
              }
            }
            logFail('[Search] Search Trains button not found by text');
          }, 500);
        }, delay);
      }).catch((err) => {
        logFail(`[Search] Form fill error: ${err}`);
      });
    });
  }

  // --- Passenger page: auto-fill + payment mode + Tatkal ID proofs + Continue button ---
  function handlePassengerPage() {
    const url = window.location.href;
    if (!url.includes('psgninput') && !url.includes('passenger')) return;
    if (!settings.autoFillPassenger) return;

    once('passenger-fill', () => {
      // Minimum 1s delay to let the page fully render before filling
      const initialDelay = Math.max(config.autoFillSettings.fieldDelayMax * 3, 1000);
      setTimeout(() => {
        log(`[Passenger] Detected passenger page. Auto-filling after ${initialDelay}ms delay...`);
        deps.autoFill.fillPassengerForm(profile, config.autoFillSettings).then(() => {
          // Req 7.9: Tatkal mode auto-fills ID proof
          const isTatkal = profile.journey.preferredQuota === 'Tatkal' ||
            profile.journey.preferredQuota === 'Premium Tatkal' ||
            settings.tatkalMode?.enabled;
          if (isTatkal) {
            fillTatkalIDProofs();
          }

          // Select payment mode — minimum 500ms delay for Angular to process passenger fields
          const paymentDelay = Math.max(config.autoFillSettings.fieldDelayMax, 500);
          setTimeout(() => {
            selectPaymentMode();

            // Click "Continue" button — minimum 1s delay for Angular to process payment selection
            const continueDelay = Math.max(config.autoFillSettings.fieldDelayMax * 2, 1000);
            setTimeout(() => {
              clickContinueButton();
            }, continueDelay);
          }, paymentDelay);
        });
      }, initialDelay);
    });
  }

  // --- Select payment mode on passenger page ---
  // IRCTC payment radios: name="paymentType"
  //   value="3" = "Pay through Credit & Debit Cards / Net Banking / Wallets / EMI / UPI_CC / UPI_CL"
  //   value="2" = "Pay through BHIM/UPI"
  function selectPaymentMode() {
    const method = (profile.payment.method ?? settings.globalPaymentMethod ?? 'UPI').toLowerCase();
    log(`[Payment] Selecting payment mode: "${method}"`);

    // Strategy 1: Use name="paymentType" radios directly
    const paymentRadios = doc.querySelectorAll<HTMLInputElement>('input[type="radio"][name="paymentType"]');

    if (paymentRadios.length > 0) {
      for (const radio of Array.from(paymentRadios)) {
        // Walk up to find the label text for this radio
        let labelText = '';
        let parent = radio.parentElement;
        for (let i = 0; i < 6 && parent; i++) {
          const text = (parent.textContent ?? '').trim();
          if (text.length > 10 && text.length < 200) { labelText = text.toLowerCase(); break; }
          parent = parent.parentElement;
        }

        const isUPI = method === 'upi' || method === 'bhim/upi' || method === 'bhim upi';
        const isCard = method.includes('card') || method.includes('credit') || method.includes('debit') || method.includes('net banking') || method.includes('netbanking');

        // BHIM/UPI = value "2", label contains "bhim"
        if (isUPI && (radio.value === '2' || labelText.includes('bhim'))) {
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('change', { bubbles: true }));
          log(`[Payment] Selected BHIM/UPI (value=${radio.value})`);
          return;
        }

        // Card/NetBanking = value "3", label contains "credit" or "debit"
        if (isCard && (radio.value === '3' || labelText.includes('credit') || labelText.includes('debit'))) {
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('change', { bubbles: true }));
          log(`[Payment] Selected Card/NetBanking (value=${radio.value})`);
          return;
        }

        // Generic text match
        if (labelText.includes(method)) {
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('change', { bubbles: true }));
          log(`[Payment] Selected payment by text match (value=${radio.value})`);
          return;
        }
      }
    }

    // Strategy 2: Find any radio by walking all radios and matching label text
    const allRadios = doc.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    for (const radio of Array.from(allRadios)) {
      let labelText = '';
      let parent = radio.parentElement;
      for (let i = 0; i < 6 && parent; i++) {
        const text = (parent.textContent ?? '').trim().toLowerCase();
        if (text.length > 10 && text.length < 200) { labelText = text; break; }
        parent = parent.parentElement;
      }
      if (!labelText) continue;

      if (method === 'upi' || method === 'bhim/upi' || method === 'bhim upi') {
        if (labelText.includes('bhim') && !labelText.includes('credit')) {
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('change', { bubbles: true }));
          log(`[Payment] Fallback: selected BHIM/UPI radio`);
          return;
        }
      }

      if (labelText.includes(method)) {
        radio.checked = true;
        radio.click();
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        log(`[Payment] Fallback: selected radio by text "${labelText.substring(0, 40)}"`);
        return;
      }
    }

    log(`[Payment] Payment mode "${method}" not found. ${paymentRadios.length} paymentType radios, ${allRadios.length} total radios.`);
  }

  // --- Click Continue/Next button on passenger page ---
  function clickContinueButton() {
    const allBtns = doc.querySelectorAll<HTMLElement>('button, a, input[type="submit"], input[type="button"]');
    const continueTexts = ['continue', 'next', 'proceed', 'continue booking', 'submit'];

    for (const btn of Array.from(allBtns)) {
      const text = (btn.textContent ?? '').trim().toLowerCase();
      const value = ((btn as HTMLInputElement).value ?? '').toLowerCase();
      const label = (btn.getAttribute('label') ?? '').toLowerCase();

      const isMatch = continueTexts.some(t => text === t || value === t || label === t || text.includes(t));
      if (!isMatch) continue;

      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (text.includes('cancel') || text.includes('back')) continue;

      log(`[Passenger] Clicking "${(btn.textContent ?? '').trim()}" button`);
      btn.click();
      return;
    }

    log(`[Passenger] Continue/Next button not found`);
  }

  // --- Tatkal ID proof fill (Req 7.9, 7.10) ---
  function fillTatkalIDProofs() {
    const idTypeSelects = doc.querySelectorAll<HTMLSelectElement>(
      'select[id*="idCardType"], select[formcontrolname*="idCardType"]',
    );
    const idNumberInputs = doc.querySelectorAll<HTMLInputElement>(
      'input[id*="idCardNo"], input[formcontrolname*="idCardNo"]',
    );

    for (let i = 0; i < profile.passengers.length; i++) {
      const passenger = profile.passengers[i];

      if (!passenger.idProof) {
        // ID proof is optional — just log and skip
        log(`[Tatkal] Passenger "${passenger.name}" has no ID proof — skipping`);
        continue;
      }

      if (idTypeSelects[i]) {
        idTypeSelects[i].value = passenger.idProof.type;
        idTypeSelects[i].dispatchEvent(new Event('change', { bubbles: true }));
      }

      if (idNumberInputs[i]) {
        idNumberInputs[i].value = passenger.idProof.number;
        idNumberInputs[i].dispatchEvent(new Event('input', { bubbles: true }));
        idNumberInputs[i].dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  // --- Payment page: auto-select (for standalone payment pages) ---
  function handlePaymentPage() {
    const url = window.location.href;
    // Only handle standalone payment pages — passenger page payment is handled in handlePassengerPage
    if (!url.includes('payment')) return;
    if (url.includes('psgninput') || url.includes('passenger')) return;
    if (!settings.autoFillPayment) return;

    once('payment-select', () => {
      log(`[Payment] Detected standalone payment page. Selecting ${profile.payment.method}...`);
      selectPaymentMode(); // reuse the same function
    });
  }

  // --- Confirmation page: extract PNR + waitlist detection ---
  function handleConfirmationPage() {
    const url = window.location.href;
    if (!url.includes('confirm')) return;

    once('confirmation', () => {
      // Req 8.1: extract PNR
      const pnrEl = doc.querySelector('.pnr-num, [class*="pnr"], .booking-pnr');
      if (pnrEl) {
        const pnr = (pnrEl.textContent ?? '').trim();
        log(`[Confirmation] PNR: ${pnr}`);
        deps.notifications.showBanner(`Booking confirmed! PNR: ${pnr}`, 'success');
      }

      // Req 8.3: detect waitlist
      const bodyText = doc.body?.textContent ?? '';
      const waitlistMatch = bodyText.match(WAITLIST_PATTERN);
      if (waitlistMatch) {
        deps.notifications.showBanner(`Waitlist status: ${waitlistMatch[0]}`, 'warning');
      }
    });
  }

  // --- Main observer callback ---
  function onMutation() {
    try {
      // Check for errors first — if detected, skip page-specific handlers
      const hasError = handleErrorDetection();
      if (hasError || autofillPaused) return;

      handleLoginPopup();
      handleConfirmDialogs();
      handleSearchPage();
      handleTrainList();
      handleAvailabilityBooking();
      handlePassengerPage();
      handlePaymentPage();
      handleConfirmationPage();
    } catch (err) {
      logFail(`[SmartHandler] Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Run once immediately
  onMutation();

  // Watch for DOM changes
  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(onMutation, 100) as unknown as number;
  });
  let debounceTimer = 0;

  observer.observe(doc.body || doc.documentElement, {
    childList: true,
    subtree: true,
  });

  log('[SmartHandler] Started watching page');

  return {
    destroy() {
      observer.disconnect();
      log('[SmartHandler] Stopped');
    },
  };
}
