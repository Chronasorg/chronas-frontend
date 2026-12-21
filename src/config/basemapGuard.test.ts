import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RequestParameters } from 'maplibre-gl';
import {
  BASEMAP_LIMITS,
  BASEMAP_ORIGINS,
  FALLBACK_STYLE,
  STYLE_PROTOCOL,
  TILEJSON_PROTOCOL,
  createFallbackStyle,
  guardBasemapRequest,
  isBasemapUrl,
  loadGuardedStyle,
  loadGuardedTileJSON,
  registerBasemapProtocols,
  sanitizeAttribution,
  sanitizeStyle,
  sanitizeTileJSON,
} from './basemapGuard';

const ROOT = resolve(import.meta.dirname, '../..');

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')) as Record<string, unknown>;
}

/** The style as MapLibre gets it from the guard: everything but the notes in `metadata`. */
function withoutMetadata(style: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...style };
  delete copy['metadata'];
  return copy;
}

/** The DOM a browser builds from `html`, as markup: equal output means equal credits on screen. */
function asDom(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
}

/** `style` with every source attribution as its DOM (`&mdash;` and `—` are the same credit). */
function withAttributionDom(style: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!style) return style;
  const sources = style['sources'] as Record<string, Record<string, unknown>>;
  return {
    ...style,
    sources: Object.fromEntries(
      Object.entries(sources).map(([id, source]) => [
        id,
        typeof source['attribution'] === 'string'
          ? { ...source, attribution: asDom(source['attribution']) }
          : source,
      ])
    ),
  };
}

/** OpenFreeMap's TileJSON for `planet` as served on 2026-12-11 (vector_layers shortened). */
const PLANET_TILEJSON = {
  tilejson: '3.0.0',
  tiles: ['https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf'],
  vector_layers: [{ id: 'aerodrome_label', fields: { name: 'String' } }, { id: 'water' }],
  attribution:
    '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
  bounds: [-180, -85.05113, 180, 85.05113],
  center: [0, 0, 1],
  description: 'https://openfreemap.org',
  maxzoom: 14,
  minzoom: 0,
  name: 'OpenFreeMap',
  version: '3.16.0',
};

describe('BASEMAP_ORIGINS', () => {
  it('lists only hosts the Content-Security-Policy lets the page connect to', async () => {
    const configUrl = pathToFileURL(resolve(ROOT, 'infra/edge/security-headers-config.mjs')).href;
    const { CSP_DIRECTIVES } = (await import(/* @vite-ignore */ configUrl)) as {
      CSP_DIRECTIVES: Record<string, string[]>;
    };
    for (const origin of BASEMAP_ORIGINS) {
      expect(CSP_DIRECTIVES['connect-src']).toContain(origin);
    }
  });

  it('covers every provider host our own stylesheets name', () => {
    for (const file of ['liberty.json', 'satellite-eox.json', 'empty.json']) {
      const text = readFileSync(resolve(ROOT, 'public/styles', file), 'utf8');
      for (const [url] of text.matchAll(/https:\/\/[^"\s]+/g)) {
        if (
          url.includes('/fonts/') ||
          url.includes('/sprites/') ||
          url.includes('{z}') ||
          url.endsWith('/planet')
        ) {
          expect(isBasemapUrl(url), `${file}: ${url}`).toBe(true);
        }
      }
    }
  });
});

describe('isBasemapUrl', () => {
  it('accepts https URLs and templates on the basemap hosts', () => {
    expect(isBasemapUrl('https://tiles.openfreemap.org/planet')).toBe(true);
    expect(isBasemapUrl('https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf')).toBe(true);
    expect(isBasemapUrl('https://tiles.maps.eox.at/wmts/{z}/{y}/{x}.jpg')).toBe(true);
  });

  it('refuses other hosts, schemes, credentials and look-alikes', () => {
    for (const url of [
      'https://example.org/planet',
      'http://tiles.openfreemap.org/planet',
      'https://tiles.openfreemap.org.example.org/planet',
      'https://user:pw@tiles.openfreemap.org/planet',
      'https://tiles.openfreemap.org:8443/planet',
      'javascript:alert(1)',
      ' https://tiles.openfreemap.org/planet',
      '/styles/liberty.json',
      42,
    ]) {
      expect(isBasemapUrl(url), String(url)).toBe(false);
    }
  });
});

describe('sanitizeAttribution', () => {
  it('leaves the credits of our providers as they are', () => {
    const satellite = readJson('public/styles/satellite-eox.json') as {
      sources: Record<string, { attribution: string }>;
    };
    for (const credits of [
      PLANET_TILEJSON.attribution,
      satellite.sources['eox-s2cloudless']?.attribution ?? '',
      'Relief: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>',
      '© OpenStreetMap contributors',
    ]) {
      expect(credits).not.toBe('');
      expect(asDom(sanitizeAttribution(credits))).toBe(asDom(credits));
    }
  });

  it('turns links to other sites into text', () => {
    expect(sanitizeAttribution('<a href="https://example.org/">Other site</a> &amp; more')).toBe(
      'Other site &amp; more'
    );
    expect(sanitizeAttribution('<a href="javascript:void(0)">x</a>')).toBe('x');
    expect(sanitizeAttribution('<a href="http://openfreemap.org">plain http</a>')).toBe(
      'plain http'
    );
    expect(sanitizeAttribution('<a href="https://openfreemap.org.example.org/">x</a>')).toBe('x');
  });

  it('drops images, classes, styles, other targets and markup', () => {
    const markup =
      '<a href="https://openfreemap.org" class="x" style="color:red" target="_top" onclick="x()">' +
      '<img src="https://example.org/p.png" width="1" height="1">OpenFreeMap</a>' +
      '<style>p{}</style><script>void 0</script><span class="x"><b>bold</b> text</span>' +
      '<iframe src="https://example.org/"></iframe><svg><a href="https://openfreemap.org">svg</a></svg>';
    const clean = sanitizeAttribution(markup);
    expect(clean).toBe('<a href="https://openfreemap.org">OpenFreeMap</a>bold text');
  });

  it('drops the text of styles and scripts inside a link too', () => {
    expect(
      sanitizeAttribution('<a href="https://openfreemap.org/"><style>.x{}</style>OpenFreeMap</a>')
    ).toBe('<a href="https://openfreemap.org/">OpenFreeMap</a>');
    expect(
      sanitizeAttribution('<a href="https://example.org/"><script>void 0</script>Other site</a>')
    ).toBe('Other site');
  });

  it('keeps target="_blank" and plain rel values only', () => {
    expect(
      sanitizeAttribution(
        '<a href="https://eox.at" target="_blank" rel="noopener noreferrer">EOX</a>'
      )
    ).toBe('<a href="https://eox.at" target="_blank" rel="noopener noreferrer">EOX</a>');
    expect(sanitizeAttribution('<a href="https://eox.at" rel="opener">EOX</a>')).toBe(
      '<a href="https://eox.at">EOX</a>'
    );
  });

  it('gives nothing for a value that is not a string or too long', () => {
    expect(sanitizeAttribution(42)).toBe('');
    expect(sanitizeAttribution(null)).toBe('');
    expect(sanitizeAttribution('x'.repeat(BASEMAP_LIMITS.maxAttributionLength + 1))).toBe('');
  });
});

describe('sanitizeTileJSON', () => {
  it('passes the provider TileJSON with what MapLibre reads from it', () => {
    const clean = sanitizeTileJSON(PLANET_TILEJSON);
    expect(clean).toEqual({
      tilejson: '3.0.0',
      tiles: PLANET_TILEJSON.tiles,
      minzoom: 0,
      maxzoom: 14,
      bounds: PLANET_TILEJSON.bounds,
      attribution: expect.any(String) as unknown,
      vector_layers: [{ id: 'aerodrome_label' }, { id: 'water' }],
    });
    expect(asDom(clean?.['attribution'] as string)).toBe(asDom(PLANET_TILEJSON.attribution));
  });

  it('refuses tiles off the basemap hosts', () => {
    for (const tiles of [
      ['https://example.org/{z}/{x}/{y}.pbf'],
      [...PLANET_TILEJSON.tiles, 'https://example.org/{z}/{x}/{y}.pbf'],
      [],
      'https://tiles.openfreemap.org/{z}/{x}/{y}.pbf',
      Array.from({ length: BASEMAP_LIMITS.maxTileUrls + 1 }, () => PLANET_TILEJSON.tiles[0]),
      undefined,
    ]) {
      expect(sanitizeTileJSON({ ...PLANET_TILEJSON, tiles }), JSON.stringify(tiles)).toBeNull();
    }
  });

  it('refuses numbers out of range', () => {
    for (const change of [
      { maxzoom: 1e6 },
      { maxzoom: 25 },
      { minzoom: -1 },
      { minzoom: 10, maxzoom: 5 },
      { tileSize: 1 },
      { tileSize: 100000 },
      { tileSize: Number.NaN },
      { bounds: [-180, -90, 180] },
      { bounds: [180, -90, -180, 90] },
      { bounds: [-500, -90, 180, 90] },
      { scheme: 'other' },
      { encoding: 'gzip' },
      { vector_layers: Array.from({ length: BASEMAP_LIMITS.maxLayers + 1 }, () => ({ id: 'x' })) },
    ]) {
      expect(
        sanitizeTileJSON({ ...PLANET_TILEJSON, ...change }),
        JSON.stringify(change).slice(0, 80)
      ).toBeNull();
    }
  });

  it('refuses what is not a TileJSON object', () => {
    expect(sanitizeTileJSON(null)).toBeNull();
    expect(sanitizeTileJSON([PLANET_TILEJSON])).toBeNull();
  });

  it('drops vector layer ids named like Object.prototype members', () => {
    const vectorLayers = JSON.parse(
      '[{"id":"water"},{"id":"__proto__"},{"id":"constructor"},{"id":"toString"}]'
    ) as unknown;
    expect(
      sanitizeTileJSON({ ...PLANET_TILEJSON, vector_layers: vectorLayers })?.['vector_layers']
    ).toEqual([{ id: 'water' }]);
  });
});

/** Gives `record` an own property `key`, also for `__proto__`, as JSON.parse does. */
function setOwn(record: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

describe('sanitizeStyle', () => {
  it('passes the provider stylesheets and our own unchanged (but for notes)', () => {
    for (const path of [
      'tests/fixtures/openfreemap/positron.json',
      'tests/fixtures/openfreemap/liberty.json',
      'public/styles/liberty.json',
      'public/styles/satellite-eox.json',
      'public/styles/empty.json',
    ]) {
      const style = readJson(path);
      expect(withAttributionDom(sanitizeStyle(style)), path).toEqual(
        withAttributionDom(withoutMetadata(style))
      );
    }
  });

  const positron = (): Record<string, unknown> =>
    readJson('tests/fixtures/openfreemap/positron.json');

  it('refuses sources, sprites and glyphs off the basemap hosts', () => {
    const cases: [string, (style: Record<string, unknown>) => void][] = [
      [
        'raster source elsewhere',
        (s) => {
          (s['sources'] as Record<string, unknown>)['other'] = {
            type: 'raster',
            tiles: ['https://example.org/{z}/{x}/{y}.png'],
          };
        },
      ],
      [
        'TileJSON elsewhere',
        (s) => {
          (s['sources'] as Record<string, unknown>)['openmaptiles'] = {
            type: 'vector',
            url: 'https://example.org/planet',
          };
        },
      ],
      [
        'GeoJSON source',
        (s) => {
          (s['sources'] as Record<string, unknown>)['g'] = {
            type: 'geojson',
            data: 'https://example.org/x.json',
          };
        },
      ],
      [
        'source without tiles or url',
        (s) => {
          (s['sources'] as Record<string, unknown>)['x'] = { type: 'vector' };
        },
      ],
      [
        'sprite elsewhere',
        (s) => {
          s['sprite'] = 'https://example.org/sprite';
        },
      ],
      [
        'sprite list elsewhere',
        (s) => {
          s['sprite'] = [{ id: 'default', url: 'https://example.org/sprite' }];
        },
      ],
      [
        'glyphs elsewhere',
        (s) => {
          s['glyphs'] = 'https://example.org/{fontstack}/{range}.pbf';
        },
      ],
      [
        'glyphs without placeholders',
        (s) => {
          s['glyphs'] = 'https://tiles.openfreemap.org/fonts/x.pbf';
        },
      ],
    ];
    for (const [name, change] of cases) {
      const style = positron();
      change(style);
      expect(sanitizeStyle(style), name).toBeNull();
    }
  });

  it('refuses numbers and counts out of range', () => {
    const cases: [string, (style: Record<string, unknown>) => void][] = [
      [
        'version',
        (s) => {
          s['version'] = 7;
        },
      ],
      [
        'too many layers',
        (s) => {
          s['layers'] = Array.from({ length: BASEMAP_LIMITS.maxLayers + 1 }, (_, i) => ({
            id: `bg${String(i)}`,
            type: 'background',
          }));
        },
      ],
      [
        'too many sources',
        (s) => {
          s['sources'] = Object.fromEntries(
            Array.from({ length: BASEMAP_LIMITS.maxSources + 1 }, (_, i) => [
              `s${String(i)}`,
              { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
            ])
          );
        },
      ],
      [
        'layer maxzoom',
        (s) => {
          (s['layers'] as Record<string, unknown>[])[1]!['maxzoom'] = 1e6;
        },
      ],
      [
        'source tile size',
        (s) => {
          (s['sources'] as Record<string, Record<string, unknown>>)['ne2_shaded']!['tileSize'] = 1;
        },
      ],
      [
        'duplicate layer id',
        (s) => {
          const layers = s['layers'] as unknown[];
          layers.push(layers[0]);
        },
      ],
      [
        'unknown layer type',
        (s) => {
          (s['layers'] as unknown[]).push({ id: 'custom', type: 'custom' });
        },
      ],
      [
        'layer on an undeclared source',
        (s) => {
          (s['layers'] as unknown[]).push({ id: 'orphan', type: 'fill', source: 'nowhere' });
        },
      ],
      [
        'layer that is not an object',
        (s) => {
          (s['layers'] as unknown[]).push('x');
        },
      ],
    ];
    for (const [name, change] of cases) {
      const style = positron();
      change(style);
      expect(sanitizeStyle(style), name).toBeNull();
    }
    expect(sanitizeStyle(null)).toBeNull();
    expect(sanitizeStyle([])).toBeNull();
  });

  it('bounds transitions and drops camera values, terrain and font faces it cannot use', () => {
    const style = positron();
    style['transition'] = { duration: 1e12, delay: -5 };
    style['zoom'] = 1e6;
    style['center'] = [500, 0];
    style['pitch'] = 120;
    style['terrain'] = { source: 'ne2_shaded' };
    style['font-faces'] = { Extra: 'https://example.org/font.woff2' };
    style['state'] = { x: 1 };
    const layers = style['layers'] as Record<string, unknown>[];
    layers[0]!['paint'] = {
      'background-color': '#fff',
      'background-color-transition': { duration: 1e9 },
    };

    const clean = sanitizeStyle(style);
    expect(clean).not.toBeNull();
    expect(clean?.['transition']).toEqual({ duration: BASEMAP_LIMITS.maxTransitionMs, delay: 0 });
    for (const key of ['zoom', 'center', 'pitch', 'terrain', 'font-faces', 'state']) {
      expect(clean, key).not.toHaveProperty(key);
    }
    const firstLayer = (clean?.['layers'] as Record<string, unknown>[])[0];
    expect(firstLayer?.['paint']).toEqual({
      'background-color': '#fff',
      'background-color-transition': { duration: BASEMAP_LIMITS.maxTransitionMs },
    });
  });

  it('refuses ids and layer properties named like Object.prototype members', () => {
    const planet = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
    const layers = (s: Record<string, unknown>): unknown[] => s['layers'] as unknown[];
    const cases: [string, (style: Record<string, unknown>) => void][] = [
      [
        'source __proto__',
        (s) => {
          setOwn(s['sources'] as Record<string, unknown>, '__proto__', planet);
        },
      ],
      [
        'source constructor',
        (s) => {
          setOwn(s['sources'] as Record<string, unknown>, 'constructor', planet);
        },
      ],
      [
        'layer constructor',
        (s) => {
          layers(s).push({ id: 'constructor', type: 'background' });
        },
      ],
      [
        'layer __proto__',
        (s) => {
          layers(s).push({ id: '__proto__', type: 'background' });
        },
      ],
      [
        'source layer toString',
        (s) => {
          layers(s).push({
            id: 'x',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'toString',
          });
        },
      ],
      [
        'paint property __proto__',
        (s) => {
          layers(s).push({
            id: 'x',
            type: 'background',
            paint: JSON.parse('{"__proto__":{"background-color":"#000"}}') as unknown,
          });
        },
      ],
      [
        'layout property __proto__',
        (s) => {
          layers(s).push({
            id: 'x',
            type: 'background',
            layout: JSON.parse('{"__proto__":{"visibility":"none"}}') as unknown,
          });
        },
      ],
      [
        'sprite constructor',
        (s) => {
          s['sprite'] = [
            { id: 'constructor', url: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm' },
          ];
        },
      ],
    ];
    for (const [name, change] of cases) {
      const style = positron();
      change(style);
      expect(sanitizeStyle(style), name).toBeNull();
    }
  });

  it('drops a promoteId, light, sky or projection with a property named like an Object.prototype member', () => {
    const style = positron();
    const sources = style['sources'] as Record<string, Record<string, unknown>>;
    sources['openmaptiles']!['promoteId'] = JSON.parse('{"__proto__":"id"}') as unknown;
    style['light'] = JSON.parse('{"__proto__":{"intensity":1}}') as unknown;
    style['sky'] = { constructor: 1 };
    style['projection'] = { type: 'globe', toString: 'x' };
    const clean = sanitizeStyle(style);
    const source = (clean?.['sources'] as Record<string, Record<string, unknown>>)['openmaptiles'];
    expect(source).toBeDefined();
    expect(source).not.toHaveProperty('promoteId');
    for (const key of ['light', 'sky', 'projection']) {
      expect(clean, key).not.toHaveProperty(key);
    }

    const plain = positron();
    plain['projection'] = { type: 'globe' };
    expect(sanitizeStyle(plain)?.['projection']).toEqual({ type: 'globe' });
  });

  it('reduces source attribution to text and credit links', () => {
    const style = positron();
    (style['sources'] as Record<string, Record<string, unknown>>)['ne2_shaded']!['attribution'] =
      '<a href="https://example.org/">Other</a> <img src="https://example.org/x.png">';
    const clean = sanitizeStyle(style);
    const source = (clean?.['sources'] as Record<string, Record<string, unknown>>)['ne2_shaded'];
    expect(source?.['attribution']).toBe('Other ');
  });
});

describe('FALLBACK_STYLE', () => {
  it('is the none basemap (public/styles/empty.json) without its notes', () => {
    expect(createFallbackStyle()).toEqual(withoutMetadata(readJson('public/styles/empty.json')));
  });

  it('is a fresh copy every time', () => {
    const first = createFallbackStyle();
    expect(first).not.toBe(createFallbackStyle());
    expect(first['layers']).not.toBe(FALLBACK_STYLE.layers);
  });

  it('passes its own checks', () => {
    expect(sanitizeStyle(createFallbackStyle())).toEqual(createFallbackStyle());
  });
});

describe('guardBasemapRequest', () => {
  it('sends provider stylesheets and TileJSON through the checks', () => {
    expect(guardBasemapRequest('https://tiles.openfreemap.org/styles/positron', 'Style')).toBe(
      `${STYLE_PROTOCOL}://${encodeURIComponent('https://tiles.openfreemap.org/styles/positron')}`
    );
    expect(guardBasemapRequest('https://tiles.openfreemap.org/planet', 'Source')).toBe(
      `${TILEJSON_PROTOCOL}://${encodeURIComponent('https://tiles.openfreemap.org/planet')}`
    );
    // Other hosts too: the protocol refuses them
    expect(guardBasemapRequest('https://example.org/style.json', 'Style')).toMatch(
      new RegExp(`^${STYLE_PROTOCOL}://`)
    );
  });

  it('leaves our own stylesheets and other resources alone', () => {
    expect(guardBasemapRequest('/styles/liberty.json', 'Style')).toBeNull();
    expect(guardBasemapRequest(`${window.location.origin}/styles/empty.json`, 'Style')).toBeNull();
    expect(
      guardBasemapRequest('https://tiles.openfreemap.org/planet/1/0/0.pbf', 'Tile')
    ).toBeNull();
    expect(
      guardBasemapRequest('https://tiles.openfreemap.org/fonts/a/0-255.pbf', 'Glyphs')
    ).toBeNull();
    expect(
      guardBasemapRequest('https://tiles.openfreemap.org/sprites/ofm', 'SpriteJSON')
    ).toBeNull();
    expect(guardBasemapRequest('https://tiles.openfreemap.org/planet', undefined)).toBeNull();
    expect(guardBasemapRequest(`${STYLE_PROTOCOL}://x`, 'Style')).toBeNull();
  });
});

describe('protocol handlers', () => {
  const abortController = (): AbortController => new AbortController();
  const request = (protocol: string, url: string): RequestParameters => ({
    url: `${protocol}://${encodeURIComponent(url)}`,
    type: 'json',
  });

  function mockFetch(body: string, init: ResponseInit = {}): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(body, init)));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  /** A fetch whose response comes from `responseUrl`, as after a redirect. */
  function mockFetchFrom(responseUrl: string, body: string): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        const response = new Response(body);
        Object.defineProperty(response, 'url', { value: responseUrl });
        return Promise.resolve(response);
      })
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads a provider stylesheet that passes the checks', async () => {
    const positron = readJson('tests/fixtures/openfreemap/positron.json');
    const fetchMock = mockFetch(JSON.stringify(positron));
    const response = await loadGuardedStyle(
      request(STYLE_PROTOCOL, 'https://tiles.openfreemap.org/styles/positron'),
      abortController()
    );
    expect(response.data).toEqual(positron);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://tiles.openfreemap.org/styles/positron',
      expect.objectContaining({ headers: { Accept: 'application/json' } })
    );
  });

  it('replaces a stylesheet that fails the checks, is too large or not JSON with the fallback', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const url = 'https://tiles.openfreemap.org/styles/positron';
    for (const body of [
      JSON.stringify({ version: 8, sources: { x: { type: 'geojson', data: {} } }, layers: [] }),
      '{not json',
      ' '.repeat(BASEMAP_LIMITS.maxStyleBytes + 1),
    ]) {
      mockFetch(body);
      const response = await loadGuardedStyle(request(STYLE_PROTOCOL, url), abortController());
      expect(response.data).toEqual(createFallbackStyle());
    }
    mockFetch('{}', { headers: { 'Content-Length': String(BASEMAP_LIMITS.maxStyleBytes + 1) } });
    const declared = await loadGuardedStyle(request(STYLE_PROTOCOL, url), abortController());
    expect(declared.data).toEqual(createFallbackStyle());
  });

  it('does not fetch a stylesheet from another host', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = mockFetch('{}');
    const response = await loadGuardedStyle(
      request(STYLE_PROTOCOL, 'https://example.org/style.json'),
      abortController()
    );
    expect(response.data).toEqual(createFallbackStyle());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails like MapLibre on an HTTP error, so the current style stays', async () => {
    mockFetch('nope', { status: 503 });
    await expect(
      loadGuardedStyle(
        request(STYLE_PROTOCOL, 'https://tiles.openfreemap.org/styles/positron'),
        abortController()
      )
    ).rejects.toThrow(/503/);
  });

  it('loads a TileJSON that passes the checks and refuses one that does not', async () => {
    const url = 'https://tiles.openfreemap.org/planet';
    mockFetch(JSON.stringify(PLANET_TILEJSON));
    const response = await loadGuardedTileJSON(request(TILEJSON_PROTOCOL, url), abortController());
    expect(response.data).toEqual(sanitizeTileJSON(PLANET_TILEJSON));

    mockFetch(JSON.stringify({ ...PLANET_TILEJSON, tileSize: 1 }));
    await expect(
      loadGuardedTileJSON(request(TILEJSON_PROTOCOL, url), abortController())
    ).rejects.toThrow(/failed the checks/);

    const fetchMock = mockFetch(JSON.stringify(PLANET_TILEJSON));
    await expect(
      loadGuardedTileJSON(
        request(TILEJSON_PROTOCOL, 'https://example.org/planet'),
        abortController()
      )
    ).rejects.toThrow(/not on a basemap host/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the fallback for a stylesheet that comes from another host after a redirect', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const positron = readJson('tests/fixtures/openfreemap/positron.json');
    const params = request(STYLE_PROTOCOL, 'https://tiles.openfreemap.org/styles/positron');

    mockFetchFrom('https://example.org/s.json', JSON.stringify(positron));
    expect((await loadGuardedStyle(params, abortController())).data).toEqual(createFallbackStyle());

    mockFetchFrom('https://tiles.openfreemap.org/styles/positron', JSON.stringify(positron));
    expect((await loadGuardedStyle(params, abortController())).data).toEqual(positron);
  });

  it('does not load a TileJSON that comes from another host after a redirect', async () => {
    const params = request(TILEJSON_PROTOCOL, 'https://tiles.openfreemap.org/planet');

    mockFetchFrom('https://example.org/s.json', JSON.stringify(PLANET_TILEJSON));
    await expect(loadGuardedTileJSON(params, abortController())).rejects.toThrow(
      /failed the checks/
    );

    mockFetchFrom('https://tiles.openfreemap.org/planet', JSON.stringify(PLANET_TILEJSON));
    expect((await loadGuardedTileJSON(params, abortController())).data).toEqual(
      sanitizeTileJSON(PLANET_TILEJSON)
    );
  });

  it('passes the abort signal on', async () => {
    const controller = abortController();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      expect(init.signal).toBe(controller.signal);
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    vi.stubGlobal('fetch', fetchMock);
    controller.abort();
    await expect(
      loadGuardedTileJSON(
        request(TILEJSON_PROTOCOL, 'https://tiles.openfreemap.org/planet'),
        controller
      )
    ).rejects.toThrow('aborted');
  });

  it('registers both protocols', () => {
    const addProtocol = vi.fn();
    registerBasemapProtocols(addProtocol);
    expect(addProtocol).toHaveBeenCalledWith(STYLE_PROTOCOL, loadGuardedStyle);
    expect(addProtocol).toHaveBeenCalledWith(TILEJSON_PROTOCOL, loadGuardedTileJSON);
  });
});

it('keeps the basemap and map overlay namespaces separate', () => {
  const tile = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
  for (const id of ['markers', 'area-labels', 'provinces', 'area-label-lines', 'entity-outline']) {
    expect(sanitizeStyle({ version: 8, sources: { [id]: tile }, layers: [] })).toBeNull();
  }
  for (const id of ['markers-layer', 'clusters', 'area-labels-points', 'ruler-fill', 'cluster-count']) {
    expect(sanitizeStyle({ version: 8, sources: {}, layers: [{ id, type: 'background' }] })).toBeNull();
  }
});
