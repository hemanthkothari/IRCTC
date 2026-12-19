// ============================================================
// Train Selection Highlighting
// Scans train list rows, highlights preferred trains, adds badges,
// and auto-selects preferred class on availability click.
// ============================================================

export const HIGHLIGHT_BG_COLOR = '#e8f5e9';
export const BADGE_CLASS = 'irctc-ext-preferred-badge';
export const HIGHLIGHT_CLASS = 'irctc-ext-preferred-train';

export interface NotificationDeps {
  showBanner(message: string, type: 'info' | 'warning' | 'error' | 'success'): void;
}

export interface TrainHighlightSettings {
  trainHighlighting: boolean;
}

/**
 * Scans the Train_List page for train rows, highlights rows matching
 * preferredTrains, adds a "Preferred" badge, and wires up auto-class
 * selection on availability link clicks.
 *
 * @param preferredTrains - Array of train numbers from the active profile
 * @param settings - Extension settings (must include trainHighlighting toggle)
 * @param notifications - Notification dependency for showing banners
 * @param preferredClass - The preferred class code (e.g. '3A') for auto-selection
 * @param doc - Document reference (defaults to global document)
 */
export function highlightPreferredTrains(
  preferredTrains: string[],
  settings: TrainHighlightSettings,
  notifications: NotificationDeps,
  preferredClass?: string,
  doc: Document = document,
): void {
  // Respect the highlighting toggle
  if (!settings.trainHighlighting) {
    return;
  }

  // Gather all train rows from the DOM
  const trainRows = getTrainRows(doc);

  if (trainRows.length === 0) {
    return;
  }

  let matchCount = 0;

  for (const row of trainRows) {
    const trainNumber = extractTrainNumber(row);
    if (!trainNumber) continue;

    const isPreferred = preferredTrains.some(
      (pref) => pref.trim() === trainNumber.trim(),
    );

    if (isPreferred) {
      matchCount++;
      applyHighlight(row, doc);
      addPreferredBadge(row, doc);

      if (preferredClass) {
        wireAutoClassSelection(row, preferredClass);
      }
    }
  }

  if (matchCount === 0 && preferredTrains.length > 0) {
    notifications.showBanner(
      'No preferred trains found in the current search results.',
      'info',
    );
  }
}


/**
 * Finds all train row elements in the DOM.
 * IRCTC NGET uses table rows or div-based rows for the train list.
 */
export function getTrainRows(doc: Document): HTMLElement[] {
  // IRCTC NGET uses app-train-avl-enq with .train-list or table rows
  const rows = doc.querySelectorAll<HTMLElement>(
    '.train-list .table tbody tr, .bull-back, [class*="train-row"], table.table tbody tr',
  );
  return Array.from(rows);
}

/**
 * Extracts the train number text from a train row element.
 * Looks for common IRCTC DOM patterns for train number display.
 */
export function extractTrainNumber(row: HTMLElement): string | null {
  // Try known selectors for train number cells
  const trainNumEl =
    row.querySelector<HTMLElement>('.train-number') ??
    row.querySelector<HTMLElement>('[class*="train-no"]') ??
    row.querySelector<HTMLElement>('td:first-child');

  if (!trainNumEl) return null;

  const text = trainNumEl.textContent?.trim() ?? '';
  // Extract numeric train number (typically 5 digits)
  const match = text.match(/\b(\d{4,5})\b/);
  return match ? match[1] : text || null;
}

/**
 * Applies the highlight background color to a train row.
 */
export function applyHighlight(row: HTMLElement, doc: Document): void {
  row.classList.add(HIGHLIGHT_CLASS);
  row.style.backgroundColor = HIGHLIGHT_BG_COLOR;

  // Inject style tag for the class if not already present
  if (!doc.getElementById('irctc-ext-train-highlight-styles')) {
    const style = doc.createElement('style');
    style.id = 'irctc-ext-train-highlight-styles';
    style.textContent = `
      .${HIGHLIGHT_CLASS} {
        background-color: ${HIGHLIGHT_BG_COLOR} !important;
      }
      .${BADGE_CLASS} {
        display: inline-block;
        background: #388e3c;
        color: #fff;
        font-size: 11px;
        font-weight: bold;
        padding: 2px 8px;
        border-radius: 10px;
        margin-left: 6px;
        vertical-align: middle;
      }
    `;
    doc.head.appendChild(style);
  }
}

/**
 * Adds a "Preferred" badge element next to the train number in the row.
 */
export function addPreferredBadge(row: HTMLElement, doc: Document): void {
  // Don't add duplicate badges
  if (row.querySelector(`.${BADGE_CLASS}`)) return;

  const badge = doc.createElement('span');
  badge.className = BADGE_CLASS;
  badge.textContent = 'Preferred';
  badge.setAttribute('aria-label', 'Preferred train');

  // Insert badge near the train number element
  const trainNumEl =
    row.querySelector<HTMLElement>('.train-number') ??
    row.querySelector<HTMLElement>('[class*="train-no"]') ??
    row.querySelector<HTMLElement>('td:first-child');

  if (trainNumEl) {
    trainNumEl.appendChild(badge);
  } else {
    // Fallback: prepend to the row
    row.insertBefore(badge, row.firstChild);
  }
}

/**
 * Wires click handlers on availability links within a preferred train row
 * to auto-select the preferred class.
 */
export function wireAutoClassSelection(
  row: HTMLElement,
  preferredClass: string,
): void {
  const availLinks = row.querySelectorAll<HTMLElement>(
    'a[class*="avl"], .availability-link, td a',
  );

  for (const link of Array.from(availLinks)) {
    link.addEventListener('click', () => {
      // After a short delay to let the page update, try to select the class
      setTimeout(() => {
        const classDropdown = document.querySelector<HTMLSelectElement>(
          'select[formcontrolname="journeyClass"], select.class-dropdown, #journeyClass',
        );
        if (classDropdown) {
          classDropdown.value = preferredClass;
          classDropdown.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }, 100);
    });
  }
}
