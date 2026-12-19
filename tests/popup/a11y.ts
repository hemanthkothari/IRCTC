/** Minimal accessible-name computation for form controls (enough for smoke tests). */
export function accessibleName(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by)
    return by
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
  const id = el.getAttribute('id');
  if (id) {
    const lab = Array.from(document.querySelectorAll('label')).find((l) => l.htmlFor === id);
    if (lab?.textContent?.trim()) return lab.textContent.trim();
  }
  const wrap = el.closest('label');
  if (wrap?.textContent?.trim()) return wrap.textContent.trim();
  return '';
}

export function formControls(root: ParentNode = document): Element[] {
  return Array.from(root.querySelectorAll('input:not([type="hidden"]), select, textarea'));
}

/**
 * The ONLY password-labelled / password-type inputs allowed in the popup: the IRCTC password (Settings →
 * Defaults, and the optional per-profile field). There is no passphrase input anywhere (no unlock, no
 * encrypted-backup import).
 */
export const ALLOWED_PASSWORD_FIELDS = /^IRCTC password( \(optional\))?$/;

/** Assert: every control is named, no role=application, no password/passphrase input except the allowed ones. */
export function assertA11y(root: ParentNode = document) {
  const problems: string[] = [];
  for (const el of formControls(root)) {
    const name = accessibleName(el);
    if (!name) problems.push(`unnamed control: ${el.outerHTML.slice(0, 120)}`);
    if (/password/i.test(name) && !ALLOWED_PASSWORD_FIELDS.test(name))
      problems.push(`control named like a password: "${name}"`);
    const secret = el instanceof HTMLInputElement && el.type === 'password';
    if (secret && !ALLOWED_PASSWORD_FIELDS.test(name)) problems.push(`unexpected password input: "${name}"`);
    if (/passphrase/i.test(name)) problems.push(`passphrase control: "${name}"`);
  }
  if (root.querySelector('[role="application"]')) problems.push('role="application" present');
  return problems;
}
