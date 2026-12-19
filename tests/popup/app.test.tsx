import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, type FakeChrome } from './chrome-mock';
import { assertA11y } from './a11y';

let fake: FakeChrome;

describe('App routing', () => {
  beforeEach(() => {
    fake = installChrome();
  });

  it('shows Setup when the vault is not set up (setUp=false)', async () => {
    fake.state.vault = {
      setUp: false,
      protected: false,
      unlocked: false,
      autoLockAt: null,
      pendingNotices: ['PASSWORDS_PURGED'],
    };
    render(<App />);
    expect(await screen.findByRole('heading', { name: /welcome/i })).toBeTruthy();
    expect(screen.getByText(/You click IRCTC's buttons; we fill the forms./)).toBeTruthy();
    expect(
      screen.getByText(
        "Your data is stored on this device in Chrome's extension storage. It is not encrypted; anyone using this Chrome profile can open the extension and see saved details.",
      ),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/encrypted on this|encrypted vault/i);
    expect(screen.getByText('Step 1 of 2: Welcome')).toBeTruthy();
    expect(screen.getByText(/removed IRCTC passwords saved by an older version/)).toBeTruthy();
    expect(assertA11y()).toEqual([]);
  });

  it('shows Setup when VAULT_STATUS answers NOT_SET_UP', async () => {
    fake.onSW((m) => (m.type === 'VAULT_STATUS' ? { ok: false, error: 'NOT_SET_UP' } : undefined));
    render(<App />);
    expect(await screen.findByRole('heading', { name: /welcome/i })).toBeTruthy();
  });

  it('shows the ENCRYPTED_DATA_RESET notice on Setup (older protected data was removed)', async () => {
    fake.state.vault = {
      setUp: false,
      protected: false,
      unlocked: false,
      autoLockAt: null,
      pendingNotices: ['ENCRYPTED_DATA_RESET'],
    };
    render(<App />);
    expect(
      await screen.findByText(
        'Data saved by an older protected version was removed. Please set up your profiles again.',
      ),
    ).toBeTruthy();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('setup has 2 steps and no passphrase: Get started sends VAULT_SETUP, then first trip', async () => {
    fake.state.vault = {
      setUp: false,
      protected: false,
      unlocked: false,
      autoLockAt: null,
      pendingNotices: [],
    };
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Get started' }));
    await waitFor(() => expect(fake.calls('VAULT_SETUP')).toEqual([{ type: 'VAULT_SETUP' }]));
    expect(await screen.findByRole('heading', { name: /first passenger/i })).toBeTruthy();
    expect(screen.getByText('Step 2 of 2: First trip')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/passphrase/i);
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(assertA11y()).toEqual([]);
    // Skipping the first trip lands on Home, unlocked and unprotected.
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('tab', { name: 'Home', selected: true })).toBeTruthy();
    expect(fake.state.vault).toMatchObject({ setUp: true, protected: false, unlocked: true });
  });

  it('setup shows the error and stays on Welcome if VAULT_SETUP fails', async () => {
    fake.state.vault = {
      setUp: false,
      protected: false,
      unlocked: false,
      autoLockAt: null,
      pendingNotices: [],
    };
    fake.onSW((m) => (m.type === 'VAULT_SETUP' ? { ok: false, error: 'INTERNAL' } : undefined));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Get started' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /welcome/i })).toBeTruthy();
  });

  it('has no role=application, no aria-live on main, and named controls on main screens', async () => {
    render(<App />);
    await screen.findByRole('tab', { name: 'Home' });
    expect(document.querySelector('main')?.hasAttribute('aria-live')).toBe(false);
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
    for (const tab of ['Home', 'Profiles', 'Passengers', 'Tatkal']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      await waitFor(() => expect(screen.getByRole('tab', { name: tab, selected: true })).toBeTruthy());
      await new Promise((r) => setTimeout(r, 20));
      expect(assertA11y()).toEqual([]);
    }
  });

  it('tabs support arrow-key roving focus', async () => {
    render(<App />);
    const home = await screen.findByRole('tab', { name: 'Home' });
    expect(home.getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('tab', { name: 'Profiles' }).getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(home, { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Profiles', selected: true })).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Profiles' }));
  });

  it('no Lock control, no Unlock screen and no passphrase UI anywhere', async () => {
    render(<App />);
    await screen.findByRole('tab', { name: 'Home', selected: true });
    expect(screen.queryByRole('button', { name: /lock/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: /unlock/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/passphrase/i);
  });
});
