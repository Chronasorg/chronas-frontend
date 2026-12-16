/**
 * Story Store (issue #17)
 *
 * The story data of the selected entity: its provinces per year
 * (`/metadata/a_<dimension>_<id>`) and its linked people, events, pictures and
 * videos (getLinked). Both reads go through the API client and the checks of
 * `src/api/sanitize.ts`; each part has its own status, so a failed read leaves
 * the other part usable.
 *
 * The checked result of each read is kept per entity for the page load: selecting
 * an entity again makes no request. A read that is still running is shared, and
 * its answer is shown only while its entity is still the selected one. A read
 * that failed (network, 5xx) is not kept, so the next selection tries again; a
 * 404 or a response the checks refuse counts as "no data" and is kept.
 */

import { create } from 'zustand';
import { apiClient } from '../api/client';
import { STORY } from '../api/endpoints';
import { isRecord, sanitizeInfluence, sanitizeLinkedItems } from '../api/sanitize';
import type { InfluencePoint, LinkedStoryItems, StoryDimension } from '../api/types';

/** The state of one part of the story data. */
export type StoryPartStatus = 'idle' | 'loading' | 'ready' | 'error';

/** One part of the story data: `data` is set only while `status` is `ready`. */
export interface StoryPart<T> {
  status: StoryPartStatus;
  data: T | null;
}

/** The entity a story is shown for. */
export interface StoryEntity {
  dimension: StoryDimension;
  entityId: string;
}

export interface StoryState {
  /** The selected entity, or null. */
  entity: StoryEntity | null;
  /** Provinces per year, sorted by year; empty when the entity has none. */
  influence: StoryPart<InfluencePoint[]>;
  /** Linked people, events, pictures and videos; empty lists when it has none. */
  linked: StoryPart<LinkedStoryItems>;
}

export interface StoryActions {
  /**
   * Selects an entity and loads what the cache does not have yet. Selecting
   * the entity that is already selected changes nothing, unless a part failed:
   * that part is read again.
   */
  loadStory: (dimension: StoryDimension, entityId: string) => void;
  /** Clears the selection; answers that arrive later are kept in the cache only. */
  clearStory: () => void;
}

export type StoryStore = StoryState & StoryActions;

const IDLE_PART: StoryPart<never> = { status: 'idle', data: null };
const LOADING_PART: StoryPart<never> = { status: 'loading', data: null };
const ERROR_PART: StoryPart<never> = { status: 'error', data: null };

export const initialState: StoryState = {
  entity: null,
  influence: IDLE_PART,
  linked: IDLE_PART,
};

/**
 * The most entities whose story data is kept. Byzantium, the entity with the
 * most links, has about 700 records; the oldest entity is dropped first.
 */
export const STORY_CACHE_LIMIT = 100;

/** The two reads of a story; the key of each is also the key in StoryState. */
type StoryPartName = 'influence' | 'linked';

interface PartData {
  influence: InfluencePoint[];
  linked: LinkedStoryItems;
}

/** The checked results and the running reads of one part, by entity key. */
interface PartCache<K extends StoryPartName> {
  results: Map<string, PartData[K]>;
  requests: Map<string, Promise<PartData[K]>>;
}

function createPartCache<K extends StoryPartName>(): PartCache<K> {
  return { results: new Map(), requests: new Map() };
}

const caches: { [K in StoryPartName]: PartCache<K> } = {
  influence: createPartCache(),
  linked: createPartCache(),
};

/** Forgets every kept result and running read (for tests). */
export function clearStoryCache(): void {
  for (const cache of Object.values(caches)) {
    cache.results.clear();
    cache.requests.clear();
  }
}

/** One key per dimension and entity; a dimension never contains `|`. */
function entityKey(dimension: StoryDimension, entityId: string): string {
  return `${dimension}|${entityId}`;
}

function emptyLinked(): LinkedStoryItems {
  return { items: [], pictures: [], videos: [] };
}

function isNotFound(error: unknown): boolean {
  return isRecord(error) && isRecord(error['response']) && error['response']['status'] === 404;
}

/** The request and the checks of each part. */
const READERS: { [K in StoryPartName]: (entity: StoryEntity) => Promise<PartData[K]> } = {
  influence: async ({ dimension, entityId }) => {
    const response = await apiClient.get<unknown>(STORY.GET_INFLUENCE(dimension, entityId));
    return sanitizeInfluence(response) ?? [];
  },
  linked: async ({ dimension, entityId }) => {
    const response = await apiClient.get<unknown>(STORY.GET_LINKED(dimension, entityId));
    return sanitizeLinkedItems(response) ?? emptyLinked();
  },
};

const EMPTY: { [K in StoryPartName]: () => PartData[K] } = {
  influence: () => [],
  linked: emptyLinked,
};

/** Keeps a result, dropping the oldest entity beyond STORY_CACHE_LIMIT. */
function keep<K extends StoryPartName>(part: K, key: string, data: PartData[K]): void {
  const { results } = caches[part];
  results.delete(key);
  results.set(key, data);
  if (results.size > STORY_CACHE_LIMIT) {
    const oldest = results.keys().next().value;
    if (oldest !== undefined) results.delete(oldest);
  }
}

/** The running read of a part for an entity, started if there is none. */
function request<K extends StoryPartName>(
  part: K,
  key: string,
  entity: StoryEntity
): Promise<PartData[K]> {
  const { requests } = caches[part];
  const running = requests.get(key);
  if (running) return running;
  const read = READERS[part](entity).then(
    (data) => {
      keep(part, key, data);
      return data;
    },
    (error: unknown) => {
      if (!isNotFound(error)) throw error;
      const empty = EMPTY[part]();
      keep(part, key, empty);
      return empty;
    }
  );
  const settled = (): void => {
    requests.delete(key);
  };
  read.then(settled, settled);
  requests.set(key, read);
  return read;
}

function isSelected(state: StoryState, key: string): boolean {
  return state.entity !== null && entityKey(state.entity.dimension, state.entity.entityId) === key;
}

/**
 * The next state of a part when an entity is selected: its kept result, or
 * `loading`; undefined when the part stays as it is (the same entity, and the
 * part neither failed nor was never read).
 */
function nextPart<K extends StoryPartName>(
  part: K,
  key: string,
  current: StoryPartStatus,
  same: boolean
): StoryPart<PartData[K]> | undefined {
  if (same && current !== 'error' && current !== 'idle') return undefined;
  const kept = caches[part].results.get(key);
  return kept === undefined ? LOADING_PART : { status: 'ready', data: kept };
}

export const useStoryStore = create<StoryStore>((set, get) => {
  /** Reads a part that is not kept yet and shows the answer while its entity is selected. */
  function fetchPart(part: StoryPartName, key: string, entity: StoryEntity): void {
    request(part, key, entity).then(
      (data) => {
        if (isSelected(get(), key)) set({ [part]: { status: 'ready', data } });
      },
      (error: unknown) => {
        if (!isSelected(get(), key)) return;
        console.warn(`[Story] The ${part} read for "${key}" failed`, error);
        set({ [part]: ERROR_PART });
      }
    );
  }

  return {
    ...initialState,

    loadStory: (dimension, entityId) => {
      const key = entityKey(dimension, entityId);
      const state = get();
      const same = isSelected(state, key);
      const entity: StoryEntity = same && state.entity ? state.entity : { dimension, entityId };
      const influence = nextPart('influence', key, state.influence.status, same);
      const linked = nextPart('linked', key, state.linked.status, same);
      const next: Partial<StoryState> = same ? {} : { entity };
      if (influence) next.influence = influence;
      if (linked) next.linked = linked;
      // One update, so no render sees the new entity with the old entity's data.
      if (Object.keys(next).length > 0) set(next);
      if (influence?.status === 'loading') fetchPart('influence', key, entity);
      if (linked?.status === 'loading') fetchPart('linked', key, entity);
    },

    clearStory: () => {
      set(initialState);
    },
  };
});
