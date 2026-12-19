import { describe, it, expect, afterEach } from 'vitest';
import { resolveField } from '../../src/autofill/selectors/registry';
import {
  findInfantRows,
  findPassengerRows,
  hasInfantSection,
} from '../../src/autofill/selectors/passenger-rows';
import { mount, passengerPage, searchPage } from '../fixtures/nget/pages';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('selector registry', () => {
  it('records the matched strategy and prefers formcontrolname', () => {
    mount(searchPage());
    expect(resolveField('search.from', document)?.strategy).toBe('formcontrolname');
    expect(resolveField('search.class', document)?.strategy).toBe('formcontrolname');
  });
  it('falls back to aria-label, then label text', () => {
    document.body.innerHTML = `<form><input aria-label="From*" id="a"><label for="m">Mobile Number *</label><input id="m"></form>`;
    // a plain input without a p-autocomplete wrapper is found via aria-label and treated as native
    expect(resolveField('search.from', document)).toMatchObject({ strategy: 'aria', flavor: 'native' });
    const user = resolveField({ key: 'k', label: 'k', control: 'text', aria: ['From'] }, document);
    expect(user?.strategy).toBe('aria');
    const mob = resolveField(
      { key: 'm', label: 'm', control: 'text', labelText: [/mobile\s*number/i] },
      document,
    );
    expect(mob).toMatchObject({ strategy: 'label' });
    expect(mob?.el.id).toBe('m');
  });
  it('ignores hidden matches (decoy login dialog)', () => {
    mount(searchPage({ loginVisible: false }));
    expect(resolveField('login.username', document)).toBeNull();
    mount(searchPage({ loginVisible: true }));
    expect(resolveField('login.username', document)?.strategy).toBe('formcontrolname');
  });
  it('scopes passenger fields per row', () => {
    mount(passengerPage({ rows: 3 }));
    const rows = findPassengerRows(document);
    expect(rows).toHaveLength(3);
    const ages = rows.map((r) => resolveField('passenger.age', r)!.el);
    expect(new Set(ages).size).toBe(3);
    ages.forEach((el, i) => expect(rows[i].contains(el)).toBe(true));
  });
  it('finds rows by repeated ancestor when there is no <app-passenger>', () => {
    document.body.innerHTML = `<form><div class="r"><div><input formcontrolname="passengerName"></div><input formcontrolname="passengerAge"></div>
      <div class="r"><div><input formcontrolname="passengerName"></div><input formcontrolname="passengerAge"></div></form>`;
    const rows = findPassengerRows(document);
    expect(rows.map((r) => r.className)).toEqual(['r', 'r']);
  });
  it('detects the infant section', () => {
    mount(passengerPage({ infantSection: true }));
    expect(hasInfantSection(document)).toBe(true);
    expect(findInfantRows(document)).toHaveLength(0);
    mount(passengerPage());
    expect(hasInfantSection(document)).toBe(false);
  });
});
