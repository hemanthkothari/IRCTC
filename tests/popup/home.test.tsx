import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, profile, type FakeChrome } from './chrome-mock';
import type { FillPageType } from '../../src/types/model';

let fake: FakeChrome;
const pageStatus = (page: FillPageType, extra = {}) => ({
  page,
  url: 'https://www.irctc.co.in/nget/x',
  fillable: true,
  captchaVisible: false,
  loggedIn: true,
  ...extra,
});

describe('Home', () => {
  beforeEach(() => {
    fake = installChrome();
    fake.state.settings = { ...fake.state.settings, showFillPreview: false };
  });

  it('passenger page: Fill passengers sends APPLY_FILL to the active tab, shows result and Undo', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: "You're on Passenger details" })).toBeTruthy();
    const fill = await screen.findByRole('button', { name: 'Fill passengers' });
    expect(screen.getByText('Alt+Shift+F')).toBeTruthy();
    fireEvent.click(fill);
    await waitFor(() =>
      expect(fake.contentCalls.find((c) => c.type === 'APPLY_FILL')).toEqual({
        type: 'APPLY_FILL',
        profileId: 'pr1',
        only: undefined,
      }),
    );
    expect(
      await screen.findByText(
        'Filled 9 of 10 · 1 skipped (you edited it). Review, then click Continue on IRCTC.',
      ),
    ).toBeTruthy();
    // announced through the shared live region
    await waitFor(() =>
      expect(document.querySelector('[aria-live]')?.textContent).toContain('Filled 9 of 10'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(fake.contentCalls.some((c) => c.type === 'UNDO_FILL')).toBe(true));
  });

  it('Preview lists items, lets the user uncheck, then applies only checked keys', async () => {
    fake.state.preview = [
      { key: 'passenger[0].name', label: 'Name', display: 'Asha Rao', action: 'fill' },
      { key: 'passenger[0].idNumber', label: 'ID number', display: '••••••••1234', action: 'fill' },
      { key: 'passenger[0].age', label: 'Age', display: '34', action: 'skip', skipReason: 'userEdited' },
    ];
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    await waitFor(() => expect(fake.contentCalls.some((c) => c.type === 'PREVIEW_FILL')).toBe(true));
    expect(await screen.findByText('Skipped: you edited it')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /ID number/ }));
    fireEvent.click(screen.getByRole('button', { name: /Apply 1 field/ }));
    await waitFor(() =>
      expect(fake.contentCalls.find((c) => c.type === 'APPLY_FILL')).toEqual({
        type: 'APPLY_FILL',
        profileId: 'pr1',
        only: ['passenger[0].name'],
      }),
    );
  });

  it('with showFillPreview on, the Fill button previews first', async () => {
    fake.state.settings = { ...fake.state.settings, showFillPreview: true };
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fill passengers' }));
    await waitFor(() => expect(fake.contentCalls.some((c) => c.type === 'PREVIEW_FILL')).toBe(true));
    expect(fake.contentCalls.some((c) => c.type === 'APPLY_FILL')).toBe(false);
  });

  it('login page offers Fill sign-in details and a note that the user types the captcha', async () => {
    fake.state.page = pageStatus('login');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Fill sign-in details' })).toBeTruthy();
    expect(
      screen.getByText(/We fill your username and password. You type the captcha yourself/),
    ).toBeTruthy();
  });

  it('search page offers Fill journey', async () => {
    fake.state.page = pageStatus('search');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Fill journey' })).toBeTruthy();
  });

  it('train list page offers Jump to preferred train', async () => {
    fake.state.page = pageStatus('trainList');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Jump to preferred train' }));
    await waitFor(() =>
      expect(fake.contentCalls.some((c) => c.type === 'JUMP_TO_PREFERRED_TRAIN')).toBe(true),
    );
    expect(screen.queryByRole('button', { name: /^Fill/ })).toBeNull();
  });

  it('review page has nothing to fill and tells the user to click Continue', async () => {
    fake.state.page = pageStatus('review');
    render(<App />);
    expect(await screen.findByText(/then click Continue on IRCTC/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Fill/ })).toBeNull();
  });

  it('not on IRCTC: never messages the tab and offers Open IRCTC', async () => {
    fake.state.tabUrl = 'https://example.com/';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open IRCTC' }));
    expect(fake.tabsCreate).toHaveBeenCalledWith({ url: 'https://www.irctc.co.in/nget/train-search' });
    expect(fake.contentCalls).toHaveLength(0);
    expect(screen.getByText(/press Alt\+Shift\+F/)).toBeTruthy();
  });

  it('profile switcher sends SET_ACTIVE_PROFILE and updates the header', async () => {
    fake.state.profiles.pr2 = profile({ id: 'pr2', name: 'Office run' });
    render(<App />);
    const sel = (await screen.findByLabelText('Active profile')) as HTMLSelectElement;
    await waitFor(() => expect(sel.value).toBe('pr1'));
    fireEvent.change(sel, { target: { value: 'pr2' } });
    await waitFor(() =>
      expect(fake.calls('SET_ACTIVE_PROFILE')).toEqual([{ type: 'SET_ACTIVE_PROFILE', id: 'pr2' }]),
    );
    await waitFor(() =>
      expect(document.querySelector('.app-header__profile')?.textContent).toContain('Office run'),
    );
  });

  it('shows a Tatkal strip for Tatkal profiles using "Premium Tatkal" naming', async () => {
    fake.state.profiles.pr1 = profile({
      journey: { ...profile().journey, preferredQuota: 'Premium Tatkal', preferredClass: 'SL' },
    });
    render(<App />);
    expect(await screen.findByText(/Non-AC Premium Tatkal opens in/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/PremiumTatkal/);
  });
});
