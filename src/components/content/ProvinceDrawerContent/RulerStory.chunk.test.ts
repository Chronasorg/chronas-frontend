/**
 * The ruler story stays out of the JS and CSS the page loads on `/` (issue
 * #116): no module the entry (`src/main.tsx`) imports statically may reach
 * `RulerStory` or the parts only the story uses. One static import (instead
 * of `import type` or the `import()` in RulerStory.lazy.ts) would put them
 * back into the entry bundle, and the bundle-size ceiling of the post-deploy
 * check is too loose to notice. Rollup splits by the same static/dynamic
 * import graph this test walks.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
const SRC = join(ROOT, 'src');

/** The folders only the story uses: every module in them is the story's. */
const STORY_FOLDERS = [
  'src/components/content/StoryHeader',
  'src/components/content/AtThisTime',
  'src/components/content/StoryPictures',
];

/**
 * The story's own modules (their CSS modules go into the story's CSS file):
 * RulerStory and every module of STORY_FOLDERS but the tests, so a module
 * added there is covered without a change here.
 */
const STORY_ONLY = [
  'src/components/content/ProvinceDrawerContent/RulerStory.tsx',
  ...STORY_FOLDERS.flatMap((folder) =>
    readdirSync(join(ROOT, folder))
      .filter((name) => /\.(ts|tsx|css)$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => `${folder}/${name}`)
  ),
];

const EXTENSIONS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveSpecifier(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) base = resolve(dirname(from), specifier);
  else return null; // a package
  const path = base.split('?')[0] ?? base;
  for (const extension of EXTENSIONS) {
    const candidate = path + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`${relative(ROOT, from)}: cannot resolve '${specifier}'`);
}

/** Static imports and re-exports, without `import type` / `export type` and `import()` */
function staticImports(file: string): string[] {
  if (!/\.(ts|tsx)$/.test(file)) return [];
  const source = readFileSync(file, 'utf8');
  const specifiers: string[] = [];
  const withClause = /^\s*(?:import|export)\s+(type\s+)?[^;()=]*?\sfrom\s+['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(withClause)) {
    if (!match[1] && match[2]) specifiers.push(match[2]);
  }
  for (const match of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
    if (match[1]) specifiers.push(match[1]);
  }
  return specifiers;
}

function reachableFrom(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of staticImports(file)) {
      const target = resolveSpecifier(file, specifier);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return new Set([...seen].map((file) => relative(ROOT, file)));
}

describe('the ruler story chunk (Issue #116)', () => {
  const entryModules = reachableFrom(join(SRC, 'main.tsx'));

  it('walks the entry graph (the drawer and the lazy wrapper are in it)', () => {
    expect(entryModules).toContain('src/App.tsx');
    expect(entryModules).toContain(
      'src/components/content/ProvinceDrawerContent/ProvinceDrawerContent.tsx'
    );
    expect(entryModules).toContain(
      'src/components/content/ProvinceDrawerContent/RulerStory.lazy.ts'
    );
    for (const file of STORY_ONLY) expect(existsSync(join(ROOT, file)), file).toBe(true);
    // The modules the review found missing from the list that was written out
    expect(STORY_ONLY).toEqual(
      expect.arrayContaining([
        'src/components/content/StoryHeader/useStoryPlay.ts',
        'src/components/content/StoryHeader/storyPlay.utils.ts',
        'src/components/content/StoryHeader/StoryHeader.utils.ts',
      ])
    );
  });

  it('keeps the story and its CSS out of the modules the page loads on /', () => {
    expect(STORY_ONLY.filter((file) => entryModules.has(file))).toEqual([]);
  });

  it('reaches the story from the dynamic import in RulerStory.lazy.ts', () => {
    const lazy = readFileSync(
      join(SRC, 'components/content/ProvinceDrawerContent/RulerStory.lazy.ts'),
      'utf8'
    );
    expect(lazy).toContain("import('./RulerStory')");
    const storyModules = reachableFrom(
      join(SRC, 'components/content/ProvinceDrawerContent/RulerStory.tsx')
    );
    expect(STORY_ONLY.filter((file) => !storyModules.has(file))).toEqual([]);
  });
});
