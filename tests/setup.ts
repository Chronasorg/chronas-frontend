/**
 * Vitest Test Setup
 *
 * This file is run before each test file.
 * It sets up the testing environment with necessary configurations.
 */

import '@testing-library/jest-dom/vitest';

// Mock environment variables for tests
// These are required by the env config and API client
process.env['VITE_API_BASE_URL'] = 'http://localhost:3000';
process.env['VITE_ENVIRONMENT'] = 'development';

// The app starts in the browser's language (src/i18n/i18n.ts). Tests expect
// English, whatever the language of the machine or of a future test environment.
Object.defineProperty(window.navigator, 'languages', {
  value: ['en-US', 'en'],
  configurable: true,
});
Object.defineProperty(window.navigator, 'language', {
  value: 'en-US',
  configurable: true,
});

// Mock localStorage for tests
const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string): string | null => {
      return store[key] ?? null;
    },
    setItem: (key: string, value: string): void => {
      store[key] = value;
    },
    removeItem: (key: string): void => {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete store[key];
    },
    clear: (): void => {
      store = {};
    },
    get length(): number {
      return Object.keys(store).length;
    },
    key: (index: number): string | null => {
      const keys = Object.keys(store);
      return keys[index] ?? null;
    },
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

// The UI texts are in the language files (src/i18n/locales/). Without an
// i18next instance react-i18next returns the key instead of the text, so every
// test file gets the instance the app uses. Loaded here and not with an
// `import` at the top: i18n.ts reads the browser language and localStorage when
// it loads, and both are set above.
await import('../src/i18n/i18n');

// Mock atob and btoa for Node.js environment (jsdom)
if (typeof globalThis.atob === 'undefined') {
  globalThis.atob = (str: string): string => {
    return Buffer.from(str, 'base64').toString('binary');
  };
}

if (typeof globalThis.btoa === 'undefined') {
  globalThis.btoa = (str: string): string => {
    return Buffer.from(str, 'binary').toString('base64');
  };
}
