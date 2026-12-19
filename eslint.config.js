// ESLint flat config: typescript-eslint recommended (non type-checked, fast), browser + webextensions
// globals, Prettier compatibility, and co-pilot guard rails for the content script / autofill code.
import tseslint from 'typescript-eslint';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

const COPILOT = 'Co-pilot constraint: the extension must not';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', '*.zip', '.kiro/**'] },
  // @eslint/js is not installed (ESLint 10 no longer bundles it), so the key core rules are listed below.
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.webextensions },
    },
    rules: {
      'no-debugger': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-cond-assign': 'error',
      'no-fallthrough': 'error',
      'no-self-assign': 'error',
      'no-sparse-arrays': 'error',
      'no-useless-catch': 'error',
      'no-empty-pattern': 'error',
      'no-irregular-whitespace': 'error',
      'no-prototype-builtins': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': [
        'warn',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    // Co-pilot guard rails: no randomised timing (anti-bot evasion) and no navigation from page code.
    files: ['src/content/**/*.{ts,tsx}', 'src/autofill/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: `${COPILOT} use random jitter/timing. Use deterministic waits.`,
        },
        { object: 'location', property: 'assign', message: `${COPILOT} navigate the page.` },
        { object: 'location', property: 'replace', message: `${COPILOT} navigate the page.` },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "AssignmentExpression > MemberExpression.left[property.name='href'][object.name='location']",
          message: `${COPILOT} navigate the page (location.href = ...).`,
        },
        {
          selector:
            "AssignmentExpression > MemberExpression.left[property.name='href'][object.property.name='location']",
          message: `${COPILOT} navigate the page (window.location.href = ...).`,
        },
        {
          selector:
            "AssignmentExpression > MemberExpression.left[property.name='location'][object.name=/^(window|document|self|globalThis)$/]",
          message: `${COPILOT} navigate the page (window.location = ...).`,
        },
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  prettier,
);
