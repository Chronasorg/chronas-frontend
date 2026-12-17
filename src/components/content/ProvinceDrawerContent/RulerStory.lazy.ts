/**
 * The ruler story as a chunk of its own (issue #116): `RulerStory` with the
 * story header, "At this time" and the pictures is not in the JS the page
 * loads on `/`; the chunk is fetched the first time the Ruler tab shows a
 * story (`LazyRulerStory` inside a `Suspense`, ProvinceDrawerContent).
 *
 * `loadRulerStory()` fetches the chunk ahead of that. Once it is there,
 * `LazyRulerStory` renders the story in its first render instead of
 * suspending for one more tick: React's `lazy` takes a thenable that resolves
 * at once.
 *
 * A failed load: React's `lazy` keeps a rejection for good, so a component
 * made by one `lazy()` call would throw the same error on every later render.
 * `LazyRulerStory` therefore renders the current `lazy` component, and
 * `retryRulerStory()` replaces a failed one with a new one, which fetches the
 * chunk again the next time it renders. ProvinceDrawerContent calls it from
 * its error boundary once the fallback is shown, not while rendering: a new
 * `lazy` during React's retries of the failed render would fetch again at
 * once, and again after each failure.
 */

import { createElement, lazy, type ComponentProps, type LazyExoticComponent } from 'react';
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

function createLazyStory(): LazyExoticComponent<typeof RulerStory> {
  return lazy(() => (loaded ? settled(loaded) : loadRulerStory()));
}

let current = createLazyStory();

/**
 * After a failed load, the next render of `LazyRulerStory` fetches the chunk
 * again. Does nothing while the chunk is there or no load failed yet.
 */
export function retryRulerStory(): void {
  if (!loaded && !loading) current = createLazyStory();
}

/** RulerStory, loaded with its chunk; render it inside a Suspense and an error boundary. */
export function LazyRulerStory(props: ComponentProps<typeof RulerStory>) {
  return createElement(current, props);
}
