/**
 * Reports uncaught errors to Google Analytics as `exception` events (issue #83).
 *
 * Covers `window.onerror`, unhandled promise rejections, render errors caught
 * by the error boundaries and, from MapView, the loss of the map's WebGL
 * context. The description is the error's name and message plus the file and
 * line of our own bundle; no stack trace, and URLs are replaced by `<url>`.
 *
 * Errors of other origins (browser extensions, third-party scripts) and the
 * browser's harmless ResizeObserver notice are left out: they would use up the
 * few reports a page gets.
 */

import { trackEvent } from './trackEvent';

/** A page that keeps failing must not flood GA: this many reports per page load. */
export const MAX_EXCEPTIONS_PER_PAGE = 5;

const reported = new Set<string>();

/** Any `scheme://…` up to the next whitespace: a message can quote a request URL with its query. */
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/**
 * Sends one `exception` event. The same description is reported once per page
 * load, and at most MAX_EXCEPTIONS_PER_PAGE different ones.
 */
export function trackException(description: string, fatal = false): void {
  const text = description.replace(URL_PATTERN, '<url>').trim() || 'unknown error';
  if (reported.has(text) || reported.size >= MAX_EXCEPTIONS_PER_PAGE) return;
  reported.add(text);
  trackEvent('exception', { description: text, fatal });
}

/**
 * `TypeError: x is undefined`. A thrown string or object is not passed on: it
 * can hold anything, and nothing a visitor typed may reach GA.
 */
function describe(reason: unknown): string {
  if (reason instanceof Error) {
    return `${reason.name}: ${reason.message}`;
  }
  return typeof reason === 'string' ? 'string thrown' : 'non-error value thrown';
}

/** Reports a render error that an error boundary caught; `where` names the boundary. */
export function trackRenderError(error: unknown, where: string, fatal = false): void {
  trackException(`${describe(error)} [${where}]`, fatal);
}

/** File name and line without origin and query: `index-CE_yoNW5.js:1234`. */
function describeSource(filename: string | undefined, line: number | undefined): string {
  if (!filename) return '';
  const file = filename.split(/[?#]/)[0]?.split('/').pop() ?? '';
  return file ? ` (${file}${line ? `:${String(line)}` : ''})` : '';
}

/** Chrome's notice that a ResizeObserver callback resized something again; MapLibre triggers it. */
const RESIZE_OBSERVER_NOTICE = 'ResizeObserver loop';

/** Errors that say nothing about this app. */
function isNoise(event: ErrorEvent): boolean {
  if (event.filename) {
    // A script of another origin: a browser extension or a third party.
    // Our own workers run from blob: URLs of this origin.
    const { origin } = window.location;
    return !event.filename.startsWith(origin) && !event.filename.startsWith(`blob:${origin}`);
  }
  // Without a file the browser hides a cross-origin error behind this text.
  return event.message === 'Script error.' || event.message.startsWith(RESIZE_OBSERVER_NOTICE);
}

function handleError(event: ErrorEvent): void {
  if (isNoise(event)) return;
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
