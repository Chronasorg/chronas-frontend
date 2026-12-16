/**
 * The selection rules of "At this time" (issue #17): the events window, the
 * people alive in a year, the order, the split of the rows and the name in
 * the visitor's language.
 */

import { describe, expect, it } from 'vitest';
import type { LinkedItem, LinkedItemKind } from '@/api/types';
import {
  COLLAPSED_ROWS,
  EXPANDED_ROWS,
  eventDistance,
  eventsAt,
  isAlive,
  nameIn,
  peopleAt,
  roleKeyOf,
  selectRows,
} from './AtThisTime.utils';

function item(name: string, kind: LinkedItemKind, year: number, end?: number): LinkedItem {
  return end === undefined ? { name, kind, year } : { name, kind, year, end };
}

const names = (items: readonly LinkedItem[]): string[] => items.map((i) => i.name);

describe('eventsAt', () => {
  it('takes battles, sieges, wars and other events within 15 years, nearest first', () => {
    const items = [
      item('Far before', 'battles', 984),
      item('Edge before', 'sieges', 985),
      item('Near', 'battles', 1003),
      item('Same year', 'events', 1000),
      item('Edge after', 'wars', 1015),
      item('Far after', 'battles', 1016),
      item('A person', 'people', 1000),
      item('A source', 'sources', 1000),
    ];
    expect(names(eventsAt(items, 1000))).toEqual([
      'Same year',
      'Near',
      'Edge before',
      'Edge after',
    ]);
  });

  it('counts a war from its first to its last year', () => {
    const war = item('Long war', 'wars', 960, 990);
    expect(eventDistance(war, 975)).toBe(0);
    expect(eventDistance(war, 1000)).toBe(10);
    expect(eventDistance(war, 950)).toBe(10);
    expect(names(eventsAt([item('Battle', 'battles', 1012), war], 1000))).toEqual([
      'Long war',
      'Battle',
    ]);
  });

  it('keeps the order of records at the same distance', () => {
    const items = [item('First', 'battles', 995), item('Second', 'battles', 1005)];
    expect(names(eventsAt(items, 1000))).toEqual(['First', 'Second']);
  });
});

describe('people alive in a year', () => {
  it('keeps the adult years 18 to 55 when the record has an end year', () => {
    const basil = item('Basil II', 'people', 958, 1025);
    // Not at birth or as a child: the end year does not widen the years
    expect(isAlive(basil, 958)).toBe(false);
    expect(isAlive(basil, 968)).toBe(false);
    expect(isAlive(basil, 975)).toBe(false);
    expect(isAlive(basil, 976)).toBe(true);
    expect(isAlive(basil, 1013)).toBe(true);
    // He died at 67, after the adult years
    expect(isAlive(basil, 1014)).toBe(false);
    expect(isAlive(basil, 1025)).toBe(false);
  });

  it('shows a record with an end year in no year the same record without it misses', () => {
    const without = item('Someone', 'people', 1000);
    const withEnd = item('Someone', 'people', 1000, 1040);
    for (let year = 990; year <= 1070; year += 1) {
      if (isAlive(withEnd, year)) expect(isAlive(without, year)).toBe(true);
    }
  });

  it('ends the adult years at an earlier end year', () => {
    const early = item('Died at 30', 'people', 1000, 1030);
    expect(isAlive(early, 1018)).toBe(true);
    expect(isAlive(early, 1030)).toBe(true);
    expect(isAlive(early, 1031)).toBe(false);
    // Died before 18: never shown
    const child = item('Died at 12', 'people', 1000, 1012);
    for (let year = 995; year <= 1060; year += 1) expect(isAlive(child, year)).toBe(false);
  });

  it('counts a person without an end year from 18 to 55 years after birth', () => {
    const psellos = item('Michael Psellos', 'scholars', 1018);
    expect(isAlive(psellos, 1035)).toBe(false);
    expect(isAlive(psellos, 1036)).toBe(true);
    expect(isAlive(psellos, 1073)).toBe(true);
    expect(isAlive(psellos, 1074)).toBe(false);
  });

  it('takes every person kind, Wikidata people included, and no event', () => {
    const kinds: LinkedItemKind[] = [
      'people',
      'religious',
      'scholars',
      'artists',
      'military',
      'explorers',
    ];
    const items = [
      ...kinds.map((kind) => item(kind, kind, 960)),
      item('Battle', 'battles', 1000),
      item('Source', 'sources', 960),
    ];
    expect(names(peopleAt(items, 1000))).toEqual(kinds);
  });

  it('puts the best match first: the middle of the adult years nearest to the year', () => {
    const items = [
      item('Young', 'people', 980), // adult 998 to 1035, middle 1016.5
      item('Prime', 'people', 965), // adult 983 to 1020, middle 1001.5
      item('Old', 'people', 950), // adult 968 to 1005, middle 986.5
      item('With end', 'people', 970, 1030), // adult 988 to 1025 (55), middle 1006.5
    ];
    expect(names(peopleAt(items, 1000))).toEqual(['Prime', 'With end', 'Old', 'Young']);
  });
});

describe('selectRows', () => {
  const events = Array.from({ length: 8 }, (_, i) => item(`E${String(i)}`, 'battles', 1000 + i));
  const people = Array.from({ length: 8 }, (_, i) => item(`P${String(i)}`, 'people', 965 + i));

  it('shows 2 events and 2 people when both exist', () => {
    const { rows, total } = selectRows([...people, ...events], 1000, COLLAPSED_ROWS);
    expect(names(rows)).toEqual(['E0', 'E1', 'P0', 'P1']);
    expect(total).toBe(16);
  });

  it('gives the rows of a kind with fewer records to the other', () => {
    expect(names(selectRows([...events, people[0]!], 1000, COLLAPSED_ROWS).rows)).toEqual([
      'E0',
      'E1',
      'E2',
      'P0',
    ]);
    expect(names(selectRows(people, 1000, COLLAPSED_ROWS).rows)).toEqual(['P0', 'P1', 'P2', 'P3']);
  });

  it('shows up to 12 rows when expanded, 6 of each', () => {
    const { rows } = selectRows([...events, ...people], 1000, EXPANDED_ROWS);
    expect(rows).toHaveLength(12);
    expect(names(rows.slice(0, 6))).toEqual(['E0', 'E1', 'E2', 'E3', 'E4', 'E5']);
    expect(names(rows.slice(6))).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5']);
  });

  it('is empty when nothing matches the year', () => {
    expect(selectRows([...events, ...people], 1500, COLLAPSED_ROWS)).toEqual({
      rows: [],
      total: 0,
    });
  });
});

describe('nameIn', () => {
  const localizedNames: Record<string, string> = Object.assign(Object.create(null) as object, {
    de: 'Basileios II.',
    fr: '  ',
  });
  const basil: LinkedItem = { ...item('Basil II', 'people', 958), localizedNames };

  it('takes the name in the language, else the name', () => {
    expect(nameIn(basil, 'de')).toBe('Basileios II.');
    expect(nameIn(basil, 'it')).toBe('Basil II');
    expect(nameIn(basil, 'fr')).toBe('Basil II');
    expect(nameIn(item('Basil II', 'people', 958), 'de')).toBe('Basil II');
  });

  it('does not read a prototype member as a name', () => {
    expect(nameIn(basil, 'constructor')).toBe('Basil II');
    expect(nameIn({ ...basil, localizedNames: { de: 'X' } }, 'toString')).toBe('Basil II');
  });
});

describe('roleKeyOf', () => {
  it('has a role for each person kind but plain people, none for events', () => {
    expect(roleKeyOf(item('a', 'military', 0))).toBe('story.now.roles.military');
    expect(roleKeyOf(item('a', 'explorers', 0))).toBe('story.now.roles.explorers');
    expect(roleKeyOf(item('a', 'people', 0))).toBeNull();
    expect(roleKeyOf(item('a', 'battles', 0))).toBeNull();
  });
});
