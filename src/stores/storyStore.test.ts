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

/** Answers each URL with its response; a URL without one fails. */
function answer(responses: Record<string, unknown>): void {
  mockGet.mockImplementation((url: string) =>
    url in responses
      ? Promise.resolve(responses[url])
      : Promise.reject(new Error(`unexpected ${url}`))
  );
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

  it('ignores the answers for an entity no longer selected and keeps them', async () => {
    const byzInfluence = deferred();
    const byzLinked = deferred();
    mockGet.mockImplementation((url: string) => {
      if (url === BYZ_INFLUENCE) return byzInfluence.promise;
      if (url === BYZ_LINKED) return byzLinked.promise;
      if (url === HRE_INFLUENCE) return Promise.resolve(influenceResponse(300));
      if (url === HRE_LINKED) return Promise.resolve(linkedResponse('Otto_I'));
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    loadStory('ruler', 'HRE');
    await settle();
    expect(state().entity?.entityId).toBe('HRE');

    byzInfluence.resolve(influenceResponse(120));
    byzLinked.resolve(linkedResponse('Justin_II'));
    await Promise.all([byzInfluence.promise, byzLinked.promise]);
    await Promise.resolve();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 300 }]);
    expect(state().linked.data?.items[0]?.name).toBe('Otto_I');

    // The late answer was kept: going back shows it without a request.
    loadStory('ruler', 'BYZ');
    expect(state().influence.data).toEqual([{ year: 600, provinces: 120 }]);
    expect(mockGet).toHaveBeenCalledTimes(4);
  });

  it('shares a running read when an entity is selected again during its load', async () => {
    const byzInfluence = deferred();
    mockGet.mockImplementation((url: string) => {
      if (url === BYZ_INFLUENCE) return byzInfluence.promise;
      if (url === BYZ_LINKED) return Promise.resolve(linkedResponse('Justin_II'));
      if (url === HRE_INFLUENCE) return Promise.resolve(influenceResponse(300));
      if (url === HRE_LINKED) return Promise.resolve(linkedResponse('Otto_I'));
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    const { loadStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    loadStory('ruler', 'HRE');
    loadStory('ruler', 'BYZ');
    expect(state().influence.status).toBe('loading');

    byzInfluence.resolve(influenceResponse(120));
    await settle();
    expect(state().influence.data).toEqual([{ year: 600, provinces: 120 }]);
    expect(mockGet.mock.calls.filter(([url]) => url === BYZ_INFLUENCE)).toHaveLength(1);
  });

  it('ignores answers after the selection is cleared', async () => {
    const byzInfluence = deferred();
    mockGet.mockImplementation((url: string) =>
      url === BYZ_INFLUENCE ? byzInfluence.promise : Promise.resolve(linkedResponse('Justin_II'))
    );
    const { loadStory, clearStory } = useStoryStore.getState();
    loadStory('ruler', 'BYZ');
    clearStory();
    byzInfluence.resolve(influenceResponse(120));
    await byzInfluence.promise;
    await Promise.resolve();
    expect(state()).toMatchObject(initialState);
  });

  it('leaves the other part usable when one read fails, and reads it again later', async () => {
    let fail = true;
    mockGet.mockImplementation((url: string) => {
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

  it('gives empty data for a 404 or a refused response, and keeps it', async () => {
    mockGet.mockImplementation((url: string) =>
      url === BYZ_INFLUENCE
        ? Promise.reject(Object.assign(new Error('Not Found'), { response: { status: 404 } }))
        : Promise.resolve({ message: 'not a getLinked answer' })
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
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('treats a server error as a failure, not as no data', async () => {
    mockGet.mockImplementation((url: string) =>
      url === BYZ_INFLUENCE
        ? Promise.reject(Object.assign(new Error('Bad Gateway'), { response: { status: 502 } }))
        : Promise.resolve(linkedResponse('Justin_II'))
    );
    useStoryStore.getState().loadStory('ruler', 'BYZ');
    await settle();
    expect(state().influence.status).toBe('error');
    expect(state().linked.status).toBe('ready');
  });

  it(`keeps at most ${String(STORY_CACHE_LIMIT)} entities, dropping the oldest`, async () => {
    mockGet.mockImplementation((url: string) =>
      Promise.resolve(url.includes('getLinked') ? linkedResponse('X') : influenceResponse(1))
    );
    const { loadStory } = useStoryStore.getState();
    for (let i = 0; i <= STORY_CACHE_LIMIT; i += 1) {
      loadStory('ruler', `R${String(i)}`);
      await settle();
    }
    const calls = mockGet.mock.calls.length;
    loadStory('ruler', `R${String(STORY_CACHE_LIMIT)}`);
    loadStory('ruler', 'R1');
    expect(mockGet.mock.calls.length).toBe(calls);
    loadStory('ruler', 'R0');
    expect(mockGet.mock.calls.length).toBe(calls + 2);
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
