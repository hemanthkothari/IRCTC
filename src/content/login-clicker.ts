/**
 * Finds and clicks the IRCTC login/sign-in button.
 * Searches by text content since IRCTC doesn't use consistent selectors.
 */
export function clickLoginButton(doc: Document): boolean {
  // First try: find button with "SIGN IN" or "Login" text
  const allButtons = doc.querySelectorAll<HTMLElement>('button, a.ui-button, input[type="submit"]');
  for (const btn of Array.from(allButtons)) {
    const text = (btn.textContent ?? '').trim().toUpperCase();
    if (text === 'SIGN IN' || text === 'LOGIN' || text === 'LOG IN' || text.includes('SIGN IN')) {
      btn.click();
      return true;
    }
  }
  // Fallback: button inside a login form
  const loginForm = doc.querySelector('form[id*="login"], .login-form, app-login form');
  if (loginForm) {
    const submitBtn = loginForm.querySelector<HTMLElement>('button[type="submit"], button');
    if (submitBtn) {
      submitBtn.click();
      return true;
    }
  }
  return false;
}
