/**
 * The map-ready signal (`data-map-state`, issue #95): the pure parts.
 */

import { describe, it, expect, vi } from 'vitest';
import {
  PROVINCE_LAYER_IDS,
  deriveMapState,
  hasRenderedProvinces,
  isOwnMapError,
  type RenderedFeatureSource,
} from './mapState';

const OWN = 'https://chronas.org';

function fakeMap(
  layerIds: string[],
  featureCount: number
): RenderedFeatureSource & {
  queryRenderedFeatures: ReturnType<typeof vi.fn>;
} {
  return {
    getLayer: (id: string) => (layerIds.includes(id) ? { id } : undefined),
    queryRenderedFeatures: vi.fn(() => Array.from({ length: featureCount }, () => ({}))),
  };
}

describe('deriveMapState', () => {
  const base = {
    styleLoaded: false,
    provincesRendered: false,
    dataError: false,
    ownMapError: false,
  };

  it('is loading until the style is parsed and a province is drawn', () => {
    expect(deriveMapState(base)).toBe('loading');
    expect(deriveMapState({ ...base, styleLoaded: true })).toBe('loading');
    expect(deriveMapState({ ...base, provincesRendered: true })).toBe('loading');
  });

  it('is ready with a parsed style and drawn provinces', () => {
    expect(deriveMapState({ ...base, styleLoaded: true, provincesRendered: true })).toBe('ready');
  });

  it('is error on a data error or an own map error, even after ready', () => {
    const ready = { ...base, styleLoaded: true, provincesRendered: true };
    expect(deriveMapState({ ...ready, dataError: true })).toBe('error');
    expect(deriveMapState({ ...ready, ownMapError: true })).toBe('error');
    expect(deriveMapState({ ...base, dataError: true })).toBe('error');
  });
});

describe('hasRenderedProvinces', () => {
  it('queries only the province layers the style has', () => {
    const map = fakeMap(['ruler-fill', 'provinces-outline', 'background'], 3);
    expect(hasRenderedProvinces(map)).toBe(true);
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith({
      layers: ['ruler-fill', 'provinces-outline'],
    });
  });

  it('is false while no province layer has features', () => {
    expect(hasRenderedProvinces(fakeMap([...PROVINCE_LAYER_IDS], 0))).toBe(false);
  });

  it('is false, without a query, when no province layer exists yet', () => {
    const map = fakeMap(['background'], 5);
    expect(hasRenderedProvinces(map)).toBe(false);
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
  });

  it('is false when the query throws during a style swap', () => {
    const map = fakeMap(['ruler-fill'], 1);
    map.queryRenderedFeatures.mockImplementation(() => {
      throw new Error('style not loaded');
    });
    expect(hasRenderedProvinces(map)).toBe(false);
  });

  it('covers every layer of the provinces source in MapView', () => {
    expect(PROVINCE_LAYER_IDS).toEqual([
      'ruler-fill',
      'culture-fill',
      'religion-fill',
      'religionGeneral-fill',
      'population-fill',
      'province-borders',
      'provinces-outline',
    ]);
  });
});

describe('isOwnMapError', () => {
  it('counts errors of our own sources', () => {
    expect(isOwnMapError({ sourceId: 'provinces', error: new Error('x') }, OWN)).toBe(true);
    expect(isOwnMapError({ sourceId: 'markers', error: new Error('x') }, OWN)).toBe(true);
  });

  it('ignores errors of the basemap sources (OpenFreeMap, EOX)', () => {
    expect(isOwnMapError({ sourceId: 'openmaptiles', error: new Error('x') }, OWN)).toBe(false);
    expect(isOwnMapError({ sourceId: 'ne2_shaded', error: new Error('x') }, OWN)).toBe(false);
    expect(isOwnMapError({ sourceId: 'eox-s2cloudless', error: new Error('x') }, OWN)).toBe(false);
  });

  it('ignores AJAX errors for provider URLs (sprites, the light stylesheet)', () => {
    const error = Object.assign(new Error('AJAXError: Failed to fetch (0)'), {
      url: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png',
    });
    expect(isOwnMapError({ error }, OWN)).toBe(false);
    expect(
      isOwnMapError(
        {
          error: new Error(
            'Basemap request failed: 503 https://tiles.openfreemap.org/styles/positron'
          ),
        },
        OWN
      )
    ).toBe(false);
  });

  it('counts AJAX errors for files of our own origin (glyphs, styles)', () => {
    const error = Object.assign(new Error('AJAXError: Forbidden (403)'), {
      url: 'https://chronas.org/fonts/Noto Sans Regular/0-255.pbf',
    });
    expect(isOwnMapError({ error }, OWN)).toBe(true);
  });

  it('counts errors without a source or URL (style and expression errors)', () => {
    expect(
      isOwnMapError({ error: new Error('layers.ruler-fill.paint.fill-color: bad') }, OWN)
    ).toBe(true);
    expect(isOwnMapError({ error: undefined }, OWN)).toBe(true);
  });

  it('ignores errors that only name another site', () => {
    expect(isOwnMapError({ error: new Error('failed: https://example.org/x.png') }, OWN)).toBe(
      false
    );
  });
});
