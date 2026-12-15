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
 * - No parameter may have a name of RESERVED_PARAMS: Google Analytics gives
 *   those a meaning of its own.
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

/**
 * Parameter names that do not arrive as the event's own parameter.
 *
 * - Google Analytics reads `source`, `medium`, `campaign`, `term`, `content`
 *   and `gclid` as where the visit came from. `select_area` once sent
 *   `source: 'map'`, and the reports showed sessions that came from "map".
 *   (`source` was seen in the reports; the others are the same set of
 *   campaign parameters.)
 * - `value` is the money value of an event: Google Analytics adds up a number
 *   sent under that name in its "Event value" metric.
 * - gtag.js takes the others for the request itself and sends no parameter:
 *   `language` replaces the browser language of that event, `client_id` the
 *   visitor's id, `page_location` the address, and so on (checked against the
 *   requests gtag.js sends, 2026-12-15).
 *
 * The type refuses these names, and trackEvent leaves them out.
 */
export const RESERVED_PARAMS = [
  'source',
  'medium',
  'campaign',
  'term',
  'content',
  'gclid',
  'value',
  'campaign_id',
  'campaign_source',
  'campaign_medium',
  'campaign_name',
  'campaign_term',
  'campaign_content',
  'language',
  'page_title',
  'page_location',
  'page_referrer',
  'screen_resolution',
  'user_id',
  'client_id',
  'session_id',
  'currency',
  'non_interaction',
] as const;

type ReservedParam = (typeof RESERVED_PARAMS)[number];

const reservedParams: ReadonlySet<string> = new Set(RESERVED_PARAMS);

export type AnalyticsParams = Record<string, string | number | boolean | undefined> &
  Partial<Record<ReservedParam, never>>;

/** GA4 truncates longer parameter values itself; cutting here keeps the limit visible. */
const MAX_PARAM_LENGTH = 100;

export function trackEvent(name: AnalyticsEvent, params: AnalyticsParams = {}): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;

  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || reservedParams.has(key)) continue;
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
