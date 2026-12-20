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
  | 'social_click'
  | 'exception'
  | 'story_chart_drag'
  | 'story_picture_open'
  | 'story_banner_click'
  | 'story_view_change'
  | 'story_show_on_map'
  | 'story_play'
  | 'story_complete'
  | 'story_next_click'
  | 'story_share_copy';

/**
 * Parameter names that do not arrive as the event's own parameter. They apply
 * to the events sent through trackEvent; `page_view` (useAnalytics) calls gtag
 * itself, where `page_title` and `page_path` are the right names.
 *
 * Seen in the reports:
 * - `source`: Google Analytics reads it as where the visit came from.
 *   `select_area` once sent `source: 'map'`, and sessions from "map" appeared.
 *
 * Seen in the requests gtag.js sends (2026-12-15): gtag.js takes these for the
 * request itself and sends no parameter. `language` replaces the browser
 * language of that event, `client_id` the visitor's id, `page_location` the
 * address, `traffic_type` marks internal traffic, `send_to` picks another
 * property, and so on.
 * - `language`, `page_title`, `page_location`, `page_referrer`, `page_path`,
 *   `screen_resolution`, `user_id`, `client_id`, `session_id`, `currency`,
 *   `non_interaction`, `engagement_time_msec`, `traffic_type`,
 *   `ignore_referrer`, `send_to`, `event_timeout`, `groups`,
 *   `user_properties`, `items` and the `campaign_*` names.
 *
 * From Google's documentation, not seen here:
 * - `medium`, `campaign`, `term`, `content`, `gclid`: the campaign parameters
 *   that belong to `source`.
 * - `value`: the money value of an event; a number is added up in the "Event
 *   value" metric.
 * - `debug_mode`: marks the event as a test.
 * - `event_callback`: a function gtag.js calls, not a parameter.
 *
 * The type refuses these names, and with them any object whose names it
 * cannot see (a `Record<string, …>`, a computed key): write the parameters
 * out. trackEvent leaves a reserved name out as well and says so on the
 * console in development, for a caller that got around the type.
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
  'page_path',
  'screen_resolution',
  'user_id',
  'client_id',
  'session_id',
  'currency',
  'non_interaction',
  'engagement_time_msec',
  'traffic_type',
  'ignore_referrer',
  'debug_mode',
  'send_to',
  'event_callback',
  'event_timeout',
  'groups',
  'user_properties',
  'items',
] as const;

/** Google Analytics keeps parameter names that start like this for itself. */
export const RESERVED_PREFIXES = ['_', 'ga_', 'google_', 'firebase_', 'gtag.'] as const;

type ReservedParam =
  (typeof RESERVED_PARAMS)[number] | `${(typeof RESERVED_PREFIXES)[number]}${string}`;

const reservedParams: ReadonlySet<string> = new Set(RESERVED_PARAMS);

function isReservedParam(key: string): boolean {
  return reservedParams.has(key) || RESERVED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export type AnalyticsParams = Record<string, string | number | boolean | undefined> &
  Partial<Record<ReservedParam, never>>;

/** GA4 truncates longer parameter values itself; cutting here keeps the limit visible. */
const MAX_PARAM_LENGTH = 100;

export function trackEvent(name: AnalyticsEvent, params: AnalyticsParams = {}): void {
  if (typeof window === 'undefined') return;

  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (isReservedParam(key)) {
      // Said before the gtag check: the dev server and the unit tests have no gtag,
      // and that is where the mistake has to show.
      if (import.meta.env.DEV) {
        console.error(
          `[analytics] ${name}: Google Analytics reads the parameter "${key}" for itself, so it was left out. Give it another name (RESERVED_PARAMS in trackEvent.ts).`
        );
      }
      continue;
    }
    cleaned[key] = typeof value === 'string' ? value.slice(0, MAX_PARAM_LENGTH) : value;
  }

  if (typeof window.gtag !== 'function') return;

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
