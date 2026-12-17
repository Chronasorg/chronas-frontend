/**
 * The ruler story as a chunk of its own (issue #116): `RulerStory` with the
 * story header, "At this time" and the pictures is not in the JS the page
 * loads on `/`; the chunk is fetched the first time the Ruler tab shows a
 * story (`LazyRulerStory` inside a `Suspense`, ProvinceDrawerContent).
 *
 * `loadRulerStory()` fetches the chunk ahead of that. Once it is there,
 * `LazyRulerStory` renders the story in its first render instead of
 * suspending for one more tick: React's `lazy` takes a thenable that resolves
 * at once. `lazy` keeps a failed load: the error goes to the drawer's error
 * boundary (SectionErrorBoundary) until the page is reloaded; a direct call
 * of `loadRulerStory()` after a failure fetches the chunk again.
 */

import { lazy } from 'react';
import type { RulerStory } from './RulerStory';

interface RulerStoryModule {
  default: typeof RulerStory;
}

let loaded: RulerStoryModule | null = null;
let loading: Promise<RulerStoryModule> | null = null;

/** Fetches the story's chunk once; a failed fetch is tried again on the next call. */
export function loadRulerStory(): Promise<RulerStoryModule> {
  loading ??= import('./RulerStory').then(
    (module) => (loaded = { default: module.RulerStory }),
    (error: unknown) => {
      loading = null;
      throw error;
    }
  );
  return loading;
}

/**
 * A thenable that hands `value` to its callback at once, which lazy() reads in
 * the same render. lazy() only calls `then`; its type asks for a Promise.
 */
function settled(value: RulerStoryModule): Promise<RulerStoryModule> {
  const thenable = {
    then(onFulfilled: (module: RulerStoryModule) => unknown) {
      onFulfilled(value);
      return thenable;
    },
  };
  return thenable as unknown as Promise<RulerStoryModule>;
}

/** RulerStory, loaded with its chunk; render it inside a Suspense. */
export const LazyRulerStory = lazy(() => (loaded ? settled(loaded) : loadRulerStory()));
