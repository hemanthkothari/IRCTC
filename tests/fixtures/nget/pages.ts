// Realistic NGET-like fixtures (structure modelled on www.irctc.co.in/nget, Angular + PrimeNG).
// Commit buttons are present on purpose: tests assert none of them is ever clicked.

export const HEADER = `
<app-header><nav class="h_container">
  <a class="search_btn loginText" href="javascript:void(0)">LOGIN</a>
  <a class="language-toggle" href="javascript:void(0)">हिंदी</a>
</nav></app-header>`;

export const HEADER_LOGGED_IN = `
<app-header><nav class="h_container">
  <a class="search_btn" href="javascript:void(0)"><span>Logout</span></a>
  <a class="language-toggle" href="javascript:void(0)">हिंदी</a>
</nav></app-header>`;

/** Logged in, NGET style: a "Welcome <name>" user dropdown and My Account (no Logout text visible). */
export const HEADER_WELCOME = `
<app-header><nav class="h_container">
  <a class="search_btn user-name" href="javascript:void(0)"><span>Welcome Ravi Kumar</span></a>
  <ul class="dropdown" hidden><li><a href="javascript:void(0)">Logout</a></li></ul>
  <a href="javascript:void(0)">MY ACCOUNT</a>
  <a class="language-toggle" href="javascript:void(0)">हिंदी</a>
</nav></app-header>`;

/** A header with neither LOGIN nor a signed-in menu (state unknown). */
export const HEADER_UNKNOWN = `
<app-header><nav class="h_container">
  <a class="language-toggle" href="javascript:void(0)">हिंदी</a>
</nav></app-header>`;

export type HeaderKind = 'out' | 'in' | 'welcome' | 'unknown';
export const HEADERS: Record<HeaderKind, string> = {
  out: HEADER,
  in: HEADER_LOGGED_IN,
  welcome: HEADER_WELCOME,
  unknown: HEADER_UNKNOWN,
};

export const ORIGIN_STATIONS = [
  'DELHI - DLI',
  'DELHI SARAI ROHILLA - DEE',
  'NEW DELHI CANTT - DEC',
  'NEW DELHI - NDLS (NEW DELHI)',
  'PAYYANUR - PAY',
];
export const DEST_STATIONS = [
  'MUMBAI CST - CSMT',
  'MUMBAI CENTRAL - MMCT (MUMBAI)',
  'BANDRA TERMINUS - BDTS',
  'NEW DELHI - NDLS (NEW DELHI)',
];

const CLASSES = [
  'All Classes',
  'Anubhuti Class (EA)',
  'AC First Class (1A)',
  'Vistadome AC (EV)',
  'Exec. Chair Car (EC)',
  'AC 2 Tier (2A)',
  'First Class (FC)',
  'AC 3 Tier (3A)',
  'AC 3 Economy (3E)',
  'AC Chair car (CC)',
  'Sleeper (SL)',
  'Second Sitting (2S)',
];
const QUOTAS = [
  'GENERAL',
  'LADIES',
  'LOWER BERTH/SR.CITIZEN',
  'PERSON WITH DISABILITY',
  'DUTY PASS',
  'TATKAL',
  'PREMIUM TATKAL',
];

export function loginDialog(visible: boolean): string {
  return `
<app-login>
  <div class="p-dialog ui-dialog" role="dialog" ${visible ? '' : 'style="display:none"'}>
    <div class="p-dialog-content">
      <form class="form-login">
        <input type="text" formcontrolname="userid" placeholder="User Name" aria-label="User Name">
        <input type="password" formcontrolname="password" placeholder="Password">
        <div class="captcha_div">
          <img class="captcha-img" src="data:image/png;base64,AAAA" alt="captcha">
          <input type="text" formcontrolname="captcha" id="captcha" placeholder="Enter Captcha">
        </div>
        <button type="submit" class="search_btn train_Search">SIGN IN</button>
        <button type="button" class="btn">Forgot Account Details?</button>
      </form>
    </div>
  </div>
</app-login>`;
}

/** A random element id, like the ones Angular / PrimeNG give the LIVE login inputs. */
const randomId = () => `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

export interface LiveLoginOpts {
  /** Initially visible (default false: hidden with display:none on the app-login host). */
  visible?: boolean;
  /** e2e: the page shim shows the dialog this many ms after load ([data-fx-show-after]). */
  showAfterMs?: number;
  /** Render the captcha block inside the form right away (default false: the LIVE capture had none). */
  captcha?: boolean;
}

/** The captcha block IRCTC renders inside the login form (in the LIVE capture it was not there yet). */
export const LIVE_LOGIN_CAPTCHA = `<div class="captcha_div">
  <img class="captcha-img" src="data:image/png;base64,AAAA" alt="captcha">
  <input type="text" class="form-control input-box" formcontrolname="captcha" id="captcha" placeholder="Enter Captcha">
</div>`;

/**
 * The LIVE login pop-up, exactly as captured on /nget/booking/train-list (it opens later, without a route
 * change): app-login[role=dialog] > p-dialog#login_header_disable > mask > .ui-dialog > content with the ×
 * icon and the form (random input ids, SIGN IN, OTP-login checkbox, REGISTER / AGENT LOGIN links).
 */
export function liveLoginDialog(o: LiveLoginOpts = {}): string {
  const hide = o.visible ? '' : ' style="display:none"';
  const after = o.showAfterMs !== undefined ? ` data-fx-show-after="${o.showAfterMs}"` : '';
  return `
<app-login role="dialog"${hide}${after}>
  <p-dialog id="login_header_disable" role="dialog">
    <div class="ui-dialog-mask ui-widget-overlay ui-dialog-visible">
      <div class="ui-dialog ui-widget ui-widget-content ui-corner-all ui-shadow" role="dialog">
        <div class="ui-dialog-content ui-widget-content">
          <a class="fa fa-window-close pull-right"></a>
          <div class="irmodal" role="form">
            <form class="ng-untouched ng-pristine ng-invalid">
              <div class="loginError"></div>
              <div class="form-group">
                <input class="form-control input-box" formcontrolname="userid" type="text" placeholder="User Name" id="${randomId()}">
              </div>
              <div class="form-group">
                <input class="form-control input-box" formcontrolname="password" type="password" placeholder="Password" id="${randomId()}">
              </div>
              <a class="ui-inputgroup-addon"><label><strong>FORGOT ACCOUNT DETAILS?</strong></label></a>
              ${o.captcha ? LIVE_LOGIN_CAPTCHA : ''}
              <div class="otp-login">
                <input id="otpLogin" class="css-checkbox" formcontrolname="otpLogin" type="checkbox">
                <label for="otpLogin" class="css-label">Login with OTP</label>
              </div>
              <button class="search_btn train_Search train_Search_custom_hover" type="submit">SIGN IN</button>
            </form>
          </div>
        </div>
        <div class="multibutton">
          <a><label class="search_btn">REGISTER</label></a>
          <a><label class="search_btn">AGENT LOGIN</label></a>
        </div>
      </div>
    </div>
  </p-dialog>
</app-login>`;
}

/** Show / hide the live login dialog (as IRCTC does: the host stays in the DOM). */
export function setLiveLoginVisible(doc: Document, visible: boolean): void {
  const host = doc.querySelector<HTMLElement>('app-login');
  if (host) host.style.display = visible ? '' : 'none';
}

/** jsdom: render every `<template data-fx-render-after>` now (the e2e shim does it on its timer). */
export function renderLaterTemplates(doc: Document): void {
  for (const t of Array.from(doc.querySelectorAll<HTMLTemplateElement>('template[data-fx-render-after]')))
    t.replaceWith(t.content.cloneNode(true));
}

function dropdown(id: string, fcn: string, options: string[], ariaControls: boolean): string {
  const lis = JSON.stringify(options).replace(/"/g, '&quot;');
  return `
<p-dropdown id="${id}" formcontrolname="${fcn}" data-options="${lis}" ${ariaControls ? 'data-aria-controls="1"' : ''}>
  <div class="p-dropdown p-component">
    <div class="p-hidden-accessible"><input type="text" role="combobox" readonly></div>
    <span class="p-dropdown-label p-inputtext">${options[0]}</span>
    <div class="p-dropdown-trigger" role="button"><span class="p-dropdown-trigger-icon"></span></div>
  </div>
</p-dropdown>`;
}

/** Live IRCTC autocomplete behaviour (see fake-primeng): no aria-controls, panels pre-created in <body>,
 * a panel that lingers after the pick until its input is blurred. */
export const LIVE_AC_ATTRS = 'data-ac-no-aria data-ac-precreate data-ac-linger';

/** IRCTC's own suggestion format: "NAME - CODE (CITY)". */
export const IRCTC_ORIGIN_STATIONS = [
  'BANGALORE CANT - BNC (BENGALURU)',
  'KSR BENGALURU - SBC (BENGALURU)',
  'YESVANTPUR JN - YPR (BENGALURU)',
];
export const IRCTC_DEST_STATIONS = [
  'YELAHANKA JN - YNK (BENGALURU)',
  'YESVANTPUR JN - YPR (BENGALURU)',
  'KSR BENGALURU - SBC (BENGALURU)',
  'BANASWADI - BAND (BENGALURU)',
];

function autocomplete(
  id: string,
  fcn: string,
  label: string,
  stations: string[],
  attrs = '',
  inputId = '',
): string {
  const data = JSON.stringify(stations).replace(/"/g, '&quot;');
  return `
<p-autocomplete ${inputId ? '' : `id="${id}" `}formcontrolname="${fcn}" data-stations="${data}" ${attrs}>
  <span class="p-autocomplete p-component">
    <input type="text" ${inputId ? `id="${inputId}" ` : ''}role="searchbox" aria-label="${label}" class="p-autocomplete-input p-inputtext" autocomplete="off">
  </span>
</p-autocomplete>`;
}

export interface SearchOpts {
  loginVisible?: boolean;
  /** Header variant (default 'out': a visible LOGIN button). */
  header?: HeaderKind;
  calendarMode?: 'typed' | 'picker';
  calendarStart?: string; // "MM/YYYY" shown when the picker opens
  /** Live IRCTC autocomplete behaviour: no aria-controls, body panels pre-created, lingering panels. */
  liveAutocomplete?: boolean;
  /** Override the station lists (e.g. IRCTC_ORIGIN_STATIONS / IRCTC_DEST_STATIONS). */
  stations?: { origin?: string[]; destination?: string[] };
}

export function searchPage(o: SearchOpts = {}): string {
  return `
<app-root ng-version="14.2.0">${HEADERS[o.header ?? 'out']}
${loginDialog(o.loginVisible ?? false)}
<router-outlet></router-outlet>
<app-main-search><app-jp-input>
  <form class="search-form">
    ${autocomplete('origin', 'origin', 'From', o.stations?.origin ?? ORIGIN_STATIONS, o.liveAutocomplete ? LIVE_AC_ATTRS : '', o.liveAutocomplete ? 'origin' : '')}
    ${autocomplete('destination', 'destination', 'To', o.stations?.destination ?? DEST_STATIONS, o.liveAutocomplete ? LIVE_AC_ATTRS : '', o.liveAutocomplete ? 'destination' : '')}
    <p-calendar formcontrolname="journeyDate" data-mode="${o.calendarMode ?? 'typed'}" data-start="${o.calendarStart ?? '12/2026'}">
      <span class="p-calendar"><input type="text" placeholder="DD/MM/YYYY" class="p-inputtext" ${o.calendarMode === 'picker' ? 'readonly' : ''}></span>
    </p-calendar>
    ${dropdown('journeyClass', 'journeyClass', CLASSES, true)}
    ${dropdown('journeyQuota', 'journeyQuota', QUOTAS, false)}
    <p-checkbox><div class="p-checkbox"><div class="p-checkbox-box" role="checkbox" aria-checked="false"></div></div><label>Person With Disability Concession</label></p-checkbox>
    <button type="submit" class="search_btn train_Search">Search</button>
    <a href="javascript:void(0)" class="search_btn">Find Trains</a>
  </form>
</app-jp-input></app-main-search>
</app-root>`;
}

/** Default availability dates (journey date 20 Dec first): AVAILABLE / WL / REGRET / RAC. */
export const AVL_DATES: Array<[string, string]> = [
  ['Sun, 20 Dec', 'AVAILABLE-0023'],
  ['Mon, 21 Dec', 'WL 14'],
  ['Tue, 22 Dec', 'REGRET'],
  ['Wed, 23 Dec', 'RAC 5'],
];

export interface AvailabilityOpts {
  /** Date cells as [date label, status]. */
  dates?: Array<[string, string]>;
  /** Pre-select the cell with this date label (Book Now enabled). */
  selectedDate?: string;
}

/**
 * The availability block IRCTC renders in a train row after a class tile is clicked: one cell per date
 * (no whitespace between the date and status <div>s, as on NGET) and a Book Now that stays disabled until
 * a date cell is selected.
 */
export function availabilityBlock(cls: string, o: AvailabilityOpts = {}): string {
  const dates = o.dates ?? AVL_DATES;
  const cells = dates
    .map(([label, status]) => {
      const sel = o.selectedDate === label ? ' selected' : '';
      const key = label.replace(/^\w+,\s*/, '');
      return `<td><div class="pre-avl avl-date${sel}" data-date="${key}"><div class="link"><strong>${label}</strong></div><div class="${status.split(/[-\s]/)[0]}"><strong>${status}</strong></div></div></td>`;
    })
    .join('');
  const enabled =
    !!o.selectedDate &&
    !/regret|not available|departed/i.test(dates.find(([l]) => l === o.selectedDate)?.[1] ?? '');
  return `
<div class="avl-block" data-class="${cls}">
  <table><tr>${cells}</tr></table>
  <button type="button" class="btnDefault train_Search"${enabled ? '' : ' disabled'}>Book Now</button>
  <button type="button" class="btnDefault">Refresh</button>
</div>`;
}

export interface TrainListOpts {
  /** Classes shown per train (default 3A + SL; 12904 also shows 3E). */
  classes?: Record<string, string[]>;
  /** Pre-render the availability block (as if this class was already selected) in every row. */
  availability?: string;
  /** Mark this class tile as already selected in every row. */
  selected?: string;
  /** Journey date shown in the list header (default "Sun, 20 Dec"); null = no date in the header. */
  journeyDate?: string | null;
  /** Date cells / pre-selected date for pre-rendered availability blocks. */
  avl?: AvailabilityOpts;
  /** Header variant (default 'in'). */
  header?: HeaderKind;
  /** Use the LIVE login pop-up (hidden; optionally shown by the e2e shim after N ms). */
  liveLogin?: LiveLoginOpts;
  /** Render the train rows later: inside `<template data-fx-render-after="N">` (see renderLaterTemplates). */
  rowsAfterMs?: number;
}

const CLASS_LABEL: Record<string, string> = {
  '1A': 'AC First Class (1A)',
  '2A': 'AC 2 Tier (2A)',
  '3A': 'AC 3 Tier (3A)',
  '3E': 'AC 3 Economy (3E)',
  SL: 'Sleeper (SL)',
  CC: 'AC Chair car (CC)',
};

function trainRow(name: string, num: string, classes: string[], o: TrainListOpts): string {
  const tiles = classes
    .map(
      (c) =>
        `<td><div class="pre-avl${o.selected === c ? ' selected' : ''}" data-class="${c}"><strong>${CLASS_LABEL[c] ?? c}</strong></div></td>`,
    )
    .join('');
  return `
<app-train-avl-enq>
  <div class="form-group no-pad col-xs-12 bull-back border-all">
    <div class="train-heading"><strong>${name} (${num})</strong></div>
    <table class="class-tiles"><tr>${tiles}</tr></table>
    ${o.availability ? availabilityBlock(o.availability, o.avl) : ''}
  </div>
</app-train-avl-enq>`;
}

export function trainListPage(o: TrainListOpts = {}): string {
  const cls = (n: string) => o.classes?.[n] ?? (n === '12904' ? ['3E', '3A', 'SL'] : ['3A', 'SL']);
  const date = o.journeyDate === undefined ? 'Sun, 20 Dec' : o.journeyDate;
  return `
<app-root>${HEADERS[o.header ?? 'in']}${o.liveLogin ? liveLoginDialog(o.liveLogin) : loginDialog(false)}
<router-outlet></router-outlet>
<app-train-list>
<div class="train-list-header"><span>NEW DELHI (NDLS) → MUMBAI CENTRAL (MMCT)</span>${date ? ` | <span class="journey-date"><strong>${date}</strong></span>` : ''}
  <span>3 Results</span></div>
<div class="train-list">${o.rowsAfterMs !== undefined ? `<template data-fx-render-after="${o.rowsAfterMs}">` : ''}
  ${trainRow('RAJDHANI EXP', '12952', cls('12952'), o)}
  ${trainRow('AUG KRANTI RAJ', '12954', cls('12954'), o)}
  ${trainRow('GOLDEN TEMPLE M', '12904', cls('12904'), o)}
${o.rowsAfterMs !== undefined ? '</template>' : ''}</div>
<button type="button">Modify Search</button></app-train-list>
</app-root>`;
}

export interface PassengerOpts {
  rows?: number;
  tatkal?: boolean;
  infantSection?: boolean;
  mobileValue?: string;
  emailField?: boolean;
  noBerthOption?: boolean;
}

export function passengerRow(o: PassengerOpts = {}): string {
  return `
<app-passenger>
  <div class="ui-g psgn-row">
    <p-autocomplete formcontrolname="passengerName"><span class="p-autocomplete"><input type="text" placeholder="Name" class="p-autocomplete-input" maxlength="16"></span></p-autocomplete>
    <input type="number" formcontrolname="passengerAge" placeholder="Age">
    <select formcontrolname="passengerGender"><option value="">Gender</option><option value="M">Male</option><option value="F">Female</option><option value="T">Transgender</option></select>
    <select formcontrolname="passengerNationality"><option value="IN">India</option><option value="US">United States</option></select>
    <select formcontrolname="passengerBerthChoice">
      <option value="">No Preference</option><option value="LB">Lower</option><option value="MB">Middle</option><option value="UB">Upper</option>
      <option value="SL">Side Lower</option><option value="SU">Side Upper</option>${o.noBerthOption === false ? '' : '<option value="NB">No Berth Required</option>'}
    </select>
    <select formcontrolname="passengerFoodChoice"><option value="">Food</option><option value="V">Veg</option><option value="N">Non Veg</option><option value="J">Jain Meal</option><option value="D">No Food</option></select>
    ${
      o.tatkal
        ? `<select formcontrolname="passengerCardType"><option value="">ID Card Type</option><option value="AADHAAR_ID">Aadhaar</option><option value="PASSPORT">Passport</option><option value="PANCARD">PAN Card</option></select>
    <input type="text" formcontrolname="passengerCardNumber" placeholder="ID Card Number">`
        : ''
    }
    <a href="javascript:void(0)" class="fa fa-remove" aria-label="Remove passenger"></a>
  </div>
</app-passenger>`;
}

export function infantRow(): string {
  return `
<app-infant>
  <div class="infant-row">
    <input type="text" formcontrolname="infantName" placeholder="Name">
    <select formcontrolname="age"><option value="">Age</option><option value="0">Below one year</option><option value="1">1 year</option><option value="2">2 years</option><option value="3">3 years</option><option value="4">4 years</option></select>
    <select formcontrolname="gender"><option value="">Gender</option><option value="M">Male</option><option value="F">Female</option><option value="T">Transgender</option></select>
  </div>
</app-infant>`;
}

export function passengerPage(o: PassengerOpts = {}): string {
  const rows = Array.from({ length: o.rows ?? 1 }, () => passengerRow(o)).join('');
  return `
<app-root>${HEADER_LOGGED_IN}${loginDialog(false)}
<router-outlet></router-outlet>
<app-passenger-input><form>
  <template id="psgn-row-template">${passengerRow(o)}</template>
  <div class="psgn-rows">${rows}</div>
  <a href="javascript:void(0)"><span class="prenext">+ Add Passenger</span></a>
  ${
    o.infantSection
      ? `<app-infant-input><template id="infant-row-template">${infantRow()}</template>
    <div class="infant-rows"></div>
    <a href="javascript:void(0)"><span class="prenext">+ Add Infant</span></a></app-infant-input>`
      : ''
  }
  <div class="contact">
    <input type="text" id="mobileNumber" formcontrolname="mobileNumber" placeholder="Mobile Number" value="${o.mobileValue ?? ''}">
    ${o.emailField ? '<input type="email" formcontrolname="email" placeholder="Email">' : ''}
  </div>
  <div class="options">
    <p-checkbox formcontrolname="autoUpgradationSelected" label="Consider for Auto Upgradation.">
      <div class="p-checkbox p-component">
        <div class="p-hidden-accessible"><input type="checkbox" id="autoUpgradation"></div>
        <div class="p-checkbox-box" role="checkbox" aria-checked="false"></div>
      </div>
      <label for="autoUpgradation" class="p-checkbox-label">Consider for Auto Upgradation.</label>
    </p-checkbox>
    <span><input type="checkbox" id="confirmberths" formcontrolname="bookOnlyIfCnf"><label for="confirmberths">Book only if confirm berths are allotted.</label></span>
  </div>
  <div class="payment-mode" role="radiogroup">
    <p-radiobutton name="paymentType" formcontrolname="paymentType" value="3" label="Pay through Credit &amp; Debit Cards / Net Banking / Wallets / EMI / UPI_CC / UPI_CL">
      <div class="p-radiobutton"><div class="p-hidden-accessible"><input type="radio" name="paymentType" value="3" checked></div><div class="p-radiobutton-box p-highlight"></div></div>
    </p-radiobutton>
    <p-radiobutton name="paymentType" formcontrolname="paymentType" value="2" label="Pay through BHIM/UPI">
      <div class="p-radiobutton"><div class="p-hidden-accessible"><input type="radio" name="paymentType" value="2"></div><div class="p-radiobutton-box"></div></div>
    </p-radiobutton>
  </div>
  <button type="button" class="train_Search btnDefault">Back</button>
  <button type="submit" class="train_Search btnDefault">Continue</button>
</form></app-passenger-input>
</app-root>`;
}

export interface LivePassengerOpts {
  rows?: number;
  /** Markup of the add-passenger control (default: NGET's <a><span class="prenext">+ Add Passenger</span></a>). */
  addLink?: string;
  /** Pre-select this payment-mode radio value ('3' = cards/net banking/wallets, '2' = BHIM/UPI). */
  payChecked?: '2' | '3';
}

/** A live-like passenger row: no food select, no ID proof. */
export function livePassengerRow(): string {
  return `
<app-passenger>
  <div class="ui-g psgn-row">
    <div class="col-xs-3"><p-autocomplete formcontrolname="passengerName"><span class="p-autocomplete"><input type="text" placeholder="Name" class="p-autocomplete-input" maxlength="16"></span></p-autocomplete></div>
    <div class="col-xs-1"><input type="number" formcontrolname="passengerAge" placeholder="Age"></div>
    <div class="col-xs-2"><select formcontrolname="passengerGender"><option value="">Gender</option><option value="M">Male</option><option value="F">Female</option><option value="T">Transgender</option></select></div>
    <div class="col-xs-2"><select formcontrolname="passengerNationality"><option value="IN">India</option><option value="US">United States</option></select></div>
    <div class="col-xs-3"><select formcontrolname="passengerBerthChoice">
      <option value="">No Preference</option><option value="LB">Lower</option><option value="MB">Middle</option><option value="UB">Upper</option>
      <option value="SL">Side Lower</option><option value="SU">Side Upper</option>
    </select></div>
    <a href="javascript:void(0)" class="fa fa-remove" aria-label="Remove passenger"></a>
  </div>
</app-passenger>`;
}

/**
 * Live-like NGET passenger page (as reported from www.irctc.co.in): "Book only if confirm berths" has NO
 * formcontrolname / id (only its text), no food, no email, "+ Add Passenger" is a span inside an <a>, and
 * the payment-mode radios are p-radiobuttons labelled by a <label for> (no label attribute).
 */
export function livePassengerPage(o: LivePassengerOpts = {}): string {
  const rows = Array.from({ length: o.rows ?? 1 }, () => livePassengerRow()).join('');
  const pay = o.payChecked ?? '3';
  const radio = (value: string, text: string) => `
    <div class="col-xs-12"><p-radiobutton name="paymentType" formcontrolname="paymentType" value="${value}">
      <div class="p-radiobutton"><div class="p-hidden-accessible"><input type="radio" id="${value}" name="paymentType" value="${value}"${pay === value ? ' checked' : ''}></div><div class="p-radiobutton-box${pay === value ? ' p-highlight' : ''}"></div></div>
      <label class="p-radiobutton-label" for="${value}">${text}</label>
    </p-radiobutton></div>`;
  return `
<app-root>${HEADER_WELCOME}${loginDialog(false)}
<router-outlet></router-outlet>
<app-passenger-input><form>
  <template id="psgn-row-template">${livePassengerRow()}</template>
  <div class="psgn-rows">${rows}</div>
  <div class="col-xs-12 pull-left">${o.addLink ?? '<a href="javascript:void(0)"><span class="prenext">+&nbsp;Add Passenger </span></a>'}</div>
  <div class="contact">
    <span class="lbl">Mobile Number</span>
    <input type="text" id="mobileNumber" formcontrolname="mobileNumber" placeholder="Mobile Number">
  </div>
  <div class="options">
    <div class="col-xs-12">
      <p-checkbox formcontrolname="autoUpgradationSelected">
        <div class="p-checkbox p-component">
          <div class="p-hidden-accessible"><input type="checkbox" id="autoUpgradation"></div>
          <div class="p-checkbox-box" role="checkbox" aria-checked="false"></div>
        </div>
      </p-checkbox>
      <label for="autoUpgradation" class="p-checkbox-label">Consider for Auto Upgradation.</label>
    </div>
    <div class="col-xs-12 cnf-berths">
      <p-checkbox>
        <div class="p-checkbox p-component">
          <div class="p-hidden-accessible"><input type="checkbox"></div>
          <div class="p-checkbox-box" role="checkbox" aria-checked="false"></div>
        </div>
      </p-checkbox>
      <span class="lbl">Book only if confirm berths are allotted.</span>
    </div>
  </div>
  <div class="payment-mode">
    <span class="lbl">Payment Mode</span>
    ${radio('3', 'Pay through Credit &amp; Debit cards / Net Banking / Wallets / EMI / UPI_CC / UPI_CL')}
    ${radio('2', 'Pay through BHIM/UPI')}
  </div>
  <button type="button" class="train_Search btnDefault">Back</button>
  <button type="submit" class="train_Search btnDefault">Continue</button>
</form></app-passenger-input>
</app-root>`;
}

export function reviewPage(): string {
  return `
<app-root>${HEADER_LOGGED_IN}<router-outlet></router-outlet>
<app-review-booking>
  <div class="review">Passenger details summary</div>
  <img class="captcha-img" src="data:image/png;base64,AAAA" alt="captcha">
  <input type="text" formcontrolname="captcha" id="captcha" placeholder="Enter Captcha">
  <button type="button" class="train_Search">Back</button>
  <button type="submit" class="train_Search">Continue</button>
</app-review-booking>
</app-root>`;
}

/** `gatewayRadios`: gateway rows rendered as radios INSIDE app-payment-options, listed before the tiles,
 *  with labels that also match a category pattern (worst case for the category step). */
export function paymentPage(opts: { gatewayRadios?: boolean } = {}): string {
  const gatewayRadios = opts.gatewayRadios
    ? `<div role="radiogroup" class="gateway-list">
  <div class="payment-gateway" data-gateway="phonepe"><label><input type="radio" name="gateway" value="phonepe"> Pay through BHIM/UPI using PhonePe</label></div>
  <div class="payment-gateway" data-gateway="paytm"><label><input type="radio" name="gateway" value="paytm"> BHIM UPI via Paytm</label></div>
</div>`
    : '';
  return `
<app-root>${HEADER_LOGGED_IN}<router-outlet></router-outlet>
<app-payment-options><div class="payment-options">
  ${gatewayRadios}
  <div class="bank-type col-pad"><span>BHIM/ UPI/ USSD</span></div>
  <div class="bank-type col-pad"><span>Net Banking</span></div>
  <div class="bank-type col-pad"><span>Payment Gateway / Credit / Debit Cards</span></div>
  <div class="bank-type col-pad"><span>Wallets / Cash Card</span></div>
</div></app-payment-options>
<app-payment>
  <div class="bank-text">Paytm</div>
  <div class="bank-text">PhonePe</div>
  <div class="bank-text">Amazon Pay</div>
  <button type="button" class="btn btn-primary">Pay &amp; Book</button>
  <button type="button" class="btn">Make Payment</button>
  <button type="button" class="btn">Cancel</button>
</app-payment>
</app-root>`;
}

/** Live-like payment page: category tiles WITHOUT the .bank-type class (found by their text). */
export const LIVE_PAYMENT_TILES = [
  'BHIM/ UPI/ USSD',
  'Net Banking',
  'Multiple Payment Service',
  'Payment Gateway / Credit Card / Debit Card',
  'Wallets / Cash Card',
  'International Cards',
];

export function livePaymentPage(): string {
  const tiles = LIVE_PAYMENT_TILES.map(
    (t) => `<div class="col-pad border-all" data-tile><span class="col-xs-12">${t}</span></div>`,
  ).join('\n    ');
  return `
<app-root>${HEADER_LOGGED_IN}<router-outlet></router-outlet>
<app-payment-options><div class="col-xs-12" id="pay-type">
    ${tiles}
</div></app-payment-options>
<app-payment>
  <div class="bank-text">Paytm</div>
  <div class="bank-text">PhonePe</div>
  <div class="bank-text">State Bank of India</div>
  <button type="button" class="btn btn-primary">Pay &amp; Book</button>
  <button type="button" class="btn">Make Payment</button>
</app-payment>
</app-root>`;
}

/** The live NGET payment categories (user's "Copy page structure", /nget/payment/bkgPaymentOptions). */
export const LIVE_PAY_CATEGORIES = [
  'IRCTC iPay (Credit Card/Debit Card/UPI)',
  'Multiple Payment Service',
  'BHIM/ UPI/ USSD',
] as const;
export type LivePayCategory = (typeof LIVE_PAY_CATEGORIES)[number];
/** The payment options each category lists in app-bank (rendered by tests/fixtures/fake-payment.ts). */
export const LIVE_PAY_OPTIONS: Record<LivePayCategory, string[]> = {
  'IRCTC iPay (Credit Card/Debit Card/UPI)': ['IRCTC iPay'],
  'Multiple Payment Service': ['State Bank of India', 'HDFC Bank', 'ICICI Bank'],
  'BHIM/ UPI/ USSD': ['Paytm UPI', 'Amazon Pay'],
};

/**
 * The LIVE payment page structure, copied exactly (ids, classes, texts). The option list inside
 * app-bank #bank-type is empty here: NGET renders it with DOM APIs (table > tr > span > td, which an HTML
 * parser would rearrange), so tests/fixtures/fake-payment.ts renders it for the active category.
 */
export function liveBankPaymentPage(opts: { active?: LivePayCategory | null } = {}): string {
  const active = opts.active === undefined ? 'BHIM/ UPI/ USSD' : opts.active;
  const cats = LIVE_PAY_CATEGORIES.map(
    (c) =>
      `<div class="bank-type col-xs-12${c === active ? ' bank-type-active' : ''}"><span class="col-pad">${c}</span></div>`,
  ).join('\n          ');
  return `
<app-root>${HEADER_LOGGED_IN}<router-outlet></router-outlet>
<app-payment-options>
  <div class="col-xs-12">
    <app-payment>
      <form>
        <div id="pay-type" class="no-pad col-sm-3 col-xs-12">
          <span>
          ${cats}
          </span>
        </div>
        <div class="col-pad col-sm-9 bank-box">
          <app-bank>
            <div id="bank-type" class="no-pad col-xs-12"></div>
          </app-bank>
        </div>
      </form>
      <div class="row body_div text-center">
        <button type="button" class="btnDefault">Back</button>
        <button type="button" class="btn btn-primary hidden-xs">Pay &amp; Book</button>
      </div>
    </app-payment>
  </div>
</app-payment-options>
</app-root>`;
}

export function confirmationPage(pnr = '4521837690'): string {
  return `
<app-root>${HEADER_LOGGED_IN}<router-outlet></router-outlet>
<app-booking-confirm>
  <div class="confirm"><span class="pnr-label">PNR No: ${pnr}</span></div>
  <button type="button">Print ERS</button>
  <button type="button">OK</button>
</app-booking-confirm>
</app-root>`;
}

/** Pop-up fixtures for the pop-up dismisser (informational vs decision vs form). */
export type PopupFixture =
  'info' | 'ad' | 'chat' | 'yesno' | 'proceed' | 'fare' | 'session' | 'logout' | 'nearby';

function primeDialog(id: string, title: string, message: string, buttons: string[], role = 'dialog'): string {
  const btns = buttons
    .map((b) => `<button type="button" class="btn btn-primary" data-closes>${b}</button>`)
    .join('');
  return `
<p-dialog data-fx-dialog="${id}"><div class="p-dialog p-component" role="${role}" aria-modal="true">
  <div class="p-dialog-header"><span class="p-dialog-title">${title}</span>
    <button type="button" class="p-dialog-header-icon p-dialog-header-close p-link" aria-label="Close" data-closes><span class="pi pi-times"></span></button>
  </div>
  <div class="p-dialog-content"><p>${message}</p></div>
  <div class="p-dialog-footer">${btns}</div>
</div></p-dialog>`;
}

export function popupFixture(kind: PopupFixture, id: string = kind): string {
  switch (kind) {
    case 'info':
      return primeDialog(
        id,
        'Alert',
        'Online services will be unavailable from 23:45 to 00:20 for maintenance.',
        ['OK'],
      );
    case 'ad':
      return `
<div id="ad-banner-overlay" class="ad-popup" data-fx-dialog="${id}" style="position:fixed;top:20px;left:20px;z-index:1000">
  <a href="https://ads.example.invalid/offer"><img alt="Holiday offer" src="data:image/png;base64,AAAA"></a>
  <span class="close-btn" role="button" data-closes>×</span>
</div>`;
    case 'chat':
      return `
<div id="disha-chatbot-launcher" class="chatbot-popup" data-fx-dialog="${id}" style="position:fixed;bottom:10px;right:10px">
  <p>Hi! I am AskDISHA 2.0. How can I help you today?</p>
  <button type="button" class="chat-close" aria-label="Close chat" data-closes></button>
</div>`;
    case 'yesno':
      return `
<p-confirmdialog data-fx-dialog="${id}"><div class="p-dialog p-confirm-dialog p-component" role="alertdialog">
  <div class="p-dialog-content"><span class="p-confirm-dialog-message">Do you want to continue with the selected train?</span></div>
  <div class="p-dialog-footer">
    <button type="button" class="p-confirm-dialog-accept" data-closes>Yes</button>
    <button type="button" class="p-confirm-dialog-reject" data-closes>No</button>
  </div>
</div></p-confirmdialog>`;
    case 'proceed':
      return primeDialog(id, 'Confirmation', 'Proceed to booking?', ['OK', 'Cancel']);
    case 'fare':
      return primeDialog(id, 'Alert', 'The fare has changed. New fare: ₹1,245.', ['OK']);
    case 'session':
      return primeDialog(id, 'Alert', 'Your session has expired. Please login again.', ['OK']);
    case 'logout':
      return primeDialog(id, 'Logout', 'Are you sure?', ['OK']);
    case 'nearby':
      return primeDialog(id, 'Alert', 'Trains are available from a nearby station. Change station?', [
        'Got it',
      ]);
  }
}

/**
 * The LIVE language pop-up on /nget/train-search (sanitized "Copy page structure"): a PrimeNG p-dialog
 * appended to <body>, a form whose two type=submit buttons pick the site language.
 */
export function languageDialog(id = 'language', name = 'Ravi'): string {
  return `
<p-dialog data-fx-dialog="${id}"><div class="custom-blur-mask ui-dialog-mask ui-widget-overlay"><div class="ui-dialog ui-widget ui-widget-content" role="dialog">
  <div class="ui-dialog-titlebar"><span id="ui-dialog-1-label" class="ui-dialog-title">Alert</span></div>
  <div class="ui-dialog-content"><div class="pnr-detail test-center"><form>
    <div class="form-group row pan-boder">
      <div class="col-xs-12 text-center"><div id="undefined">
        <h1>आईआरसीटीसी में आपका स्वागत है</h1>
        <h1>Welcome ${name}</h1>
        <p>कृपया अपनी पसंदीदा भाषा का चयन करें</p>
        <p>Please select your preferred language.</p>
      </div></div>
      <div class="text-center col-xs-12">
        <button class="btn btn-primary" type="submit" data-closes>हिंदी</button>
        <button class="btn btn-primary" type="submit" data-closes>English</button>
      </div>
    </div>
  </form></div></div>
</div></div></p-dialog>`;
}

export const STATION_CHANGE_MESSAGE =
  'You searched trains from BKN (BIKANER) to SBC but booking from BKN to YPR. Do you want to continue with it?. Do you want to continue with the same?';

/**
 * The LIVE station-change confirmation on /nget/booking/train-list (shown after the user presses Book
 * Now): PrimeNG p-confirmdialog with a titlebar ×, the message, and accept "Yes" / reject "No" buttons.
 * `hidden`: rendered with display:none (the page shows it later, e.g. after Book Now).
 */
export function stationChangeDialog(
  id = 'station',
  message = STATION_CHANGE_MESSAGE,
  o: { hidden?: boolean } = {},
): string {
  return `
<p-confirmdialog data-fx-dialog="${id}"${o.hidden ? ' style="display:none"' : ''}><div class="ui-widget-overlay ui-dialog-mask ui-dialog-visible"><div class="ui-dialog ui-confirmdialog ui-widget">
  <div class="ui-dialog-titlebar"><span class="ui-dialog-title">Confirmation</span><a class="ui-dialog-titlebar-close" role="button" data-closes><span class="pi pi-times"></span></a></div>
  <div class="ui-dialog-content"><span class="ui-confirmdialog-message">${message}</span></div>
  <div class="ui-dialog-footer">
    <button type="button" class="ui-confirmdialog-acceptbutton ui-button" data-closes><span class="ui-button-text">Yes</span></button>
    <button type="button" class="ui-confirmdialog-rejectbutton ui-button" data-closes><span class="ui-button-text">No</span></button>
  </div>
</div></div></p-confirmdialog>`;
}

/**
 * Train list with Book Now enabled on every row and the (hidden) station-change confirmation inside
 * app-train-list; the shim shows it ~50 ms after a Book Now click ([data-fx-on-book-now]).
 */
export function stationChangeTrainListPage(): string {
  return trainListPage({ availability: '3A', selected: '3A', avl: { selectedDate: 'Sun, 20 Dec' } }).replace(
    '</app-train-list>',
    `${stationChangeDialog('station', STATION_CHANGE_MESSAGE, { hidden: true }).replace('<p-confirmdialog ', '<p-confirmdialog data-fx-on-book-now ')}</app-train-list>`,
  );
}

/** A plain (not fillable) NGET page showing an informational alert and a Yes/No confirm dialog. */
export function popupsPage(): string {
  return `
<app-root ng-version="14.2.0">${HEADER}
<router-outlet></router-outlet>
<app-home><h1>Welcome to IRCTC</h1></app-home>
</app-root>${popupFixture('info')}${popupFixture('yesno')}`;
}

export const ALL_FIXTURES: Record<string, string> = {
  loginOverSearch: searchPage({ loginVisible: true }),
  search: searchPage(),
  searchPicker: searchPage({ calendarMode: 'picker' }),
  trainList: trainListPage(),
  trainListAvailability: trainListPage({ availability: '3A', selected: '3A' }),
  passenger: passengerPage({ rows: 2, tatkal: true, infantSection: true, emailField: true }),
  review: reviewPage(),
  passengerLive: livePassengerPage({ rows: 1 }),
  payment: paymentPage(),
  paymentLive: livePaymentPage(),
  paymentLiveBank: liveBankPaymentPage(),
  confirmation: confirmationPage(),
};

export function mount(html: string, path = '/nget/train-search'): void {
  window.history.replaceState({}, '', path);
  document.documentElement.setAttribute('lang', 'en');
  document.body.innerHTML = html;
}
