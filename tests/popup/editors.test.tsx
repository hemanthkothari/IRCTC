import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { App } from '../../src/popup/App';
import { installChrome, passenger, type FakeChrome } from './chrome-mock';
import { assertA11y } from './a11y';
import type { PopupToSW } from '../../src/types/messages';
import type { SavedPassenger } from '../../src/types/model';

let fake: FakeChrome;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const saved = (c: PopupToSW) =>
  (c as Extract<PopupToSW, { type: 'SAVE_PASSENGER' }>).passenger as SavedPassenger;

async function openTab(name: string) {
  fireEvent.click(await screen.findByRole('tab', { name }));
}

describe('Passenger editor', () => {
  beforeEach(() => {
    fake = installChrome();
  });

  it('debounces autosave: many quick edits → one SAVE_PASSENGER, and never saves invalid data', async () => {
    render(<App />);
    await openTab('Passengers');
    fireEvent.click(await screen.findByRole('button', { name: 'Add passenger' }));
    const name = await screen.findByLabelText('Full name');
    for (const v of ['R', 'Ra', 'Rav', 'Ravi', 'Ravi K']) fireEvent.input(name, { target: { value: v } });
    fireEvent.input(screen.getByLabelText('Age'), { target: { value: '40' } });
    await sleep(700);
    expect(fake.calls('SAVE_PASSENGER')).toHaveLength(0); // gender missing → invalid
    fireEvent.blur(name);
    fireEvent.change(screen.getByLabelText('Gender'), { target: { value: 'Male' } });
    await waitFor(() => expect(fake.calls('SAVE_PASSENGER')).toHaveLength(1), { timeout: 1500 });
    const first = saved(fake.calls('SAVE_PASSENGER')[0]);
    expect(first.name).toBe('Ravi K');
    // further edits update the same record (same id) — no duplicate create
    fireEvent.input(name, { target: { value: 'Ravi Kumar' } });
    await waitFor(() => expect(fake.calls('SAVE_PASSENGER')).toHaveLength(2), { timeout: 1500 });
    expect(saved(fake.calls('SAVE_PASSENGER')[1]).id).toBe(first.id);
    expect(Object.keys(fake.state.passengers)).toHaveLength(2);
  });

  it('shows inline validation for a too-short name after blur', async () => {
    render(<App />);
    await openTab('Passengers');
    fireEvent.click(await screen.findByRole('button', { name: 'Add passenger' }));
    const name = await screen.findByLabelText('Full name');
    fireEvent.input(name, { target: { value: 'Al' } });
    fireEvent.blur(name);
    expect(await screen.findByText(/3–16 characters \(IRCTC limit\)/)).toBeTruthy();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(name.getAttribute('aria-describedby')).toMatch(/err/);
  });

  it('forces "No Berth Required" for age < 5 and restores the previous berth when age is corrected', async () => {
    render(<App />);
    await openTab('Passengers');
    fireEvent.click(await screen.findByRole('button', { name: /^Edit\s+Asha Rao/ }));
    const age = await screen.findByLabelText('Age');
    const berth = screen.getByLabelText('Berth preference') as HTMLSelectElement;
    expect(berth.value).toBe('Lower');
    fireEvent.input(age, { target: { value: '3' } });
    await waitFor(() => expect(berth.value).toBe('No Berth Required'));
    expect(berth.disabled).toBe(true);
    expect(screen.getByText(/Children under 5 are added as infants/)).toBeTruthy();
    fireEvent.input(age, { target: { value: '30' } });
    await waitFor(() => expect(berth.value).toBe('Lower'));
    expect(berth.disabled).toBe(false);
  });

  it('validates ID formats per type, masks the number with a reveal toggle, and can clear the ID', async () => {
    fake.state.passengers.p1 = passenger({ idProof: { type: 'Aadhaar', number: '123412341234' } });
    render(<App />);
    await openTab('Passengers');
    fireEvent.click(await screen.findByRole('button', { name: /^Edit\s+Asha Rao/ }));
    const num = await screen.findByLabelText('ID number');
    expect(num.className).toContain('input--masked');
    const reveal = screen.getByRole('button', { name: 'Show ID number' });
    fireEvent.click(reveal);
    expect(reveal.getAttribute('aria-pressed')).toBe('true');
    expect(num.className).not.toContain('input--masked');

    fireEvent.input(num, { target: { value: '1234' } });
    fireEvent.blur(num);
    expect(await screen.findByText('Aadhaar should be 12 digits.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('ID type'), { target: { value: 'PAN Card' } });
    fireEvent.input(screen.getByLabelText('ID number'), { target: { value: 'abcde1234f' } });
    await waitFor(() => expect(fake.calls('SAVE_PASSENGER').length).toBeGreaterThan(0), { timeout: 1500 });
    expect(saved(fake.calls('SAVE_PASSENGER').at(-1)!).idProof).toEqual({
      type: 'PAN Card',
      number: 'ABCDE1234F',
    });

    fireEvent.change(screen.getByLabelText('ID type'), { target: { value: '' } });
    expect(screen.queryByLabelText('ID number')).toBeNull();
    await waitFor(() => expect(saved(fake.calls('SAVE_PASSENGER').at(-1)!).idProof).toBeUndefined(), {
      timeout: 1500,
    });
  });

  it('IN_USE delete error names the profiles', async () => {
    fake.onSW((m) =>
      m.type === 'DELETE_PASSENGER'
        ? { ok: false, error: 'IN_USE', details: { profiles: ['Home trip'] } }
        : undefined,
    );
    render(<App />);
    await openTab('Passengers');
    fireEvent.click(await screen.findByRole('button', { name: /^Delete\s+Asha Rao/ }));
    expect(await screen.findByText(/used by "Home trip"/)).toBeTruthy();
  });
});

describe('Profile editor', () => {
  beforeEach(() => {
    fake = installChrome();
  });

  it('new profile: no save until valid, then exactly one create; later edits reuse the id', async () => {
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'New profile' }));
    const name = await screen.findByLabelText('Profile name');
    fireEvent.input(name, { target: { value: 'Weekend' } });
    await sleep(700);
    expect(fake.calls('SAVE_PROFILE')).toHaveLength(0);

    const from = screen.getByRole('combobox', { name: 'From' });
    fireEvent.input(from, { target: { value: 'ndls' } });
    fireEvent.keyDown(from, { key: 'ArrowDown' });
    expect(from.getAttribute('aria-expanded')).toBe('true');
    expect(from.getAttribute('aria-activedescendant')).toBeTruthy();
    fireEvent.keyDown(from, { key: 'Enter' });
    const to = screen.getByRole('combobox', { name: 'To' });
    fireEvent.input(to, { target: { value: 'XYZ - Some Halt' } });
    fireEvent.click(await screen.findByRole('option', { name: /Use code XYZ/ }));
    fireEvent.change(screen.getByLabelText('Add a saved passenger'), { target: { value: 'p1' } });

    await waitFor(() => expect(fake.calls('SAVE_PROFILE')).toHaveLength(1), { timeout: 1500 });
    const created = (fake.calls('SAVE_PROFILE')[0] as Extract<PopupToSW, { type: 'SAVE_PROFILE' }>).profile;
    expect(created.journey.sourceStation).toEqual({ code: 'NDLS', name: 'New Delhi' });
    expect(created.journey.destinationStation).toEqual({ code: 'XYZ', name: 'SOME HALT' });
    expect(created.passengerIds).toEqual(['p1']);

    fireEvent.input(name, { target: { value: 'Weekend trip' } });
    fireEvent.input(name, { target: { value: 'Weekend trip 2' } });
    await waitFor(() => expect(fake.calls('SAVE_PROFILE')).toHaveLength(2), { timeout: 1500 });
    const second = (fake.calls('SAVE_PROFILE')[1] as Extract<PopupToSW, { type: 'SAVE_PROFILE' }>).profile;
    expect(second.id).toBe(created.id);
    expect(second.name).toBe('Weekend trip 2');
  });

  it('validates 5-digit preferred trains', async () => {
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'Home trip' }));
    const input = await screen.findByLabelText('Preferred trains');
    fireEvent.input(input, { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Train numbers have exactly 5 digits.')).toBeTruthy();
    fireEvent.input(input, { target: { value: '12302' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('button', { name: 'Remove train 12302' })).toBeTruthy();
    await waitFor(() => expect(fake.calls('SAVE_PROFILE')).toHaveLength(1), { timeout: 1500 });
  });

  it('limits Tatkal profiles to 4 passengers', async () => {
    for (let i = 2; i <= 5; i++)
      fake.state.passengers[`p${i}`] = passenger({ id: `p${i}`, name: `Person ${i}` });
    fake.state.profiles.pr1.passengerIds = ['p1', 'p2', 'p3', 'p4'];
    fake.state.profiles.pr1.journey.preferredQuota = 'Tatkal';
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'Home trip' }));
    expect(await screen.findByText(/Tatkal allows up to 4 passengers/)).toBeTruthy();
    expect(screen.queryByLabelText('Add a saved passenger')).toBeNull();
  });

  it('delete shows an Undo toast that restores the profile', async () => {
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Home trip' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(fake.state.profiles.pr1).toBeUndefined());
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(fake.state.profiles.pr1).toBeDefined());
  });

  it('optional per-profile IRCTC password (blank ⇒ default) saves with the profile', async () => {
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'Home trip' }));
    const pw = (await screen.findByLabelText('IRCTC password (optional)')) as HTMLInputElement;
    expect(pw.type).toBe('password');
    expect(pw.getAttribute('autocomplete')).toBe('new-password');
    expect(
      screen.getByText(/Leave blank to use your default. Saved on this device in Chrome's extension storage/),
    ).toBeTruthy();
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(1);
    fireEvent.input(pw, { target: { value: 'pr0file pw' } });
    await waitFor(() => expect(fake.calls('SAVE_PROFILE')).toHaveLength(1), { timeout: 1500 });
    const p = (fake.calls('SAVE_PROFILE')[0] as Extract<PopupToSW, { type: 'SAVE_PROFILE' }>).profile;
    expect(p.irctcPassword).toBe('pr0file pw');
    expect(assertA11y()).toEqual([]);
  });

  it('"Payment option" (free text) appears once a payment method is chosen and saves with the profile', async () => {
    render(<App />);
    await openTab('Profiles');
    fireEvent.click(await screen.findByRole('button', { name: 'Home trip' }));
    const method = (await screen.findByLabelText('Payment method')) as HTMLSelectElement;
    if (!method.value) fireEvent.change(method, { target: { value: 'UPI' } });
    const input = (await screen.findByLabelText('Payment option')) as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('combobox');
    fireEvent.input(input, { target: { value: 'My Bank UPI' } });
    await waitFor(
      () => {
        const saves = fake.calls('SAVE_PROFILE') as Array<Extract<PopupToSW, { type: 'SAVE_PROFILE' }>>;
        expect(saves.at(-1)?.profile.payment.gateway).toBe('My Bank UPI');
      },
      { timeout: 1500 },
    );
    expect(assertA11y()).toEqual([]);
  });
});
