/**
 * Custom Google Analytics events (issue #83).
 *
 * GA4 only collects automatic events on its own, which says nothing about what
 * visitors do with the map. `trackEvent` sends one named event per user action.
 *
 * Rules for callers:
 * - No personal data in the parameters, and no free text a visitor typed (a
 *   search term can be anything). IDs and names from the Chronas dataset,
 *   years, counts and setting values are fine.
 * - Parameter values are short strings, numbers or booleans. GA4 cuts string
 *   values at 100 characters.
 *
 * Without Google Analytics (`window.gtag` is only defined when
 * VITE_GA_MEASUREMENT_ID is set, see googleAnalytics.ts) the call does nothing.
 */

/** Names of the events this app sends. */
export type AnalyticsEvent =
  | 'select_area'
  | 'select_marker'
  | 'year_change'
  | 'search'
  | 'layer_change'
  | 'autoplay_start'
  | 'share_copy'
  | 'language_change'
  | 'support_open'
  | 'patreon_click'
  | 'exception';

export type AnalyticsParams = Record<string, string | number | boolean | undefined>;

/** GA4 truncates longer parameter values itself; cutting here keeps the limit visible. */
const MAX_PARAM_LENGTH = 100;

export function trackEvent(name: AnalyticsEvent, params: AnalyticsParams = {}): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;

  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    cleaned[key] = typeof value === 'string' ? value.slice(0, MAX_PARAM_LENGTH) : value;
  }

  try {
    window.gtag('event', name, cleaned);
  } catch {
    // Analytics must never break the app.
  }
}

/** How long an action has to pause before a bundled event is sent. */
export const BUNDLE_DELAY_MS = 1000;

interface PendingEvent {
  timer: ReturnType<typeof setTimeout>;
  send: () => void;
}

const pendingEvents = new Map<string, PendingEvent>();

let flushOnLeaveInstalled = false;

/**
 * A visitor who leaves within the pause would lose the last event of a burst,
 * so everything still waiting goes out when the page is hidden or closed.
 */
function installFlushOnLeave(): void {
  if (flushOnLeaveInstalled || typeof window === 'undefined') return;
  flushOnLeaveInstalled = true;
  window.addEventListener('pagehide', flushBundledEvents);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushBundledEvents();
  });
}

/**
 * Sends an event for an action that comes in bursts (stepping through years,
 * typing a search, dragging a slider): only the last call of a burst is sent,
 * once nothing has followed it for BUNDLE_DELAY_MS.
 *
 * @param params - the parameters, or a function that returns them when the
 *   event is sent (for values that can still change during the pause)
 * @param key - calls with the same key replace each other; defaults to the event name
 */
export function trackEventBundled(
  name: AnalyticsEvent,
  params: AnalyticsParams | (() => AnalyticsParams) = {},
  key: string = name
): void {
  cancelBundledEvent(key);
  installFlushOnLeave();
  const send = (): void => {
    pendingEvents.delete(key);
    trackEvent(name, typeof params === 'function' ? params() : params);
  };
  pendingEvents.set(key, { timer: setTimeout(send, BUNDLE_DELAY_MS), send });
}

/** Drops a bundled event that has not been sent yet. */
export function cancelBundledEvent(key: string): void {
  const pending = pendingEvents.get(key);
  if (pending !== undefined) {
    clearTimeout(pending.timer);
    pendingEvents.delete(key);
  }
}

/** Whether a bundled event with this key is still waiting to be sent. */
export function hasBundledEvent(key: string): boolean {
  return pendingEvents.has(key);
}

/** Sends every bundled event that is still waiting, without the pause. */
export function flushBundledEvents(): void {
  for (const pending of [...pendingEvents.values()]) {
    clearTimeout(pending.timer);
    pending.send();
  }
}
