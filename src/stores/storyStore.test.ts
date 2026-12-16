/**
 * Loading and caching the story data of the selected entity (issue #17).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockGet = vi.hoisted(() => vi.fn());

vi.mock('../api/client', () => ({
  apiClient: { get: mockGet },
}));

import { STORY } from '../api/endpoints';
import { STORY_CACHE_LIMIT, clearStoryCache, initialState, useStoryStore } from './storyStore';

const BYZ_INFLUENCE = STORY.GET_INFLUENCE('ruler', 'BYZ');
const BYZ_LINKED = STORY.GET_LINKED('ruler', 'BYZ');
const HRE_INFLUENCE = STORY.GET_INFLUENCE('ruler', 'HRE');
const HRE_LINKED = STORY.GET_LINKED('ruler', 'HRE');

function influenceResponse(provinces: number): unknown {
  return { _id: 'a_ruler_X', data: { influence: [{ '600': [provinces, 1000, 0.1] }] } };
}

function linkedResponse(name: string): unknown {
  return {
    map: [
      {
        type: 'Feature',
        properties: { n: name, w: name, y: 565, t: 'p', ct: 'marker' },
        geometry: { type: 'Point', coordinates: [28.98, 41.01] },
      },
    ],
    media: [],
  };
}

/** A promise with its resolve and reject, for answers that arrive later. */
function deferred(): {
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
} {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The signal each request got, by URL, in the order of the requests. */
const signals = new Map<string, AbortSignal[]>();

/**
 * Answers each request with `handler`, like the API client: a request whose
 * signal aborts rejects at once with a cancel error.
 */
function serve(handler: (url: string) => Promise<unknown>): void {
  mockGet.mockImplementation((url: string, config?: { signal?: AbortSignal }) => {
    const signal = config?.signal;
    if (signal) signals.set(url, [...(signals.get(url) ?? []), signal]);
    return new Promise((resolve, reject) => {
      const cancel = (): void => {
        reject(Object.assign(new Error('canceled'), { name: 'CanceledError' }));
      };
      if (signal?.aborted) {
        cancel();
        return;
      }
      signal?.addEventListener('abort', cancel, { once: true });
      handler(url).then(resolve, reject);
    });
  });
}

/** Answers each URL with its response; a URL without one fails. */
function answer(responses: Record<string, unknown>): void {
  serve((url) =>
    url in responses
      ? Promise.resolve(responses[url])
      : Promise.reject(new Error(`unexpected ${url}`))
  );
}

/** Whether every request of `url` so far was aborted. */
function aborted(url: string): boolean {
  const list = signals.get(url) ?? [];
  return list.length > 0 && list.every((signal) => signal.aborted);
}

function state() {
  return useStoryStore.getState();
}

/** Lets every answer that is already there arrive; the store must have no read left running. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state().influence.status).not.toBe('loading');
  expect(state().linked.status).not.toBe('loading');
}

describe('storyStore', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockGet.mockReset();
    signals.clear();
    clearStoryCache();
    useStoryStore.setState(initialState);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('starts with nothing selected', () => {
    expect(state()).toMatchObject({
      entity: null,
      influence: { status: 'idle', data: null },
      linked: { status: 'idle', data: null },
    });
  });

  it('loads both parts of an entity and gives the checked data', async () => {
    answer({ [BYZ_INFLUENCE]: influenceResponse(120), [BYZ_LINKED]: linkedResponse('Justin_II') });
    useStoryStore.getState().loadStory('ruler', 'BYZ');

    expect(state().entity).toEqual({ dimension: 'ruler', entityId: 'BYZ' });
    expect(state().influence.status).toBe('loading');
    expect(state().linked.status).toBe('loading');
    await settle();

    expect(state().influence).toEqual({
      status: 'ready',
      data: [{ year: 600, provinces: 120 }],
    });
    expect(state().linked.status).toBe('ready');
    expect(state().linked.data?.items.map((item) => item.name)).toEqual(['Justin_II']);
    expect(mockGet.mock.calls.map(([url]) => url as string).sort()).toEqual(
      [BYZ_INFLUENCE, BYZ_LINKED].sort()
    );
  });

  it('shows a kept entity at once without a new request', async () => {
    answer({
      [BYZ_INFLUENCE]: influenceResponse(120),
      [BYZ_LINKED]: linkedResponse('Justin_II'),
      [HRE_INFLUENCE]: influenceResponse(300),
      [HRE_LINKED]: linkedResponse('Otto_I'),
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    await settle();
    loadStory('ruler', 'HRE');
    await settle();
    expect(mockGet).toHaveBeenCalledTimes(4);

    loadStory('ruler', 'BYZ');
    // Ready in the same update, without a loading state in between.
    expect(state().influence).toEqual({ status: 'ready', data: [{ year: 600, provinces: 120 }] });
    expect(state().linked.data?.items[0]?.name).toBe('Justin_II');
    expect(mockGet).toHaveBeenCalledTimes(4);
  });

  it('makes no request when the selected entity is selected again', async () => {
    answer({ [BYZ_INFLUENCE]: influenceResponse(120), [BYZ_LINKED]: linkedResponse('Justin_II') });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    loadStory('ruler', 'BYZ');
    await settle();
    loadStory('ruler', 'BYZ');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('keeps one entry per dimension', async () => {
    const cultureInfluence = STORY.GET_INFLUENCE('culture', 'BYZ');
    const cultureLinked = STORY.GET_LINKED('culture', 'BYZ');
    answer({
      [BYZ_INFLUENCE]: influenceResponse(120),
      [BYZ_LINKED]: linkedResponse('Justin_II'),
      [cultureInfluence]: influenceResponse(7),
      [cultureLinked]: linkedResponse('Greek'),
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    await settle();
    loadStory('culture', 'BYZ');
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 7 }]);
    expect(mockGet).toHaveBeenCalledTimes(4);
  });

  it('aborts the reads of an entity no longer selected and keeps nothing of them', async () => {
    const byzInfluence = deferred();
    const byzLinked = deferred();
    serve((url) => {
      if (url === BYZ_INFLUENCE) return byzInfluence.promise;
      if (url === BYZ_LINKED) return byzLinked.promise;
      if (url === HRE_INFLUENCE) return Promise.resolve(influenceResponse(300));
      if (url === HRE_LINKED) return Promise.resolve(linkedResponse('Otto_I'));
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    loadStory('ruler', 'HRE');
    expect(aborted(BYZ_INFLUENCE)).toBe(true);
    expect(aborted(BYZ_LINKED)).toBe(true);
    await settle();
    expect(state().entity?.entityId).toBe('HRE');

    byzInfluence.resolve(influenceResponse(120));
    byzLinked.resolve(linkedResponse('Justin_II'));
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 300 }]);
    expect(state().linked.data?.items[0]?.name).toBe('Otto_I');
    expect(warn).not.toHaveBeenCalled();

    // Nothing of the aborted reads was kept: going back reads BYZ again.
    loadStory('ruler', 'BYZ');
    expect(state().influence.status).toBe('loading');
    expect(mockGet).toHaveBeenCalledTimes(6);
    await settle();
  });

  it('reads an entity again when it is selected again during its aborted load', async () => {
    const answers = [deferred(), deferred()];
    let byzReads = 0;
    serve((url) => {
      if (url === BYZ_INFLUENCE) return (answers[byzReads++] ?? deferred()).promise;
      if (url === BYZ_LINKED) return Promise.resolve(linkedResponse('Justin_II'));
      if (url === HRE_INFLUENCE) return Promise.resolve(influenceResponse(300));
      if (url === HRE_LINKED) return Promise.resolve(linkedResponse('Otto_I'));
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    loadStory('ruler', 'HRE');
    loadStory('ruler', 'BYZ');
    // The first read's abort must not show an error for the new selection.
    await Promise.resolve();
    await Promise.resolve();
    expect(state().influence.status).toBe('loading');

    answers[1]?.resolve(influenceResponse(120));
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 120 }]);
    expect(mockGet.mock.calls.filter(([url]) => url === BYZ_INFLUENCE)).toHaveLength(2);
    expect(signals.get(BYZ_INFLUENCE)?.map((signal) => signal.aborted)).toEqual([true, false]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs at most the two reads of the selected entity while the selection moves', () => {
    serve(() => deferred().promise);
    const { loadStory } = useStoryStore.getState();
    for (let i = 0; i < 10; i += 1) loadStory('ruler', `R${String(i)}`);
    const all = [...signals.values()].flat();
    expect(all).toHaveLength(20);
    expect(all.filter((signal) => !signal.aborted)).toHaveLength(2);
    expect(aborted(STORY.GET_INFLUENCE('ruler', 'R9'))).toBe(false);

    useStoryStore.getState().clearStory();
    expect(all.every((signal) => signal.aborted)).toBe(true);
  });

  it('aborts the running reads when the selection is cleared and ignores their answers', async () => {
    const byzInfluence = deferred();
    serve((url) =>
      url === BYZ_INFLUENCE ? byzInfluence.promise : Promise.resolve(linkedResponse('Justin_II'))
    );
    const { loadStory, clearStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    clearStory();
    expect(aborted(BYZ_INFLUENCE)).toBe(true);
    byzInfluence.resolve(influenceResponse(120));
    await byzInfluence.promise;
    await Promise.resolve();
    expect(state()).toMatchObject(initialState);
    expect(warn).not.toHaveBeenCalled();
  });

  it('releases the selection a microtask later, unless it is selected again before', async () => {
    serve(() => deferred().promise);
    const { loadStory, releaseStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    // A StrictMode remount: the cleanup releases, the setup selects again at once
    releaseStory();
    loadStory('ruler', 'BYZ');
    await Promise.resolve();
    expect(state().entity).toEqual({ dimension: 'ruler', entityId: 'BYZ' });
    expect(aborted(BYZ_INFLUENCE)).toBe(false);
    expect([...signals.values()].flat()).toHaveLength(2);

    releaseStory();
    expect(state().entity).toEqual({ dimension: 'ruler', entityId: 'BYZ' });
    await Promise.resolve();
    expect(state()).toMatchObject(initialState);
    expect(aborted(BYZ_INFLUENCE)).toBe(true);
  });

  it('leaves the other part usable when one read fails, and reads it again later', async () => {
    let fail = true;
    serve((url) => {
      if (url === BYZ_INFLUENCE) return Promise.resolve(influenceResponse(120));
      if (fail) return Promise.reject(Object.assign(new Error('Network Error'), { code: 'ERR' }));
      return Promise.resolve(linkedResponse('Justin_II'));
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence).toEqual({ status: 'ready', data: [{ year: 600, provinces: 120 }] });
    expect(state().linked).toEqual({ status: 'error', data: null });
    expect(warn).toHaveBeenCalledTimes(1);

    // A failed read is not kept: selecting the entity again reads only that part.
    fail = false;
    loadStory('ruler', 'BYZ');
    expect(state().influence.status).toBe('ready');
    expect(state().linked.status).toBe('loading');
    await settle();
    expect(state().linked.data?.items[0]?.name).toBe('Justin_II');
    expect(mockGet.mock.calls.filter(([url]) => url === BYZ_INFLUENCE)).toHaveLength(1);
    expect(mockGet.mock.calls.filter(([url]) => url === BYZ_LINKED)).toHaveLength(2);
  });

  it('gives empty data for a 404 and for a valid empty response, and keeps it', async () => {
    serve((url) =>
      url === BYZ_INFLUENCE
        ? Promise.reject(Object.assign(new Error('Not Found'), { response: { status: 404 } }))
        : Promise.resolve({ map: [], media: [] })
    );
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence).toEqual({ status: 'ready', data: [] });
    expect(state().linked).toEqual({
      status: 'ready',
      data: { items: [], pictures: [], videos: [] },
    });
    useStoryStore.getState().clearStory();
    loadStory('ruler', 'BYZ');
    expect(state().influence.status).toBe('ready');
    expect(state().linked.status).toBe('ready');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('treats a response the checks refuse as a failure, keeps nothing and reads it again', async () => {
    let refuse = true;
    serve((url) => {
      if (refuse) {
        return Promise.resolve(
          url === BYZ_INFLUENCE ? { data: { influence: 'changed' } } : { message: 'error payload' }
        );
      }
      return Promise.resolve(
        url === BYZ_INFLUENCE ? influenceResponse(120) : linkedResponse('Justin_II')
      );
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence).toEqual({ status: 'error', data: null });
    expect(state().linked).toEqual({ status: 'error', data: null });
    expect(warn).toHaveBeenCalledTimes(2);

    refuse = false;
    loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 120 }]);
    expect(state().linked.data?.items[0]?.name).toBe('Justin_II');
    expect(mockGet).toHaveBeenCalledTimes(4);
  });

  it('treats a server error as a failure, not as no data', async () => {
    serve((url) =>
      url === BYZ_INFLUENCE
        ? Promise.reject(Object.assign(new Error('Bad Gateway'), { response: { status: 502 } }))
        : Promise.resolve(linkedResponse('Justin_II'))
    );
    useStoryStore.getState().loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence.status).toBe('error');
    expect(state().linked.status).toBe('ready');
  });

  it(`keeps at most ${String(STORY_CACHE_LIMIT)} entities, dropping the one selected longest ago`, async () => {
    serve((url) =>
      Promise.resolve(url.includes('getLinked') ? linkedResponse('X') : influenceResponse(1))
    );
    const { loadStory } = useStoryStore.getState();
    for (let i = 0; i < STORY_CACHE_LIMIT; i += 1) {
      loadStory('ruler', `R${String(i)}`);
      await settle();
    }
    // Selecting R0 again makes it the most recent: R1 is now the oldest.
    loadStory('ruler', 'R0');
    loadStory('ruler', `R${String(STORY_CACHE_LIMIT)}`);
    await settle();
    const calls = mockGet.mock.calls.length;
    loadStory('ruler', 'R0');
    loadStory('ruler', 'R2');
    expect(mockGet.mock.calls.length).toBe(calls);
    loadStory('ruler', 'R1');
    expect(mockGet.mock.calls.length).toBe(calls + 2);
    await settle();
  });

  it('keeps both parts of an entity in one entry, also when one part failed', async () => {
    serve((url) =>
      url === STORY.GET_LINKED('ruler', 'R0')
        ? Promise.reject(new Error('Network Error'))
        : Promise.resolve(url.includes('getLinked') ? linkedResponse('X') : influenceResponse(1))
    );
    const { loadStory } = useStoryStore.getState();
    for (let i = 0; i < STORY_CACHE_LIMIT; i += 1) {
      loadStory('ruler', `R${String(i)}`);
      await settle();
    }
    // R0's influence is kept although its linked read failed.
    const calls = mockGet.mock.calls.length;
    loadStory('ruler', 'R0');
    expect(state().influence.status).toBe('ready');
    expect(state().linked.status).toBe('loading');
    expect(mockGet.mock.calls.length).toBe(calls + 1);
    await settle();
    // The kept entry of R0 is one entity: the next one drops R1 alone.
    loadStory('ruler', `R${String(STORY_CACHE_LIMIT)}`);
    await settle();
    const after = mockGet.mock.calls.length;
    loadStory('ruler', 'R0');
    loadStory('ruler', 'R2');
    expect(mockGet.mock.calls.length).toBe(after + 1);
    loadStory('ruler', 'R1');
    expect(mockGet.mock.calls.length).toBe(after + 3);
    await settle();
  });

  it('keys entities with odd ids apart and without a prototype lookup', async () => {
    answer({
      [STORY.GET_INFLUENCE('ruler', '__proto__')]: influenceResponse(5),
      [STORY.GET_LINKED('ruler', '__proto__')]: linkedResponse('A'),
      [STORY.GET_INFLUENCE('ruler', 'constructor')]: influenceResponse(6),
      [STORY.GET_LINKED('ruler', 'constructor')]: linkedResponse('B'),
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', '__proto__');
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 5 }]);
    loadStory('ruler', 'constructor');
    expect(state().influence.status).toBe('loading');
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 6 }]);
  });
});
