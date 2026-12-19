import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  highlightPreferredTrains,
  HIGHLIGHT_BG_COLOR,
  BADGE_CLASS,
  HIGHLIGHT_CLASS,
  type NotificationDeps,
  type TrainHighlightSettings,
} from '../../src/content/train-highlighter';

function createTrainRow(doc: Document, trainNumber: string): HTMLElement {
  const tr = doc.createElement('tr');
  const td = doc.createElement('td');
  td.classList.add('train-number');
  td.textContent = trainNumber;
  tr.appendChild(td);

  // Add an availability link cell
  const tdAvl = doc.createElement('td');
  const link = doc.createElement('a');
  link.classList.add('avl-link');
  link.textContent = 'Check Availability';
  tdAvl.appendChild(link);
  tr.appendChild(tdAvl);

  return tr;
}

function buildTrainListDOM(doc: Document, trainNumbers: string[]): void {
  const container = doc.createElement('div');
  container.classList.add('train-list');
  const table = doc.createElement('table');
  table.classList.add('table');
  const tbody = doc.createElement('tbody');

  for (const num of trainNumbers) {
    tbody.appendChild(createTrainRow(doc, num));
  }

  table.appendChild(tbody);
  container.appendChild(table);
  doc.body.appendChild(container);
}

describe('Train Highlighter', () => {
  let notifications: NotificationDeps;
  let settings: TrainHighlightSettings;

  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';

    notifications = {
      showBanner: vi.fn(),
    };

    settings = { trainHighlighting: true };
  });

  describe('highlighting preferred trains', () => {
    it('highlights preferred train rows with the correct background color', () => {
      buildTrainListDOM(document, ['12301', '12952', '12345']);

      highlightPreferredTrains(
        ['12301', '12952'],
        settings,
        notifications,
        undefined,
        document,
      );

      const rows = document.querySelectorAll<HTMLElement>('.train-list .table tbody tr');
      // First two rows should be highlighted
      expect(rows[0].classList.contains(HIGHLIGHT_CLASS)).toBe(true);
      expect(rows[0].style.backgroundColor).toBeTruthy();

      expect(rows[1].classList.contains(HIGHLIGHT_CLASS)).toBe(true);
      expect(rows[1].style.backgroundColor).toBeTruthy();

      // Third row should NOT be highlighted
      expect(rows[2].classList.contains(HIGHLIGHT_CLASS)).toBe(false);
    });

    it('does not highlight any rows when preferredTrains is empty', () => {
      buildTrainListDOM(document, ['12301', '12952']);

      highlightPreferredTrains([], settings, notifications, undefined, document);

      const rows = document.querySelectorAll<HTMLElement>('.train-list .table tbody tr');
      for (const row of Array.from(rows)) {
        expect(row.classList.contains(HIGHLIGHT_CLASS)).toBe(false);
      }
    });
  });

  describe('"Preferred" badge', () => {
    it('adds a "Preferred" badge to matching train rows', () => {
      buildTrainListDOM(document, ['12301', '12345']);

      highlightPreferredTrains(
        ['12301'],
        settings,
        notifications,
        undefined,
        document,
      );

      const rows = document.querySelectorAll<HTMLElement>('.train-list .table tbody tr');

      // First row should have the badge
      const badge = rows[0].querySelector(`.${BADGE_CLASS}`);
      expect(badge).not.toBeNull();
      expect(badge!.textContent).toBe('Preferred');
      expect(badge!.getAttribute('aria-label')).toBe('Preferred train');

      // Second row should NOT have the badge
      expect(rows[1].querySelector(`.${BADGE_CLASS}`)).toBeNull();
    });

    it('does not add duplicate badges on repeated calls', () => {
      buildTrainListDOM(document, ['12301']);

      highlightPreferredTrains(['12301'], settings, notifications, undefined, document);
      highlightPreferredTrains(['12301'], settings, notifications, undefined, document);

      const badges = document.querySelectorAll(`.${BADGE_CLASS}`);
      expect(badges.length).toBe(1);
    });
  });

  describe('no-match notification', () => {
    it('shows notification when no preferred trains are found in results', () => {
      buildTrainListDOM(document, ['12345', '67890']);

      highlightPreferredTrains(
        ['12301', '12952'],
        settings,
        notifications,
        undefined,
        document,
      );

      expect(notifications.showBanner).toHaveBeenCalledWith(
        'No preferred trains found in the current search results.',
        'info',
      );
    });

    it('does not show notification when preferred trains are found', () => {
      buildTrainListDOM(document, ['12301', '67890']);

      highlightPreferredTrains(
        ['12301'],
        settings,
        notifications,
        undefined,
        document,
      );

      expect(notifications.showBanner).not.toHaveBeenCalled();
    });

    it('does not show notification when preferredTrains list is empty', () => {
      buildTrainListDOM(document, ['12301']);

      highlightPreferredTrains([], settings, notifications, undefined, document);

      expect(notifications.showBanner).not.toHaveBeenCalled();
    });
  });

  describe('train highlighting toggle', () => {
    it('does nothing when trainHighlighting is disabled', () => {
      buildTrainListDOM(document, ['12301', '12952']);

      highlightPreferredTrains(
        ['12301', '12952'],
        { trainHighlighting: false },
        notifications,
        undefined,
        document,
      );

      const rows = document.querySelectorAll<HTMLElement>('.train-list .table tbody tr');
      for (const row of Array.from(rows)) {
        expect(row.classList.contains(HIGHLIGHT_CLASS)).toBe(false);
      }
      expect(notifications.showBanner).not.toHaveBeenCalled();
    });

    it('highlights trains when trainHighlighting is enabled', () => {
      buildTrainListDOM(document, ['12301']);

      highlightPreferredTrains(
        ['12301'],
        { trainHighlighting: true },
        notifications,
        undefined,
        document,
      );

      const row = document.querySelector<HTMLElement>('.train-list .table tbody tr');
      expect(row!.classList.contains(HIGHLIGHT_CLASS)).toBe(true);
    });
  });

  describe('style injection', () => {
    it('injects highlight styles into the document head', () => {
      buildTrainListDOM(document, ['12301']);

      highlightPreferredTrains(['12301'], settings, notifications, undefined, document);

      const styleEl = document.getElementById('irctc-ext-train-highlight-styles');
      expect(styleEl).not.toBeNull();
      expect(styleEl!.textContent).toContain(HIGHLIGHT_CLASS);
      expect(styleEl!.textContent).toContain(BADGE_CLASS);
    });

    it('does not inject duplicate style tags on repeated calls', () => {
      buildTrainListDOM(document, ['12301']);

      highlightPreferredTrains(['12301'], settings, notifications, undefined, document);
      highlightPreferredTrains(['12301'], settings, notifications, undefined, document);

      const styleTags = document.querySelectorAll('#irctc-ext-train-highlight-styles');
      expect(styleTags.length).toBe(1);
    });
  });
});
