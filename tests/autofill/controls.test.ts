import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { adapterFor } from '../../src/autofill/dom/controls';
import { pickOwnPanel, snapshotPanels } from '../../src/autofill/dom/controls/autocomplete';
import { resolveField } from '../../src/autofill/selectors/registry';
import { canSafeClick } from '../../src/autofill/safe-click';
import { findPassengerRows } from '../../src/autofill/selectors/passenger-rows';
import { matchOption, pickStation } from '../../src/autofill/dom/normalize';
import { installFakePrimeng, type Shim } from '../fixtures/fake-primeng';
import {
  mount,
  passengerPage,
  searchPage,
  paymentPage,
  ORIGIN_STATIONS,
  IRCTC_ORIGIN_STATIONS,
  IRCTC_DEST_STATIONS,
} from '../fixtures/nget/pages';

let shim: Shim;
beforeEach(() => {
  shim = installFakePrimeng(document);
});
afterEach(() => {
  shim.dispose();
  document.body.innerHTML = '';
});

function events(el: Element) {
  const seen: string[] = [];
  for (const t of ['input', 'change', 'blur', 'keydown', 'keypress', 'keyup'])
    el.addEventListener(t, () => seen.push(t));
  return seen;
}

describe('matching helpers', () => {
  it('matchOption: exact before normalised before (CODE); never partial', () => {
    const o = ['AC 3 Economy (3E)', 'AC 3 Tier (3A)', 'Sleeper (SL)'].map((l) => ({ label: l, value: '' }));
    expect(matchOption(o, ['3A'], '3A')).toBe(1);
    expect(matchOption(o, ['sleeper'])).toBe(-1); // "sleeper" ≠ "Sleeper (SL)" — no partials
    expect(matchOption([{ label: 'Non Veg', value: 'N' }], ['Non-Veg'])).toBe(0);
  });
  it('pickStation: exact code wins over an earlier partial name match', () => {
    expect(pickStation(ORIGIN_STATIONS, 'NDLS', 'NEW DELHI')).toBe(3);
    expect(pickStation(ORIGIN_STATIONS, '', 'DELHI')).toBe(0);
    expect(pickStation(ORIGIN_STATIONS, 'XXXX', 'NOWHERE')).toBe(-1);
  });
});

describe('text adapter', () => {
  it('uses native setter + input/change/blur, no key events; verify; restore', async () => {
    mount(passengerPage());
    const f = resolveField('passenger.age', findPassengerRows(document)[0])!;
    const a = adapterFor(f);
    const seen = events(f.el);
    expect(a.read(f)).toBe('');
    expect((await a.write(f, { value: '42' }, {})).ok).toBe(true);
    expect(seen).toEqual(['input', 'change', 'blur']);
    expect(a.verify(f, { value: '42' })).toBe(true);
    await a.restore(f, '', {});
    expect((f.el as HTMLInputElement).value).toBe('');
  });
});

describe('native select adapter', () => {
  it('selects by exact label/value and leaves selection unchanged when no option matches', async () => {
    mount(passengerPage());
    const row = findPassengerRows(document)[0];
    const f = resolveField('passenger.food', row)!;
    const a = adapterFor(f);
    const sel = f.el as HTMLSelectElement;
    expect((await a.write(f, { value: 'Non-Veg', candidates: ['Non Veg'] }, {})).ok).toBe(true);
    expect(sel.value).toBe('N');
    const res = await a.write(f, { value: 'Caviar' }, {});
    expect(res).toMatchObject({ ok: false, reason: 'noMatch' });
    expect(sel.value).toBe('N'); // not cleared
    expect(a.read(f)).toBe('Non Veg');
  });
});

describe('p-dropdown adapter', () => {
  it('opens its own panel, picks exact "(3A)" (not 3E), verifies label, closes', async () => {
    mount(searchPage());
    const f = resolveField('search.class', document)!;
    expect(f.flavor).toBe('prime');
    const a = adapterFor(f);
    expect((await a.write(f, { value: '3A', candidates: ['3A'], code: '3A' }, {})).ok).toBe(true);
    expect(a.read(f)).toBe('AC 3 Tier (3A)');
    expect(a.verify(f, { value: '3A', candidates: ['3A'], code: '3A' })).toBe(true);
    expect(document.querySelectorAll('.p-dropdown-panel').length).toBe(0);
  });

  it('ignores a stale panel from another dropdown and closes via its own trigger when no option matches', async () => {
    shim.dispose();
    shim = installFakePrimeng(document, { stalePanels: true });
    mount(searchPage());
    const cls = resolveField('search.class', document)!;
    await adapterFor(cls).write(cls, { value: 'SL', candidates: ['SL'], code: 'SL' }, {});
    expect(document.querySelectorAll('.p-dropdown-panel').length).toBe(1); // stale class panel left open
    const quota = resolveField('search.quota', document)!; // quota has no aria-controls → newest-panel path
    expect((await adapterFor(quota).write(quota, { value: 'TATKAL', candidates: ['TATKAL'] }, {})).ok).toBe(
      true,
    );
    expect(adapterFor(quota).read(quota)).toBe('TATKAL');
    expect(adapterFor(cls).read(cls)).toBe('Sleeper (SL)');
    const keys: string[] = [];
    document.addEventListener('keydown', (e) => keys.push(e.key), true);
    const closesBefore = shim.dropdownToggleCloses;
    const res = await adapterFor(quota).write(quota, { value: 'NOPE', candidates: ['NOPE'] }, {});
    expect(res).toMatchObject({ ok: false, reason: 'noMatch' });
    expect(adapterFor(quota).read(quota)).toBe('TATKAL');
    expect(shim.dropdownToggleCloses).toBe(closesBefore + 1); // closed by a second trigger click
    expect(keys).toEqual([]); // no synthetic key events
  });
});

describe('p-autocomplete adapter', () => {
  it('queries by code, waits for THIS panel, picks exact code; no cross-talk with stale panel', async () => {
    shim.dispose();
    shim = installFakePrimeng(document, { stalePanels: true });
    mount(searchPage());
    const from = resolveField('search.from', document)!;
    const to = resolveField('search.to', document)!;
    const seen = events(from.el);
    expect(
      (await adapterFor(from).write(from, { value: 'NDLS', code: 'NDLS', stationName: 'NEW DELHI' }, {})).ok,
    ).toBe(true);
    expect((from.el as HTMLInputElement).value).toBe('NEW DELHI - NDLS (NEW DELHI)');
    expect(seen.filter((e) => e.startsWith('key'))).toEqual([]);
    // origin panel is still visible (stale) — destination must use its own
    expect(
      (await adapterFor(to).write(to, { value: 'MMCT', code: 'MMCT', stationName: 'MUMBAI CENTRAL' }, {})).ok,
    ).toBe(true);
    expect((to.el as HTMLInputElement).value).toBe('MUMBAI CENTRAL - MMCT (MUMBAI)');
    expect((from.el as HTMLInputElement).value).toBe('NEW DELHI - NDLS (NEW DELHI)');
    expect(adapterFor(to).verify(to, { value: 'MMCT', code: 'MMCT' })).toBe(true);
  });

  it('reports noMatch (code then name tried) instead of picking a partial match', async () => {
    mount(searchPage());
    const from = resolveField('search.from', document)!;
    const typed: string[] = [];
    from.el.addEventListener('input', () => typed.push((from.el as HTMLInputElement).value));
    const res = await adapterFor(from).write(from, { value: 'ZZZ', code: 'ZZZ', stationName: 'ZED' }, {});
    expect(res).toEqual({ ok: false, reason: 'noMatch', detail: 'wanted ZZZ, 5 suggestions' });
    expect(typed).toEqual(['ZZZ', 'ZED']);
  });

  it('reports noPanel after one deterministic retry when no list ever opens', async () => {
    mount(searchPage());
    const from = resolveField('search.from', document)!;
    from.host.removeAttribute('data-stations'); // the shim ignores this host entirely
    const typed: string[] = [];
    from.el.addEventListener('input', () => typed.push((from.el as HTMLInputElement).value));
    const res = await adapterFor(from).write(
      from,
      { value: 'NDLS', code: 'NDLS', stationName: 'NEW DELHI' },
      { timeoutMs: 120 },
    );
    expect(res).toEqual({ ok: false, reason: 'noPanel', detail: 'wanted NDLS' });
    expect(typed).toEqual(['NDLS', '', 'NDLS']); // code, cleared, code again — never the name
  });

  it('retries once when the first input event shows no list', async () => {
    mount(searchPage());
    const to = resolveField('search.to', document)!;
    to.host.setAttribute('data-ac-ignore-first', '');
    const res = await adapterFor(to).write(
      to,
      { value: 'MMCT', code: 'MMCT', stationName: 'MUMBAI CENTRAL' },
      { timeoutMs: 200 },
    );
    expect(res).toEqual({ ok: true });
    expect((to.el as HTMLInputElement).value).toBe('MUMBAI CENTRAL - MMCT (MUMBAI)');
  });
});

describe('p-autocomplete adapter — live IRCTC behaviour (body panels, no aria-controls, lingering)', () => {
  const live = () =>
    searchPage({
      liveAutocomplete: true,
      stations: { origin: IRCTC_ORIGIN_STATIONS, destination: IRCTC_DEST_STATIONS },
    });
  const fill = async (key: string, code: string, stationName: string, timeoutMs = 1500) => {
    const f = resolveField(key, document)!;
    return { f, res: await adapterFor(f).write(f, { value: code, code, stationName }, { timeoutMs }) };
  };

  it('fills From then To; the origin panel left open is closed (blur) and never reused', async () => {
    mount(live());
    const from = await fill('search.from', 'SBC', 'KSR BENGALURU');
    expect(from.res).toEqual({ ok: true });
    expect((from.f.el as HTMLInputElement).value).toBe('KSR BENGALURU - SBC (BENGALURU)');
    const originPanel = document.getElementById('origin-list')!;
    expect(originPanel.parentElement).toBe(document.body);
    expect(originPanel.style.display).toBe(''); // lingering after the pick
    expect(from.f.el.hasAttribute('aria-controls')).toBe(false);
    const to = await fill('search.to', 'YPR', 'YESVANTPUR JN');
    expect(to.res).toEqual({ ok: true });
    expect((to.f.el as HTMLInputElement).value).toBe('YESVANTPUR JN - YPR (BENGALURU)');
    expect((from.f.el as HTMLInputElement).value).toBe('KSR BENGALURU - SBC (BENGALURU)');
    expect(originPanel.style.display).toBe('none'); // hidden by the blur
    expect(adapterFor(to.f).verify(to.f, { value: 'YPR', code: 'YPR' })).toBe(true);
  });

  it('ignores a lingering foreign panel that never hides and picks the new one', async () => {
    mount(live());
    await fill('search.from', 'SBC', 'KSR BENGALURU');
    // The origin host stops reacting to blur: its panel stays on screen with the same items.
    document.querySelector('p-autocomplete[formcontrolname="origin"]')!.removeAttribute('data-ac-linger');
    const originPanel = document.getElementById('origin-list')!;
    const to = await fill('search.to', 'YPR', 'YESVANTPUR JN');
    expect(originPanel.style.display).toBe('');
    expect(to.res).toEqual({ ok: true });
    expect((to.f.el as HTMLInputElement).value).toBe('YESVANTPUR JN - YPR (BENGALURU)');
  });

  it('prefers the new panel closest to the input when two appear', () => {
    mount(live());
    const to = resolveField('search.to', document)!;
    const input = to.el as HTMLInputElement;
    const rect = (top: number, left: number) =>
      ({
        top,
        left,
        bottom: top + 30,
        right: left + 200,
        width: 200,
        height: 30,
        x: left,
        y: top,
      }) as DOMRect;
    input.getBoundingClientRect = () => rect(100, 300);
    const before = snapshotPanels(document);
    const panel = (top: number, left: number) => {
      const p = document.createElement('div');
      p.className = 'ui-autocomplete-panel';
      p.innerHTML = '<ul role="listbox"><li role="option">YESVANTPUR JN - YPR (BENGALURU)</li></ul>';
      p.getBoundingClientRect = () => rect(top, left);
      document.body.appendChild(p);
      return p;
    };
    const near = panel(132, 300);
    panel(600, 0); // newer, but far away
    expect(pickOwnPanel(to.host, input, before)?.panel).toBe(near);
    // A bare [role=listbox] appended to body also counts as a suggestion panel.
    const lb = document.createElement('ul');
    lb.setAttribute('role', 'listbox');
    lb.innerHTML = '<li role="option">YELAHANKA JN - YNK (BENGALURU)</li>';
    lb.getBoundingClientRect = () => rect(131, 300);
    document.body.appendChild(lb);
    expect(pickOwnPanel(to.host, input, before)?.panel).toBe(lb);
  });

  it('verify failure explains with the station code only', () => {
    mount(live());
    const to = resolveField('search.to', document)!;
    (to.el as HTMLInputElement).value = 'KSR BENGALURU - SBC (BENGALURU)';
    expect(adapterFor(to).verify(to, { value: 'YPR', code: 'YPR' })).toBe(false);
    expect(adapterFor(to).explain!(to, { value: 'YPR', code: 'YPR' })).toBe('wanted YPR, input shows "SBC"');
    (to.el as HTMLInputElement).value = 'yesvant';
    expect(adapterFor(to).explain!(to, { value: 'YPR', code: 'YPR' })).toBe(
      'wanted YPR, input shows "7 chars"',
    );
  });
});

describe('reason codes per adapter', () => {
  it('dropdown: noPanel when the panel never opens, noMatch with an option count', async () => {
    mount(searchPage());
    const quota = resolveField('search.quota', document)!;
    expect(await adapterFor(quota).write(quota, { value: 'NOPE', candidates: ['NOPE'] }, {})).toEqual({
      ok: false,
      reason: 'noMatch',
      detail: '7 options',
    });
    quota.host.removeAttribute('data-options');
    quota.host.setAttribute('data-options', '[]');
    const res = await adapterFor(quota).write(quota, { value: 'TATKAL' }, { timeoutMs: 100 });
    expect(res).toMatchObject({ ok: false, reason: 'noPanel' });
  });

  it('text: unsupported for read-only; native select: noMatch with option count', async () => {
    mount(passengerPage());
    const row = findPassengerRows(document)[0];
    const age = resolveField('passenger.age', row)!;
    (age.el as HTMLInputElement).readOnly = true;
    expect(await adapterFor(age).write(age, { value: '30' }, {})).toEqual({
      ok: false,
      reason: 'unsupported',
      detail: 'read-only',
    });
    const food = resolveField('passenger.food', row)!;
    const res = await adapterFor(food).write(food, { value: 'Caviar' }, {});
    expect(res).toMatchObject({ ok: false, reason: 'noMatch' });
    expect((res as { detail: string }).detail).toMatch(/^\d+ options$/);
  });
});

describe('p-calendar adapter', () => {
  it('typed path: dd/mm/yyyy via setter + blur', async () => {
    mount(searchPage());
    const f = resolveField('search.date', document)!;
    expect((await adapterFor(f).write(f, { value: '24/12/2026' }, {})).ok).toBe(true);
    expect((f.el as HTMLInputElement).value).toBe('24/12/2026');
  });
  it.each([
    ['forward', '12/2026', '03/02/2027'],
    ['backward', '03/2027', '28/12/2026'],
  ])('picker fallback navigates %s', async (_dir, start, date) => {
    mount(searchPage({ calendarMode: 'picker', calendarStart: start }));
    const f = resolveField('search.date', document)!;
    const res = await adapterFor(f).write(f, { value: date }, {});
    expect(res).toEqual({ ok: true });
    expect((f.el as HTMLInputElement).value).toBe(date);
    expect(shim.commitClicks).toEqual([]);
  });
});

describe('checkbox adapter', () => {
  it('p-checkbox: clicks once only when state differs (never inverted)', async () => {
    mount(passengerPage());
    const f = resolveField('options.autoUpgradation', document)!;
    const a = adapterFor(f);
    let clicks = 0;
    f.host.addEventListener('click', () => clicks++);
    expect(a.read(f)).toBe(false);
    await a.write(f, { value: true }, {});
    expect(a.read(f)).toBe(true);
    await a.write(f, { value: true }, {});
    expect(a.read(f)).toBe(true);
    expect(clicks).toBe(1);
  });
  it('native checkbox: already checked stays checked', async () => {
    mount(passengerPage());
    const f = resolveField('options.confirmBerthsOnly', document)!;
    (f.el as HTMLInputElement).checked = true;
    expect(adapterFor(f).matches(f, { value: true })).toBe(true);
    await adapterFor(f).write(f, { value: true }, {});
    expect((f.el as HTMLInputElement).checked).toBe(true);
    await adapterFor(f).write(f, { value: false }, {});
    expect((f.el as HTMLInputElement).checked).toBe(false);
  });
});

describe('radio adapter', () => {
  it('p-radiobutton by label pattern', async () => {
    mount(passengerPage());
    const f = resolveField('payment.type', document)!;
    expect(f.options).toHaveLength(2);
    const a = adapterFor(f);
    expect(a.read(f)).toMatch(/Credit/);
    expect((await a.write(f, { value: 'BHIM', patterns: [/bhim/i] }, {})).ok).toBe(true);
    expect(a.read(f)).toBe('Pay through BHIM/UPI');
  });
  it('payment category never picks a gateway row, even when gateways are radios', async () => {
    mount(paymentPage({ gatewayRadios: true }), '/nget/payment/bkgPaymentOptions');
    const gatewayClicks: string[] = [];
    document
      .querySelectorAll('.payment-gateway, .payment-gateway input')
      .forEach((g) => g.addEventListener('click', () => gatewayClicks.push(g.textContent ?? '')));
    const f = resolveField('payment.category', document)!;
    expect(f.options!.every((o) => o.matches('.bank-type'))).toBe(true);
    expect((await adapterFor(f).write(f, { value: 'x', patterns: [/bhim/i] }, {})).ok).toBe(true);
    expect(document.querySelector('.bank-type-active')?.textContent).toMatch(/BHIM/);
    expect(gatewayClicks).toEqual([]);
    expect(
      Array.from(document.querySelectorAll<HTMLInputElement>('.payment-gateway input')).some(
        (i) => i.checked,
      ),
    ).toBe(false);
    expect(shim.commitClicks).toEqual([]);
  });
  it('safeClick refuses radio clicks inside a gateway row', () => {
    mount(paymentPage({ gatewayRadios: true }), '/nget/payment/bkgPaymentOptions');
    const gw = document.querySelector<HTMLInputElement>('.payment-gateway input[type="radio"]')!;
    expect(canSafeClick(gw, 'radio')).toBe(false);
  });
  it('payment category tiles', async () => {
    mount(paymentPage(), '/nget/payment/bkgPaymentOptions');
    const f = resolveField('payment.category', document)!;
    expect((await adapterFor(f).write(f, { value: 'x', patterns: [/bhim/i] }, {})).ok).toBe(true);
    expect(document.querySelector('.bank-type-active')?.textContent).toMatch(/BHIM/);
    expect(shim.commitClicks).toEqual([]);
  });
});
