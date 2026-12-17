/**
 * Story Store (issue #17)
 *
 * The story data of the selected entity: its provinces per year
 * (`/metadata/a_<dimension>_<id>`) and its linked people, events, pictures and
 * videos (getLinked). Both reads go through the API client and the checks of
 * `src/api/sanitize.ts`; each part has its own status, so a failed read leaves
 * the other part usable.
 *
 * The checked results of an entity are kept for the page load, both parts in
 * one entry, for at most STORY_CACHE_LIMIT entities: selecting an entity again
 * makes no request. Only the selected entity is read; a read that is still
 * running is shared while its entity stays selected, and selecting another
 * entity or clearing the selection aborts it. A read that failed (network,
 * 5xx) or whose response the checks refuse (an error payload, a changed shape)
 * is not kept, so the next selection tries again; a 404 and a valid empty
 * response count as "no data" and are kept.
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
  /** Clears the selection and aborts its running reads. */
  clearStory: () => void;
  /**
   * The component that showed the story is gone: clears the selection once
   * the current commit is over (a microtask later), unless an entity is
   * selected before. React's StrictMode (development) runs a component's
   * effect cleanups and setups again at once; with clearStory there the second
   * setup would start both reads again.
   */
  releaseStory: () => void;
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
 * most links, has about 700 records; the entity selected longest ago is
 * dropped first.
 */
export const STORY_CACHE_LIMIT = 100;

/** The two reads of a story; the key of each is also the key in StoryState. */
type StoryPartName = 'influence' | 'linked';

interface PartData {
  influence: InfluencePoint[];
  linked: LinkedStoryItems;
}

/**
 * The checked results of one entity, both parts in one entry. The map's order
 * is the order of the last selection: the first entity was selected longest ago.
 */
const results = new Map<string, Partial<PartData>>();

/**
 * The reads of the selected entity that are still running. Only the selected
 * entity is ever read: selecting another one or clearing the selection aborts
 * them, so at most two reads run at a time and an abandoned read makes no
 * retry and keeps nothing.
 */
interface RunningReads {
  key: string;
  controller: AbortController;
  /** The running read of each part; a part's promise gives PartData of that part. */
  reads: Map<StoryPartName, Promise<unknown>>;
}

let running: RunningReads | null = null;

/** The release waiting for its microtask (releaseStory); a new one replaces it. */
let pendingRelease: object | null = null;

/** Aborts the running reads, unless they are those of `exceptKey`. */
function cancelRunning(exceptKey?: string): void {
  if (!running || running.key === exceptKey) return;
  running.controller.abort();
  running = null;
}

/** Forgets every kept result and aborts the running reads (for tests). */
export function clearStoryCache(): void {
  results.clear();
  pendingRelease = null;
  cancelRunning();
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

/** A response the checks refuse (an error payload, a changed shape): a failure, not "no data". */
function refused(part: StoryPartName): Error {
  return new Error(`[Story] The ${part} response has an unexpected shape`);
}

/** The request and the checks of each part. */
const READERS: {
  [K in StoryPartName]: (entity: StoryEntity, signal: AbortSignal) => Promise<PartData[K]>;
} = {
  influence: async ({ dimension, entityId }, signal) => {
    const response = await apiClient.get<unknown>(STORY.GET_INFLUENCE(dimension, entityId), {
      signal,
    });
    const points = sanitizeInfluence(response);
    if (points === null) throw refused('influence');
    return points;
  },
  linked: async ({ dimension, entityId }, signal) => {
    const response = await apiClient.get<unknown>(STORY.GET_LINKED(dimension, entityId), {
      signal,
    });
    const linked = sanitizeLinkedItems(response);
    if (linked === null) throw refused('linked');
    return linked;
  },
};

const EMPTY: { [K in StoryPartName]: () => PartData[K] } = {
  influence: () => [],
  linked: emptyLinked,
};

/** Makes an entity the most recently selected one in the cache. */
function touch(key: string): void {
  const entry = results.get(key);
  if (!entry) return;
  results.delete(key);
  results.set(key, entry);
}

/** Keeps a result, dropping the entity selected longest ago beyond STORY_CACHE_LIMIT. */
function keep<K extends StoryPartName>(part: K, key: string, data: PartData[K]): void {
  const entry: Partial<PartData> = results.get(key) ?? {};
  entry[part] = data;
  results.delete(key);
  results.set(key, entry);
  if (results.size > STORY_CACHE_LIMIT) {
    const oldest = results.keys().next().value;
    if (oldest !== undefined) results.delete(oldest);
  }
}

/**
 * The running read of a part for the selected entity, started if there is
 * none, with the signal that aborts it.
 */
function request<K extends StoryPartName>(
  part: K,
  key: string,
  entity: StoryEntity
): { read: Promise<PartData[K]>; signal: AbortSignal } {
  if (running?.key !== key) {
    cancelRunning();
    running = { key, controller: new AbortController(), reads: new Map() };
  }
  const group = running;
  const { signal } = group.controller;
  const shared = group.reads.get(part) as Promise<PartData[K]> | undefined;
  if (shared) return { read: shared, signal };
  const read = READERS[part](entity, signal).then(
    (data) => {
      if (!signal.aborted) keep(part, key, data);
      return data;
    },
    (error: unknown) => {
      if (signal.aborted || !isNotFound(error)) throw error;
      const empty = EMPTY[part]();
      keep(part, key, empty);
      return empty;
    }
  );
  const settled = (): void => {
    if (group.reads.get(part) === read) group.reads.delete(part);
    if (running === group && group.reads.size === 0) running = null;
  };
  read.then(settled, settled);
  group.reads.set(part, read);
  return { read, signal };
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
  const kept = results.get(key)?.[part];
  return kept === undefined ? LOADING_PART : { status: 'ready', data: kept };
}

export const useStoryStore = create<StoryStore>((set, get) => {
  /** Reads a part that is not kept yet and shows the answer while its entity is selected. */
  function fetchPart(part: StoryPartName, key: string, entity: StoryEntity): void {
    const { read, signal } = request(part, key, entity);
    read.then(
      (data) => {
        if (!signal.aborted && isSelected(get(), key)) set({ [part]: { status: 'ready', data } });
      },
      (error: unknown) => {
        // An aborted read belongs to a selection that has ended.
        if (signal.aborted || !isSelected(get(), key)) return;
        console.warn(`[Story] The ${part} read for "${key}" failed`, error);
        set({ [part]: ERROR_PART });
      }
    );
  }

  return {
    ...initialState,

    loadStory: (dimension, entityId) => {
      pendingRelease = null;
      const key = entityKey(dimension, entityId);
      const state = get();
      const same = isSelected(state, key);
      const entity: StoryEntity = same && state.entity ? state.entity : { dimension, entityId };
      const influence = nextPart('influence', key, state.influence.status, same);
      const linked = nextPart('linked', key, state.linked.status, same);
      if (!same) {
        cancelRunning(key);
        touch(key);
      }
      const next: Partial<StoryState> = same ? {} : { entity };
      if (influence) next.influence = influence;
      if (linked) next.linked = linked;
      // One update, so no render sees the new entity with the old entity's data.
      if (Object.keys(next).length > 0) set(next);
      if (influence?.status === 'loading') fetchPart('influence', key, entity);
      if (linked?.status === 'loading') fetchPart('linked', key, entity);
    },

    clearStory: () => {
      pendingRelease = null;
      cancelRunning();
      set(initialState);
    },

    releaseStory: () => {
      const release = {};
      pendingRelease = release;
      queueMicrotask(() => {
        if (pendingRelease === release) get().clearStory();
      });
    },
  };
});
