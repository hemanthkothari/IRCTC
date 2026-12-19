# IRCTC Booking Co-pilot

A Chrome (Manifest V3) extension that fills IRCTC NGET booking forms from your saved profiles:
journey search, passengers, contact details and payment preference. You click IRCTC's own buttons. The
extension fills the fields.

## Co-pilot principles

- **You stay in control.** Fields are filled only when you click **Fill this page** in the popup or press
  **Alt+Shift+F**, or automatically when a page opens: per-page "fill on load" toggles (sign-in username,
  train search, passenger details) are **on by default** and can be turned off in Settings → Filling. Fill on
  load only fills fields; it never presses a button. You can undo a fill.
- **It never clicks Sign In, Search, Book Now, Continue or Pay & Book** (or Refresh, or any date cell other than your
  journey date on your preferred train), never confirms or answers dialogs (it only closes information pop-ups, and
  answers two IRCTC questions only because a setting says so — see below), never navigates or redirects, and never types into
  captchas. You solve the captcha and press every commit button yourself.
- **On the train list it selects your saved class and your journey date on your preferred train; you press Book
  Now.** With "highlight preferred trains" on and a saved class, the co-pilot clicks that class tile (for example
  "AC 3 Tier (3A)") on the first preferred train shown. When availability appears it clicks the availability cell
  for your journey date in that same row (for example "Sun, 20 Dec · AVAILABLE-0023"). The journey date is read
  from the train-list header ("Sat, 20 Dec", "20 Dec 2026", "20-12-2026", "20/12/2026"…), else the search form's
  date, else the date saved in your profile. Each is one click per page visit, plus at most one more when you use
  "Jump to preferred train"; neither is a booking. It never clicks another row, another class, another date,
  Refresh or Book Now. It does not click the date when the date is unknown ("Pick your date, then press Book
  Now."), when that date says REGRET / NOT AVAILABLE / TRAIN DEPARTED ("No seats on 20 Dec in 3A — choose another
  class or train."), when it is already selected, or when you already picked a class or date in that row.
- **It closes information pop-ups; it never answers confirmation dialogs.** With Settings → Filling → "Close
  information pop-ups automatically (never answers Yes/No or confirm dialogs)" on (the default), an IRCTC pop-up
  whose only buttons are close buttons (×, OK, Close, Got it, Dismiss, Understood) and whose text asks nothing (no
  yes / no / proceed / confirm / book / pay / fare / cancel / logout / change station / refund / OTP, no "Are you
  sure…") is closed with one click — likewise an ad or AskDISHA chat overlay's ×. Anything that asks you to choose
  (Yes/No, OK/Cancel, "Proceed to booking?", a fare change, logout) is never clicked: you see "IRCTC is asking you
  to confirm — please choose." and the keyboard focus moves to its first button. The login dialog (and any pop-up
  with a field or captcha) is never touched; a "session expired" pop-up stays for you ("Your IRCTC session expired
  — please log in again."). At most one click per pop-up and five per minute; after that it stops ("Too many
  pop-ups — handle them yourself") until the next page.
- **Two IRCTC questions are answered only when a setting says so.**
  - _Language pop-up_ ("Please select your preferred language", buttons हिंदी / English): Settings → Filling →
    "IRCTC language pop-up" is **English** by default, so the co-pilot presses English once ("Chose English on
    IRCTC's language pop-up."). Choose हिंदी to press हिंदी, or **Ask me** to leave it to you. Only a pop-up with that
    wording and exactly those two buttons qualifies; its buttons submit only the language-preference form.
  - _Booking to a different station_ ("You searched trains from BKN to SBC but booking from BKN to YPR… Do you want
    to continue…?", Yes / No): on by default. With Settings → Filling → "Accept 'booking to a different
    station' confirmation (only after you press Book Now)" on, the co-pilot presses **Yes** (never No)
    once, and only within 60 seconds of your own Book Now press on that tab ("Accepted booking to YPR instead of SBC
    (setting on)."). A confirm that mentions fare, payment, insurance, cancellation or logout, or any other Yes/No
    dialog, is always left to you; turn the switch off to always choose yourself. The debug log records only the
    station codes.
  - Both count towards the one-click-per-pop-up and five-per-minute limits. Book Now, Continue and Pay & Book are
    still never clicked.
- **Focus moves to the next button so you press Enter.** After a fill, the keyboard focus jumps to IRCTC's next
  control (outlined, never clicked): the captcha box or Sign In on the login page, Search on the search page,
  the captcha or Continue on the passenger page. On the train list your preferred train is scrolled into view,
  your class and journey date are selected and, once Book Now is enabled, it is outlined and focused ("Selected 3A on
  20 Dec for train 12954 (AVAILABLE-0023). Press Book Now."). If the class isn't offered on that train, nothing is
  clicked.
- **On the payment page it selects your payment category and payment option; you press Pay & Book.** The
  co-pilot clicks the category tile for your saved payment type or method ("BHIM/ UPI/ USSD", "IRCTC iPay (Credit
  Card/Debit Card/UPI)", "Multiple Payment Service"; skipped when it is already active), waits up to 3 s for its
  option list, then clicks your saved **payment option** (Settings → Defaults or the profile → "Payment option",
  e.g. "Paytm UPI", "Amazon Pay", "SBI"). One option click per page visit; none when no option is saved (the
  first option is focused: "Pick a payment option, then press Pay & Book."), when it is already selected, or when
  you already picked one. Then "Pay & Book" is outlined and focused ("Selected BHIM/UPI → Paytm UPI. Press Pay &
  Book, then approve in your UPI app."). It never clicks Pay & Book, Back or anything else on that page.
- **Tatkal readiness checklist.** The Tatkal tab checks the active profile (Tatkal quota, ID proofs, payment,
  username), the clock sync, whether an IRCTC tab is open and — automatically, from the IRCTC page header —
  whether you are **signed in to IRCTC** (✓ when any open IRCTC tab shows Logout / My Account / "Welcome <name>";
  "Log in on IRCTC first (we fill your username and password)" otherwise). Only the signed-in flag per tab is kept,
  in session memory. "Aadhaar-authenticated account" and "OTP phone at hand" are ticked by you; the Home Tatkal strip
  counts the automatic items.
- **No anti-bot evasion.** It does not use random delays, simulated keystrokes or synthetic mouse movement.
  It only waits until the page is ready.
- **The login pop-up is filled whenever it opens.** IRCTC often opens its login pop-up later, over the page you
  are on (e.g. the train list), without changing the page. With Settings → Filling → fill on load for the login
  page on (the default), each time that pop-up appears the co-pilot fills your username and saved password once,
  then focuses the captcha box (if one shows up within 2 seconds) or SIGN IN. It never clicks SIGN IN, REGISTER,
  AGENT LOGIN, FORGOT ACCOUNT DETAILS, the × icon or the "Login with OTP" box, and never overwrites what you typed
  yourself. If the co-pilot is not set up or has no active profile you get the usual in-page message. While the pop-up
  is open the train list waits (no class or date is clicked behind it); once you have signed in and the pop-up
  closes, your class and journey date are selected — still at most once each per visit — and Book Now is focused.
- **Your IRCTC password is stored with your other saved details** and filled on the IRCTC login page; you still
  solve the captcha and click Sign In. It is never written to settings, the page status or the diagnostics log.
  **It is included in backup files** (see below). Set it in Settings → Defaults, or per profile. Passwords saved
  by v1 versions are purged during migration, never imported.
- **Your data is stored on this device in Chrome's extension storage. It is not encrypted; anyone using this
  Chrome profile can open the extension and see saved details.** Profiles, passengers, username, IRCTC password,
  mobile number, email and payment preferences are one plain JSON record (`chrome.storage.local` key `data`,
  `{ v: 4, data }`). There is no passphrase and no lock: setup is just "Get started" and the popup always opens
  straight to Home.

## Settings

- **Filling** — fill on page load per page, preview, preferred-train highlight, pop-ups, language, station change.
- **Defaults** — IRCTC username and password, mobile, email, payment.
- **Alerts** — captcha alert (and sound), browser notifications.
- **Backup** — export / import plain JSON backups.
- **Diagnostics** — debug log (view, refresh, clear, **Download log** / **Download JSON**), field check and
  "Copy page structure".
- **About**, **Danger zone** (delete all data).

There is no Security section: no passphrase, no lock, no auto-lock.

## Install (from source)

Requires Node.js 20.19 or later.

```bash
npm ci
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the
**`dist/`** folder. Do not select the repository root.

## Keyboard shortcuts

| Shortcut      | Action                      |
| ------------- | --------------------------- |
| `Alt+Shift+F` | Fill the current IRCTC page |
| `Alt+Shift+Z` | Undo the last fill          |
| `Alt+Shift+I` | Open the co-pilot popup     |

You can change these at `chrome://extensions/shortcuts`.

## Development scripts

| Script                  | What it does                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `npm run build`         | Production build into `dist/` (minified), then verifies `dist/`                      |
| `npm run build:dev`     | Development build with sourcemaps, unminified                                        |
| `npm run typecheck`     | `tsc` on `src/` (`tsconfig.json`), then src + tests + configs (`tsconfig.test.json`) |
| `npm run lint`          | ESLint (typescript-eslint + co-pilot guard rules); `lint:fix` to autofix             |
| `npm run format`        | Prettier write; `format:check` to check only                                         |
| `npm test`              | Vitest (jsdom), single run; `test:watch` for watch mode                              |
| `npm run test:coverage` | Vitest with V8 coverage (`coverage/`)                                                |
| `npm run package`       | Zips `dist/` into `irctc-copilot-<version>.zip`                                      |
| `npm run ci`            | typecheck, lint, test and build                                                      |
| `npm run icons`         | Regenerates `icons/*.png` (dependency-free rasteriser)                               |

`scripts/build.mjs` runs three sequential Vite builds after cleaning `dist/` once:

1. the popup (`popup.html` → hashed `assets/`);
2. the content script (a single IIFE plus CSS);
3. the service worker (a single IIFE, classic worker).

It then writes `dist/manifest.json`, with the version taken from `package.json`, copies the icons, and runs
`scripts/verify-dist.mjs`.

## Project layout

```
manifest.json          MV3 manifest template (paths relative to dist/; version stamped at build)
popup.html             Popup entry (mounts into <div id="app">)
icons/                 16/32/48/128 PNG icons (generated by scripts/generate-icons.mjs)
scripts/               build, verify-dist, package, generate-icons
src/types/             Shared data model and message contracts
src/background/        Service worker: message router, settings, commands, alarms, Tatkal clock sync
src/vault/             Saved data store (plain JSON `data`, verified writes, one-time legacy conversion)
src/crypto/            AES-GCM decrypt only: converts an older unprotected vault once
src/storage/, src/profiles/, src/migration/, src/logging/, src/tatkal/
src/content/, src/autofill/  Page detection, fill plans, executor, control adapters, overlays
src/popup/             Preact popup UI
tests/                 Vitest unit, property and integration tests
dist/                  Build output: load this folder in Chrome
```

## Troubleshooting

- **A field shows "not found" or a fill step fails on the real IRCTC site:** open that IRCTC page, then the
  co-pilot popup → Settings → Diagnostics. **Check this page** lists every field and how it was found
  (`formcontrolname`, `id`, `aria`, `label`, `labelText` = found by the text next to it, `css`). Press
  **Copy page structure** on that page and send the copied text to your developer. It is an outline of the
  page's form only (tags, ids, classes, `formcontrolname`, labels and short static texts); it never contains
  what you typed, and saved names, mobile numbers, emails and any run of 4 or more digits are replaced with
  `[REDACTED]`. A second section, `# overlays (appended to body)`, lists the pop-ups, dialogs, suggestion
  lists (item count + the first 5 station names), toasts and fixed ad / chat layers that IRCTC places outside
  the form.
- **Send the debug log to your developer:** Settings → Diagnostics → **Download log**, then click
  **Save irctc-copilot-log-YYYY-MM-DD-HHmm.txt**. The text file starts with the extension version, the Chrome
  version and your on/off settings, then lists each fill (newest first) with its time, page, outcome and the
  per-field lines with reason codes — exactly what the viewer shows, personal details replaced with
  `[REDACTED]`. **Download JSON** saves the same content as JSON. Both are disabled while the log is empty.
- **Why a field was not filled:** the debug log (Settings → Diagnostics) shows each fill as one summary line
  plus one line per field that was skipped or failed, with a reason code, e.g.
  `search.to (To station): failed — noPanel: wanted YPR` or `noMatch: wanted YPR, 8 suggestions`. Codes:
  `notFound`, `same`, `nonEmpty`, `userEdited`, `unsupported`, `noPanel` (the suggestion list / picker did
  not open), `noMatch` (no option matched), `verifyFailed` (the page did not keep the value), `timeout`,
  `aborted`, `refused` (blocked by the safety check), `unverified`. Lines contain only field keys, station
  codes and counts — never names, ID numbers, mobile numbers, emails or passwords. Each pop-up the co-pilot
  sees is logged once with its kind, button labels and why it was or wasn't closed (`informational`,
  `decision`, `form`, `session`, `settingOff`, `budget`).
- **"Add passenger rows: not filled — the page took too long (only 1 of 2 rows)":** the "+ Add Passenger" link was not found
  or not clickable. Copy the page structure as above so the link's markup can be checked.
- **Payment mode / category not selected:** the option is chosen by its visible text (your profile's payment
  type first, else its payment method). The payment option ("Paytm UPI") is matched by name, case-insensitively,
  with common short forms (PAYTM, GPAY, SBI, HDFC…); if yours isn't listed you see "“…” isn't listed under
  BHIM/UPI. Pick a payment option, then press Pay & Book." and nothing is clicked.

## Privacy

- Data stays on your device in `chrome.storage`. Nothing is sent to any server operated by this project.
- The extension only runs on `https://www.irctc.co.in/nget/*`. Its only permissions are `storage`, `alarms`
  and `notifications`.
- The only network request it makes itself is an on-demand `HEAD` request to IRCTC, used to read the server
  clock for Tatkal timing.
- **Backups are plain JSON files containing your IRCTC password, profiles and ID numbers.**
  Settings → Backup → **Export backup** saves a readable `irctc-copilot-backup-YYYY-MM-DD.json` (profiles,
  passengers with their ID numbers, contact details, the saved IRCTC password, defaults and settings) without
  asking for a passphrase. Anyone with the file can read it and log in to your IRCTC account, so keep it private
  and don't upload it to shared folders. Import accepts these files with no passphrase: **Replace** restores the
  file's IRCTC password (and everything else); **Merge** takes the file's password only where it is non-empty and
  otherwise keeps the one already saved. Older encrypted backups from earlier versions are **not** accepted
  ("Old encrypted backups are no longer supported — please start fresh.").
- The diagnostics log is **on by default** (Settings → Diagnostics to turn it off or clear it). It redacts
  personal data and is kept locally; it is never sent anywhere.
- **Not encrypted, no passphrase, no lock:** anyone with access to this Chrome profile — or any code running in
  the extension's context — can read your saved data, including a saved IRCTC password. Use a separate Chrome
  profile (or OS account) if others share this one.
- **Upgrading from an older version:** data from a version **without** a passphrase is converted automatically
  and losslessly to the plain format on first start. Data from a version that used a passphrase (and v1
  encrypted profiles) can no longer be opened: it is deleted on first start and the popup says "Data saved by an
  older protected version was removed. Please set up your profiles again." v1 plaintext profiles are still
  imported (without their passwords).
- The fill engine never sends synthetic key events. Open PrimeNG dropdown panels it opened are closed by a
  second click on the same dropdown's own trigger (through the same click guard as every other click).

## Disclaimer

This project is not affiliated with, endorsed by or connected to IRCTC or Indian Railways. It is a form-filling
aid. Use it in line with the IRCTC terms of use. You are responsible for every booking you make.
