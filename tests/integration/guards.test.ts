// Grep-style guard rails for the co-pilot constraints (complements ESLint).
import { describe, it, expect } from 'vitest';
// Sources are loaded as raw text through Vite (no Node typings needed).
const RAW = {
  ...import.meta.glob('../../src/content/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../../src/autofill/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../../src/notifications/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
} as Record<string, string>;
const SOURCES = Object.keys(RAW);
const readFileSync = (f: string, _enc: 'utf8') => RAW[f];
const relative = (_root: string, f: string) => f.replace('../../', '');
const ROOT = '';
const join = (...p: string[]) => p.join('/');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('co-pilot guard rails', () => {
  it('found sources', () => {
    expect(SOURCES.length).toBeGreaterThan(10);
  });
  it('no .click() outside src/autofill/safe-click.ts', () => {
    const hits = SOURCES.filter((f) => !f.endsWith(join('autofill', 'safe-click.ts')))
      .filter((f) => /\.click\(\s*\)/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('no Math.random, no navigation, no synthetic pointer coordinates or keystroke typing', () => {
    const banned: Array<[string, RegExp]> = [
      ['Math.random', /Math\.random/],
      [
        'location assignment',
        /location(\.href)?\s*=[^=]|location\.(assign|replace)\(|history\.(push|replace)State\(/,
      ],
      ['pointer coordinates', /new (Mouse|Pointer)Event\(|clientX|screenX/],
      ['keystroke typing / synthetic key events', /keypress|keyup|keyCode|new KeyboardEvent\(/],
      ['captcha write', /captcha[^\n]*\.value\s*=/i],
      // The vault password is written ONLY through the plan → executor → text adapter path.
      ['direct password write', /type="password"[^\n]*value|password[^\n]*setTextValue/i],
    ];
    for (const f of SOURCES) {
      const src = strip(readFileSync(f, 'utf8'));
      for (const [name, re] of banned) expect(re.test(src), `${name} in ${relative(ROOT, f)}`).toBe(false);
    }
  });
  it('the FillData password is read only by the login plan', () => {
    const hits = SOURCES.filter((f) => /\bdata\.password\b/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(hits).toEqual(['src/autofill/plans/login.ts']);
  });
  it('focus helpers only focus: no clicks, no submits in next-step / train highlighter', () => {
    for (const f of SOURCES.filter((x) => /next-step\.ts$|train-highlighter\.ts$/.test(x))) {
      const src = strip(readFileSync(f, 'utf8'));
      expect(/safeClick|\.click\(|\.submit\(|requestSubmit|dispatchEvent/.test(src), relative(ROOT, f)).toBe(
        false,
      );
    }
  });
  it("the 'class-tile' click is made only by class-select.ts, once, and never on Book Now", () => {
    const users = SOURCES.filter((f) => /['"]class-tile['"]/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(users).toEqual(['src/autofill/safe-click.ts', 'src/content/class-select.ts']);
    const src = strip(readFileSync('../../src/content/class-select.ts', 'utf8'));
    expect(src.match(/safeClick\(/g)).toHaveLength(1);
    expect(
      /bookNow[^\n]*(safeClick|\.click|dispatchEvent)|dispatchEvent|setTimeout|setInterval/.test(src),
    ).toBe(false);
    // the bootstrap only reaches the click through class-select
    const boot = strip(readFileSync('../../src/content/bootstrap.ts', 'utf8'));
    expect(/safeClick/.test(boot)).toBe(false);
  });
  it("the 'date-cell' click is made only by date-select.ts, once, and never on Book Now", () => {
    const users = SOURCES.filter((f) => /['"]date-cell['"]/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(users).toEqual(['src/autofill/safe-click.ts', 'src/content/date-select.ts']);
    const src = strip(readFileSync('../../src/content/date-select.ts', 'utf8'));
    expect(src.match(/safeClick\(/g)).toHaveLength(1);
    expect(
      /bookNow[^\n]*(safeClick|\.click|dispatchEvent)|dispatchEvent|setTimeout|setInterval|\.focus\(/.test(
        src,
      ),
    ).toBe(false);
  });
  it("the 'dismiss-popup' click is made only by popup-dismisser.ts, once, never on decision dialogs", () => {
    const users = SOURCES.filter((f) => /['"]dismiss-popup['"]/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(users).toEqual(['src/autofill/safe-click.ts', 'src/content/popup-dismisser.ts']);
    const src = strip(readFileSync('../../src/content/popup-dismisser.ts', 'utf8'));
    expect(src.match(/safeClick\(/g)).toHaveLength(1);
    expect(/dispatchEvent|\.submit\(|requestSubmit|setInterval/.test(src)).toBe(false);
    // the selector module only classifies
    const sel = strip(readFileSync('../../src/autofill/selectors/popups.ts', 'utf8'));
    expect(/safeClick|\.click\(|\.focus\(|dispatchEvent/.test(sel)).toBe(false);
  });
  it.each(['language-choice', 'accept-station-change'])(
    "the '%s' click is made only by popup-dismisser.ts (one click site), never Book Now / No",
    (purpose) => {
      const re = new RegExp(`['"]${purpose}['"]`);
      const users = SOURCES.filter((f) => re.test(strip(readFileSync(f, 'utf8'))))
        .map((f) => relative(ROOT, f))
        .sort();
      expect(users).toEqual(['src/autofill/safe-click.ts', 'src/content/popup-dismisser.ts']);
      const src = strip(readFileSync('../../src/content/popup-dismisser.ts', 'utf8'));
      expect(src.match(/safeClick\(/g)).toHaveLength(1);
      expect(/rejectbutton|CONFIRM_REJECT|bookNow[^\n]*safeClick/i.test(src)).toBe(false);
    },
  );
  it("the 'payment-option' click is made only by payment-select.ts, once, never on Pay & Book / Back", () => {
    const users = SOURCES.filter((f) => /['"]payment-option['"]/.test(strip(readFileSync(f, 'utf8'))))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(users).toEqual(['src/autofill/safe-click.ts', 'src/content/payment-select.ts']);
    const src = strip(readFileSync('../../src/content/payment-select.ts', 'utf8'));
    expect(src.match(/safeClick\(/g)).toHaveLength(1);
    expect(
      /(payAndBook|PayAndBook)[^\n]*(safeClick|\.click|dispatchEvent)|dispatchEvent|\.submit\(|requestSubmit|setTimeout|setInterval|\.focus\(/.test(
        src,
      ),
    ).toBe(false);
    // the safeClick rule refuses "Pay & Book" and "Back" by text
    const sc = strip(readFileSync('../../src/autofill/safe-click.ts', 'utf8'));
    expect(/PAYMENT_OPTION_DENYLIST\s*=[\s\S]*pay\\s\*\(&\|and\)\\s\*book[\s\S]*\\bback\\b/.test(sc)).toBe(
      true,
    );
  });
  it('no console logging (PII) and no tab-lock remnants', () => {
    for (const f of SOURCES) {
      const src = strip(readFileSync(f, 'utf8'));
      expect(/console\.(log|info|debug|warn)\(/.test(src), relative(ROOT, f)).toBe(false);
      expect(/BroadcastChannel|beforeunload|tab-lock/.test(src), relative(ROOT, f)).toBe(false);
    }
  });
});
