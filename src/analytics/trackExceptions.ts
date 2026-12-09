/**
 * Reports uncaught errors to Google Analytics as `exception` events (issue #83).
 *
 * Covers `window.onerror`, unhandled promise rejections and, from MapView, the
 * loss of the map's WebGL context. The description is the error's name and
 * message plus the file and line of our own bundle; no stack trace, no URL of
 * the page.
 */

import { trackEvent } from './trackEvent';

/** A page that keeps failing must not flood GA: this many reports per page load. */
export const MAX_EXCEPTIONS_PER_PAGE = 5;

const reported = new Set<string>();

/**
 * Sends one `exception` event. The same description is reported once per page
 * load, and at most MAX_EXCEPTIONS_PER_PAGE different ones.
 */
export function trackException(description: string, fatal = false): void {
  const text = description.trim() || 'unknown error';
  if (reported.has(text) || reported.size >= MAX_EXCEPTIONS_PER_PAGE) return;
  reported.add(text);
  trackEvent('exception', { description: text, fatal });
}

/** `TypeError: x is undefined`, or the value itself if something else was thrown. */
function describe(reason: unknown): string {
  if (reason instanceof Error) {
    return `${reason.name}: ${reason.message}`;
  }
  if (typeof reason === 'string') {
    return reason;
  }
  return 'non-error value thrown';
}

/** File name and line without origin and query: `index-CE_yoNW5.js:1234`. */
function describeSource(filename: string | undefined, line: number | undefined): string {
  if (!filename) return '';
  const file = filename.split(/[?#]/)[0]?.split('/').pop() ?? '';
  return file ? ` (${file}${line ? `:${String(line)}` : ''})` : '';
}

function handleError(event: ErrorEvent): void {
  const message = event.error !== undefined && event.error !== null ? describe(event.error) : event.message;
  trackException(`${message}${describeSource(event.filename, event.lineno)}`);
}

function handleRejection(event: PromiseRejectionEvent): void {
  trackException(`unhandledrejection: ${describe(event.reason)}`);
}

let installed = false;

/** Starts listening for uncaught errors. Safe to call more than once. */
export function initExceptionTracking(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', handleError);
  window.addEventListener('unhandledrejection', handleRejection);
}

/** For tests: forgets what was reported and removes the listeners. */
export function resetExceptionTracking(): void {
  reported.clear();
  if (installed) {
    window.removeEventListener('error', handleError);
    window.removeEventListener('unhandledrejection', handleRejection);
    installed = false;
  }
}
