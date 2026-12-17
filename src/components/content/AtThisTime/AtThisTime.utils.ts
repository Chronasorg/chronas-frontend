/**
 * The rules of "At this time" (issue #17): which linked people and events of
 * an entity belong to the selected year, in which order, and how many rows
 * are shown.
 *
 * - Events (battles, sieges, wars, other events; `b`, `wb`, `si`, `ew`, `ei`)
 *   within EVENT_WINDOW_YEARS of the year, nearest first. An event with an end
 *   year (a war) is at distance 0 from every year it lasted.
 * - People (all person kinds, `wp` included) in their adult years: from
 *   ADULT_FROM to ADULT_UNTIL years after birth, as in the mockup. An end year
 *   (death) only ends them earlier, so a record with one is never shown in
 *   more years than the same record without it. The best match first: the
 *   person whose adult years have their middle nearest to the year.
 * - Half the rows go to events and half to people; a kind with fewer records
 *   leaves its rows to the other.
 */

import type { LinkedItem, LinkedItemKind, LinkedRecordBase } from '@/api/types';
import { getOwn } from '@/utils/ownProperty';

/** How far an event may lie from the selected year, in years. */
export const EVENT_WINDOW_YEARS = 15;
/** A person counts from this many years after birth… */
export const ADULT_FROM = 18;
/** …to this many, or to the end year when that is earlier. */
export const ADULT_UNTIL = 55;
/** Rows shown at first. */
export const COLLAPSED_ROWS = 4;
/** Rows shown after "Show more". */
export const EXPANDED_ROWS = 12;

/**
 * The part of the screen height the bottom sheet covers on phones (62dvh in
 * RightDrawer.module.css): a flight there moves its target up by half of it,
 * into the middle of the map strip above the sheet.
 */
export const MOBILE_SHEET_SHARE = 0.62;

/** The camera offset of a flight on phones, in pixels: [0, up by half the sheet]. */
export function mobileFlyOffset(viewportHeight: number): [number, number] {
  return [0, -Math.round((viewportHeight * MOBILE_SHEET_SHARE) / 2)];
}

const EVENT_KINDS: ReadonlySet<LinkedItemKind> = new Set<LinkedItemKind>([
  'battles',
  'sieges',
  'wars',
  'events',
]);

/**
 * The person kinds, each with the key of its short role, or null for a person
 * without one (`p`, `wp`).
 */
const PERSON_ROLE_KEYS: ReadonlyMap<LinkedItemKind, string | null> = new Map<
  LinkedItemKind,
  string | null
>([
  ['people', null],
  ['religious', 'story.now.roles.religious'],
  ['scholars', 'story.now.roles.scholars'],
  ['artists', 'story.now.roles.artists'],
  ['military', 'story.now.roles.military'],
  ['explorers', 'story.now.roles.explorers'],
]);

export function isEvent(item: LinkedItem): boolean {
  return EVENT_KINDS.has(item.kind);
}

export function isPerson(item: LinkedItem): boolean {
  return PERSON_ROLE_KEYS.has(item.kind);
}

/** The key of a person's short role, or null (an event, a person without a role). */
export function roleKeyOf(item: LinkedItem): string | null {
  return PERSON_ROLE_KEYS.get(item.kind) ?? null;
}

/** Years between an event and the year; 0 within the years it lasted. */
export function eventDistance(item: LinkedItem, year: number): number {
  const last = item.end ?? item.year;
  if (year < item.year) return item.year - year;
  if (year > last) return year - last;
  return 0;
}

/** A person's adult years: [first, last]; empty (last < first) for one who died before ADULT_FROM. */
function adultYears(item: LinkedItem): [number, number] {
  const until = item.year + ADULT_UNTIL;
  const last = item.end === undefined ? until : Math.min(item.end, until);
  return [item.year + ADULT_FROM, last];
}

/** Whether the year lies in a person's adult years (see the rules above). */
export function isAlive(item: LinkedItem, year: number): boolean {
  const [first, last] = adultYears(item);
  return year >= first && year <= last;
}

/** How well a person matches the year: the distance to the middle of the adult years. */
function personDistance(item: LinkedItem, year: number): number {
  const [first, last] = adultYears(item);
  return Math.abs(year - (first + last) / 2);
}

/** The events of the year, nearest first (records at the same distance keep their order). */
export function eventsAt(items: readonly LinkedItem[], year: number): LinkedItem[] {
  return items
    .filter((item) => isEvent(item) && eventDistance(item, year) <= EVENT_WINDOW_YEARS)
    .sort((a, b) => eventDistance(a, year) - eventDistance(b, year));
}

/** The people alive in the year, the best match first. */
export function peopleAt(items: readonly LinkedItem[], year: number): LinkedItem[] {
  return items
    .filter((item) => isPerson(item) && isAlive(item, year))
    .sort((a, b) => personDistance(a, year) - personDistance(b, year));
}

export interface TimeRows {
  /** The rows to show: events first, then people. */
  rows: LinkedItem[];
  /** How many records match the year in all. */
  total: number;
}

/** The rows of the year, at most `limit`: half events, half people, the rest to the other kind. */
export function selectRows(items: readonly LinkedItem[], year: number, limit: number): TimeRows {
  const events = eventsAt(items, year);
  const people = peopleAt(items, year);
  const half = Math.floor(limit / 2);
  const eventCount = Math.min(events.length, Math.max(half, limit - people.length));
  const personCount = Math.min(people.length, limit - eventCount);
  return {
    rows: [...events.slice(0, eventCount), ...people.slice(0, personCount)],
    total: events.length + people.length,
  };
}

/** The record's name in the language `locale` (`ln`), else its name. */
export function nameIn(item: LinkedRecordBase, locale: string): string {
  const localized = getOwn(item.localizedNames, locale);
  return typeof localized === 'string' && localized.trim() !== '' ? localized : item.name;
}
