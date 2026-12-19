# IRCTC Booking Assistant

Chrome/Edge (Manifest V3) extension that helps fill IRCTC NGET booking forms
(login username, journey search, passengers, contact, payment preference) from saved profiles.

## Build

```bash
npm install
npm run build
npm test
```

Load unpacked: `chrome://extensions` → Developer mode → **Load unpacked** → select this folder
(after `npm run build` creates `dist/`).

Specs live in `.kiro/specs/irctc-booking-extension/`.
