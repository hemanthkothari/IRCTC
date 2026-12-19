# End-to-end smoke test (built extension, real Chromium, local fixtures)

```bash
npm run build
node tests/e2e/smoke.mjs          # HEADED=1 node tests/e2e/smoke.mjs to watch
```

The script exits with code 1 if any check fails. It writes `~/.cache/irctc_e2e/evidence.json` and screenshots
to `~/.cache/irctc_e2e/shots/`. Set `IRCTC_E2E_DIR` to use a different scratch directory.

## What it does

- Copies `dist/` to `~/.cache/irctc_e2e/ext`, so Chrome never writes into `dist/`. It loads that copy with
  `--load-extension` into a fresh persistent profile, using Playwright's bundled Chromium (`channel: 'chromium'`).
  Branded Chrome ignores `--load-extension`.
- Blocks all network access. `context.route('**/*')` serves `https://www.irctc.co.in/nget/**` from
  `tests/fixtures/nget/pages.ts`. HEAD requests get a synthetic `Date` header set 90 s ahead of local time. Every
  other request is aborted. `--host-resolver-rules=MAP * ~NOTFOUND` also makes DNS fail for any request that escapes
  routing. Requests made by the service worker are routed too, and the run records them.
- Inlines `tests/e2e/shim-entry.ts`, bundled with esbuild, into every fixture page. It installs the PrimeNG
  behaviour shim (`tests/fixtures/fake-primeng.ts`). It also counts clicks on Search / Sign In / Book Now /
  Continue / Pay, blocks form submits, and runs a `requestAnimationFrame` heartbeat.
- Drives the real action popup. It opens the popup with `chrome.action.openPopup()` and controls it over the
  browser CDP session. A `popup.html` opened in a tab does not work, because the service worker rejects senders that
  have a `sender.tab` (`FORBIDDEN_SENDER`).
- Fills the search page with the popup's own "Fill journey → Apply" flow. The other pages are filled with
  `chrome.tabs.sendMessage` from the service worker, which is the same message the keyboard command sends.
- Reads the overlay, which sits in a closed shadow root, with CDP `DOM.getDocument({ pierce: true })`.

Scenarios: setup wizard (2 steps, no passphrase), defaults (including the IRCTC password typed into Settings → Defaults), second passenger,
data stored as plain JSON (`data` {v:4}, no `vault` envelope), no lock / no Unlock screen and no Settings → Security
section (popup reopens to Home), search fill (+ focus on Search), Diagnostics → Download log (file name and a fill
summary line, no personal data), passenger fill + undo (+ focus on Continue), login overlay (username +
saved password filled, focus on the captcha, Sign In not clicked), captcha + 3 s of DOM churn, the Tatkal countdown +
clock resync, the train list (preferred train highlighted, the 3A tile and the journey-date cell (20 Dec) each clicked
exactly once, other date cells 0, Book Now enabled, outlined and focused, Book Now / Refresh never clicked), and the
automatic "Signed in to IRCTC" Tatkal checklist item (✓ once a tab with a logged-in header is open, not ready
otherwise). The evidence file never contains the test password. The run also records console errors from the
service worker, popup and pages.

Requirements: Node 20.19 or later, plus Playwright with Chromium installed (`npx playwright install chromium`).
The script looks for Playwright in `PLAYWRIGHT_PATH`, then in the local `node_modules`, then in `~/.npm/_npx/*`.
