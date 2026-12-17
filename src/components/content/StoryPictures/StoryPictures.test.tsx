/**
 * StoryPictures tests (issue #17): the strip (order by year distance, ten
 * entries with videos, the Wikimedia thumbnails in turn, a failed picture
 * removed), the gallery (kind filters, paging, Back and Escape), the picture
 * view (its actions, Escape, the close button and where the focus goes) and
 * the overlays as modal dialogs (Tab stays inside, the drawer's keys don't run).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LinkedPicture, LinkedVideo } from '@/api/types';
import { ROW_FLY_DURATION_MS, ROW_FLY_ZOOM } from '@/components/content/AtThisTime/AtThisTime';
import { mobileFlyOffset } from '@/components/content/AtThisTime/AtThisTime.utils';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { wikimediaSources } from '@/utils/wikimediaImage';
import { StoryPictures } from './StoryPictures';
import { GALLERY_PAGE, STRIP_SIZE } from './StoryPictures.utils';

const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => viewport.mobile }));

const image = (file: string): string =>
  `https://upload.wikimedia.org/wikipedia/commons/a/ab/${file}.jpg`;

const BASIL: LinkedPicture = {
  name: 'Basil II',
  kind: 'people',
  image: image('Basil_II'),
  year: 1000,
  wiki: 'Basil II',
  coordinates: [28.97, 41.01],
  localizedNames: Object.assign(Object.create(null) as object, { de: 'Basileios II.' }),
};
const KLEIDION: LinkedPicture = {
  name: 'Battle of Kleidion',
  kind: 'battles',
  image: image('Kleidion'),
  year: 1014,
};
const VASE: LinkedPicture = { name: 'Vase', kind: 'artefacts', image: image('Vase'), year: 600 };
const UNDATED: LinkedPicture = { name: 'Mosaic', kind: 'misc', image: image('Mosaic') };
const FILM: LinkedVideo = {
  name: 'Documentary',
  youtubeId: 'xh5PBN8C-is',
  year: 1005,
  coordinates: [23.1, 41.3],
};

const flyTo = vi.fn();
const setYear = vi.fn();
const stopAutoplay = vi.fn();
const original = {
  map: useMapStore.getState(),
  timeline: useTimelineStore.getState(),
  locale: useUIStore.getState().locale,
};

const tileNames = (testId: string): string[] =>
  screen.getAllByTestId(testId).map((tile) => tile.getAttribute('title') ?? '');

const renderPictures = (
  pictures: readonly LinkedPicture[] = [VASE, BASIL, UNDATED, KLEIDION],
  videos: readonly LinkedVideo[] = [FILM]
) => {
  const onOverlayChange = vi.fn();
  const result = render(
    <StoryPictures
      entityId="byz"
      pictures={pictures}
      videos={videos}
      onOverlayChange={onOverlayChange}
    />
  );
  return { ...result, onOverlayChange };
};

/** Lets every address of a tile's picture fail. */
const failAll = (tile: HTMLElement, file: string): void => {
  for (const _source of wikimediaSources(image(file), 250, { original: false })) {
    const img = within(tile).queryByTestId('story-picture-image');
    if (img) fireEvent.error(img);
  }
};

describe('StoryPictures', () => {
  beforeEach(() => {
    flyTo.mockClear();
    setYear.mockClear();
    stopAutoplay.mockClear();
    useMapStore.setState({ flyTo });
    useTimelineStore.setState({ selectedYear: 1010, setYear, stopAutoplay });
  });

  afterEach(() => {
    useMapStore.setState(original.map);
    useTimelineStore.setState(original.timeline);
    useUIStore.setState({ locale: original.locale });
    viewport.mobile = false;
  });

  describe('strip', () => {
    it('shows the entries nearest to the year first, videos too, one without a year last', () => {
      renderPictures();
      expect(tileNames('strip-tile')).toEqual([
        'Battle of Kleidion',
        'Documentary',
        'Basil II',
        'Vase',
        'Mosaic',
      ]);
      const video = screen.getByRole('button', { name: 'Documentary Video 1005' });
      // A play sign, nothing of YouTube
      expect(video.querySelector('img, iframe')).toBeNull();
      expect(screen.getByRole('region', { name: 'Pictures of this time' })).toBeInTheDocument();
    });

    it('follows the selected year', () => {
      useTimelineStore.setState({ selectedYear: 620 });
      renderPictures();
      expect(tileNames('strip-tile')[0]).toBe('Vase');
    });

    it('keeps its order while paused (hidden), then follows the year again', () => {
      const tree = (paused: boolean) => (
        <StoryPictures
          entityId="byz"
          pictures={[VASE, BASIL, UNDATED, KLEIDION]}
          videos={[FILM]}
          paused={paused}
        />
      );
      const { rerender } = render(tree(true));
      const shown = tileNames('strip-tile');
      act(() => {
        useTimelineStore.setState({ selectedYear: 620 });
      });
      expect(tileNames('strip-tile')).toEqual(shown);
      rerender(tree(false));
      expect(tileNames('strip-tile')[0]).toBe('Vase');
    });

    it(`shows at most ${String(STRIP_SIZE)} pictures`, () => {
      const many = Array.from({ length: 15 }, (_, index): LinkedPicture => ({
        name: `P${String(index)}`,
        kind: 'people',
        image: image(`P${String(index)}`),
        year: 1000 + index,
      }));
      renderPictures(many, []);
      expect(screen.getAllByTestId('strip-tile')).toHaveLength(STRIP_SIZE);
      expect(screen.getByRole('button', { name: /^All 15/ })).toBeInTheDocument();
    });

    it('shows each tile with name, year and a lazy Wikimedia thumbnail at 250', () => {
      renderPictures([BASIL], []);
      const tile = screen.getByRole('button', { name: 'Basil II 1000' });
      const img = within(tile).getByTestId('story-picture-image');
      expect(img).toHaveAttribute('src', wikimediaSources(BASIL.image, 250)[0]);
      expect(img).toHaveAttribute('src', expect.stringContaining('/250px-Basil_II.jpg'));
      expect(img).toHaveAttribute('loading', 'lazy');
      expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
      // The name beside it says what it shows
      expect(img).toHaveAttribute('alt', '');
    });

    it('shows the name in the UI language', () => {
      useUIStore.setState({ locale: 'de' });
      renderPictures([BASIL], []);
      expect(screen.getByRole('button', { name: /^Basileios II\./ })).toBeInTheDocument();
    });

    it('tries the next address and removes a picture none of them loads', () => {
      renderPictures([BASIL, KLEIDION], []);
      const tile = screen.getByRole('button', { name: /^Basil II/ });
      const img = within(tile).getByTestId('story-picture-image');
      fireEvent.error(img);
      // A smaller thumbnail after the first one failed, never the original (no size limit)
      expect(within(tile).getByTestId('story-picture-image')).toHaveAttribute(
        'src',
        expect.stringContaining('/120px-Basil_II.jpg')
      );
      expect(wikimediaSources(BASIL.image, 250, { original: false })).not.toContain(BASIL.image);

      failAll(tile, 'Basil_II');
      expect(screen.queryByRole('button', { name: /^Basil II/ })).not.toBeInTheDocument();
      expect(tileNames('strip-tile')).toEqual(['Battle of Kleidion']);
      expect(screen.getByRole('button', { name: /^All 1/ })).toBeInTheDocument();
    });

    it('shows a story with only videos in the strip, without the empty message', () => {
      renderPictures([], [FILM]);
      expect(tileNames('strip-tile')).toEqual(['Documentary']);
      expect(screen.getByRole('button', { name: /^All 1/ })).toBeInTheDocument();
      expect(screen.queryByTestId('story-pictures-empty')).not.toBeInTheDocument();
    });

    it('says so when no picture is left', () => {
      renderPictures([BASIL], []);
      failAll(screen.getByRole('button', { name: /^Basil II/ }), 'Basil_II');
      expect(screen.getByTestId('story-pictures-empty')).toHaveTextContent('No pictures to show.');
      expect(screen.queryByTestId('story-pictures-all')).not.toBeInTheDocument();
    });
  });

  describe('gallery', () => {
    it('opens with the kind filters that have entries, all first, and the back button focused', () => {
      const { onOverlayChange } = renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));

      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      expect(onOverlayChange).toHaveBeenLastCalledWith(true);
      expect(stopAutoplay).toHaveBeenCalled();
      expect(within(gallery).getByRole('button', { name: 'Back' })).toHaveFocus();
      const filters = within(gallery).getByRole('group', { name: 'Kind of picture' });
      expect(
        within(filters)
          .getAllByRole('button')
          .map((chip) => chip.textContent)
      ).toEqual(['All 5', 'People 1', 'Battles 1', 'Artefacts 1', 'Videos 1', 'Other 1']);
      expect(within(filters).getByRole('button', { name: 'All 5' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(tileNames('gallery-tile')).toEqual([
        'Battle of Kleidion',
        'Documentary',
        'Basil II',
        'Vase',
        'Mosaic',
      ]);
    });

    it('filters by kind', () => {
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Videos 1' }));
      expect(screen.getByRole('button', { name: 'Videos 1' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(tileNames('gallery-tile')).toEqual(['Documentary']);
      expect(
        within(screen.getByTestId('story-gallery')).getByRole('button', {
          name: 'Documentary Video 1005',
        })
      ).toBeInTheDocument();
    });

    it(`shows ${String(GALLERY_PAGE)} entries at a time and focuses the first one added`, () => {
      const many = Array.from({ length: 30 }, (_, index): LinkedPicture => ({
        name: `P${String(index)}`,
        kind: index < 20 ? 'people' : 'cities',
        image: image(`P${String(index)}`),
        year: 1010 + index,
      }));
      renderPictures(many, []);
      fireEvent.click(screen.getByRole('button', { name: /^All 30/ }));
      expect(screen.getAllByTestId('gallery-tile')).toHaveLength(GALLERY_PAGE);

      fireEvent.click(screen.getByRole('button', { name: 'Show more (18 left)' }));
      expect(screen.getAllByTestId('gallery-tile')).toHaveLength(24);
      expect(screen.getAllByTestId('gallery-tile')[12]).toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Show more (6 left)' }));
      expect(screen.getAllByTestId('gallery-tile')).toHaveLength(30);
      expect(screen.queryByTestId('gallery-more')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('gallery-tile')[24]).toHaveFocus();

      // Another kind starts with one page again
      fireEvent.click(screen.getByRole('button', { name: 'People 20' }));
      expect(screen.getAllByTestId('gallery-tile')).toHaveLength(GALLERY_PAGE);
      expect(screen.getByRole('button', { name: 'Show more (8 left)' })).toBeInTheDocument();
    });

    it('drops a kind filter whose last picture failed', () => {
      renderPictures([BASIL, KLEIDION], []);
      fireEvent.click(screen.getByRole('button', { name: /^All 2/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Battles 1' }));
      failAll(screen.getAllByTestId('gallery-tile')[0] as HTMLElement, 'Kleidion');
      expect(screen.queryByRole('button', { name: 'Battles 1' })).not.toBeInTheDocument();
      expect(
        within(screen.getByRole('group', { name: 'Kind of picture' })).getByRole('button', {
          name: 'All 1',
        })
      ).toHaveAttribute('aria-pressed', 'true');
      expect(tileNames('gallery-tile')).toEqual(['Basil II']);
    });

    it.each(['back button', 'Escape'])('closes with the %s and focuses "All"', (how) => {
      const { onOverlayChange } = renderPictures();
      const all = screen.getByRole('button', { name: /^All 5/ });
      fireEvent.click(all);
      const back = screen.getByRole('button', { name: 'Back' });
      if (how === 'Escape') fireEvent.keyDown(back, { key: 'Escape' });
      else fireEvent.click(back);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(onOverlayChange).toHaveBeenLastCalledWith(false);
      expect(all).toHaveFocus();
    });

    it('keeps Escape from reaching the document (the drawer closes on it)', () => {
      const onDocumentKey = vi.fn();
      document.addEventListener('keydown', onDocumentKey);
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Back' }), { key: 'Escape' });
      document.removeEventListener('keydown', onDocumentKey);
      expect(onDocumentKey).not.toHaveBeenCalled();
    });
  });

  describe('picture view', () => {
    it('shows the picture large at 960, with name, year and its actions', () => {
      renderPictures();
      const tile = screen.getByRole('button', { name: 'Basil II 1000' });
      fireEvent.click(tile);

      const view = screen.getByRole('dialog', { name: 'Basil II' });
      expect(stopAutoplay).toHaveBeenCalled();
      const img = within(view).getByRole('img', { name: 'Basil II' });
      expect(img).toHaveAttribute('src', wikimediaSources(BASIL.image, 960)[0]);
      expect(img).toHaveAttribute('src', expect.stringContaining('/960px-Basil_II.jpg'));
      fireEvent.error(img);
      expect(within(view).getByRole('img', { name: 'Basil II' })).toHaveAttribute(
        'src',
        wikimediaSources(BASIL.image, 960)[1]
      );
      expect(within(view).getByText('1000')).toBeInTheDocument();
      expect(within(view).getByRole('link', { name: 'Article' })).toHaveAttribute(
        'href',
        'https://en.wikipedia.org/wiki/Basil_II'
      );
      expect(within(view).getByRole('link', { name: 'Article' })).toHaveAttribute(
        'rel',
        'noopener noreferrer'
      );
      expect(within(view).getByRole('button', { name: 'Show on the map' })).toBeInTheDocument();
      expect(
        within(view).queryByRole('link', { name: 'Watch on YouTube' })
      ).not.toBeInTheDocument();
      expect(within(view).getByRole('button', { name: 'Close the picture' })).toHaveFocus();
    });

    it('offers neither map nor article without a place and a Wikipedia title', () => {
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^Battle of Kleidion/ }));
      const view = screen.getByRole('dialog', { name: 'Battle of Kleidion' });
      expect(
        within(view).queryByRole('button', { name: 'Show on the map' })
      ).not.toBeInTheDocument();
      expect(within(view).queryByRole('link', { name: 'Article' })).not.toBeInTheDocument();
    });

    it('links a video to YouTube without loading anything of YouTube', () => {
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      fireEvent.click(
        within(screen.getByTestId('story-gallery')).getByRole('button', { name: /^Documentary/ })
      );
      const view = screen.getByRole('dialog', { name: 'Documentary' });
      expect(within(view).getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute(
        'href',
        'https://www.youtube.com/watch?v=xh5PBN8C-is'
      );
      expect(view.querySelector('iframe, img')).toBeNull();
    });

    it('"Show on the map" sets the year, flies there and closes view and gallery', () => {
      const { onOverlayChange } = renderPictures();
      const all = screen.getByRole('button', { name: /^All 5/ });
      fireEvent.click(all);
      fireEvent.click(
        within(screen.getByRole('dialog', { name: 'Pictures' })).getByRole('button', {
          name: /^Basil II/,
        })
      );
      fireEvent.click(screen.getByRole('button', { name: 'Show on the map' }));

      expect(setYear).toHaveBeenCalledWith(1000);
      expect(flyTo).toHaveBeenCalledWith({
        longitude: 28.97,
        latitude: 41.01,
        zoom: ROW_FLY_ZOOM,
        duration: ROW_FLY_DURATION_MS,
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(onOverlayChange).toHaveBeenLastCalledWith(false);
      // The gallery tile that opened it is gone: the focus goes to "All"
      expect(all).toHaveFocus();
    });

    it('"Show on the map" on phones shrinks an expanded sheet and flies above it', () => {
      viewport.mobile = true;
      const requests = useUIStore.getState().sheetCollapseRequest;
      renderPictures([BASIL], []);
      fireEvent.click(screen.getByRole('button', { name: /^Basil II/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Show on the map' }));
      expect(flyTo).toHaveBeenCalledWith(
        expect.objectContaining({ offset: mobileFlyOffset(window.innerHeight) })
      );
      expect(useUIStore.getState().sheetCollapseRequest).toBe(requests + 1);
    });

    it('"Show on the map" keeps the year of a picture without one', () => {
      const placed: LinkedPicture = { ...UNDATED, coordinates: [10, 50] };
      renderPictures([placed], []);
      fireEvent.click(screen.getByRole('button', { name: /^Mosaic/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Show on the map' }));
      expect(setYear).not.toHaveBeenCalled();
      expect(flyTo).toHaveBeenCalledWith(expect.objectContaining({ longitude: 10, latitude: 50 }));
    });

    it.each(['close button', 'Escape'])(
      'closes with the %s and focuses the strip tile that opened it',
      (how) => {
        const { onOverlayChange } = renderPictures();
        const tile = screen.getByRole('button', { name: /^Vase/ });
        fireEvent.click(tile);
        const close = screen.getByRole('button', { name: 'Close the picture' });
        if (how === 'Escape') fireEvent.keyDown(close, { key: 'Escape' });
        else fireEvent.click(close);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(onOverlayChange).toHaveBeenLastCalledWith(false);
        expect(tile).toHaveFocus();
      }
    );

    it('opened from the gallery, makes it inert and closes back to the gallery tile', () => {
      const { onOverlayChange } = renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      const tile = within(gallery).getByRole('button', { name: /^Vase/ });
      fireEvent.click(tile);
      expect(gallery).toHaveAttribute('inert');

      fireEvent.keyDown(screen.getByRole('button', { name: 'Close the picture' }), {
        key: 'Escape',
      });
      // Escape closes only the picture view
      expect(screen.getByRole('dialog', { name: 'Pictures' })).toBe(gallery);
      expect(gallery).not.toHaveAttribute('inert');
      expect(onOverlayChange).toHaveBeenLastCalledWith(true);
      expect(tile).toHaveFocus();
    });

    it('tells RulerStory the overlay is closed when it unmounts while open', () => {
      const { onOverlayChange, unmount } = renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^Vase/ }));
      unmount();
      expect(onOverlayChange).toHaveBeenLastCalledWith(false);
    });
  });

  describe('focus', () => {
    it('moves the focus to the next strip tile before a focused tile is removed', () => {
      renderPictures([BASIL, KLEIDION], []);
      const tile = screen.getByRole('button', { name: /^Basil II/ });
      tile.focus();
      failAll(tile, 'Basil_II');
      expect(tile).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Battle of Kleidion/ })).toHaveFocus();
    });

    it('moves the focus to the heading when the focused last strip tile is removed', () => {
      renderPictures([BASIL], []);
      const tile = screen.getByRole('button', { name: /^Basil II/ });
      tile.focus();
      failAll(tile, 'Basil_II');
      expect(screen.getByRole('heading', { name: 'Pictures of this time' })).toHaveFocus();
    });

    it('keeps the focus in the gallery when a focused gallery tile is removed', () => {
      renderPictures([BASIL, KLEIDION], []);
      fireEvent.click(screen.getByRole('button', { name: /^All 2/ }));
      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      const [first, second] = within(gallery).getAllByTestId('gallery-tile') as [
        HTMLElement,
        HTMLElement,
      ];
      second.focus();
      failAll(second, second.title === 'Basil II' ? 'Basil_II' : 'Kleidion');
      expect(second).not.toBeInTheDocument();
      // The tile in front of it: there is none behind it
      expect(first).toHaveFocus();

      first.focus();
      failAll(first, first.title === 'Basil II' ? 'Basil_II' : 'Kleidion');
      expect(within(gallery).getByRole('button', { name: 'Back' })).toHaveFocus();
    });

    it('gives the focus to the heading when the last picture failed in the gallery', () => {
      renderPictures([BASIL], []);
      fireEvent.click(screen.getByRole('button', { name: /^All 1/ }));
      const gallery = screen.getByTestId('story-gallery');
      failAll(within(gallery).getByRole('button', { name: /^Basil II/ }), 'Basil_II');
      expect(screen.queryByTestId('story-pictures-all')).not.toBeInTheDocument();

      fireEvent.click(within(gallery).getByRole('button', { name: 'Back' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Pictures of this time' })).toHaveFocus();
    });
  });

  describe('analytics', () => {
    const gtag = vi.fn<(...args: unknown[]) => void>();
    const sent = (name: string): unknown[] =>
      gtag.mock.calls.filter((call) => call[1] === name).map((call) => call[2]);

    beforeEach(() => {
      gtag.mockClear();
      window.gtag = gtag;
    });

    afterEach(() => {
      delete window.gtag;
    });

    it('story_picture_open names the kind and whether the strip or the gallery opened it', () => {
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^Battle of Kleidion/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Close the picture' }));
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      fireEvent.click(
        within(screen.getByRole('dialog', { name: 'Pictures' })).getByRole('button', {
          name: /^Documentary/,
        })
      );

      expect(sent('story_picture_open')).toEqual([
        { entity_id: 'byz', picture_kind: 'battles', place: 'strip' },
        { entity_id: 'byz', picture_kind: 'videos', place: 'gallery' },
      ]);
      // Opening the gallery is not a picture view
      expect(sent('story_show_on_map')).toEqual([]);
    });

    it('story_show_on_map for "Show on the map" in the picture view', () => {
      renderPictures();
      fireEvent.click(screen.getByRole('button', { name: /^Basil II/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Show on the map' }));

      expect(sent('story_show_on_map')).toEqual([
        { entity_id: 'byz', item_kind: 'people', place: 'picture' },
      ]);
    });
  });

  /**
   * In the drawer: the drawer's header lies in front of the story, and the
   * drawer listens on the document (Escape closes it, Tab wraps around it).
   */
  describe('overlays in the drawer', () => {
    const drawerKeys = vi.fn();
    const renderInDrawer = () => {
      const result = render(
        <div>
          <button type="button">Close the drawer</button>
          <StoryPictures
            entityId="byz"
            pictures={[VASE, BASIL, UNDATED, KLEIDION]}
            videos={[FILM]}
          />
          <button type="button">After the story</button>
        </div>
      );
      return result;
    };

    beforeEach(() => {
      drawerKeys.mockClear();
      document.addEventListener('keydown', drawerKeys);
    });

    afterEach(() => {
      document.removeEventListener('keydown', drawerKeys);
    });

    it('keeps Tab and Shift+Tab in the gallery, then Escape closes only the gallery', () => {
      renderInDrawer();
      fireEvent.click(screen.getByRole('button', { name: /^All 5/ }));
      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      expect(gallery).toHaveAttribute('aria-modal', 'true');
      const back = within(gallery).getByRole('button', { name: 'Back' });
      const tiles = within(gallery).getAllByTestId('gallery-tile');
      const lastTile = tiles[tiles.length - 1] as HTMLElement;
      expect(back).toHaveFocus();

      fireEvent.keyDown(back, { key: 'Tab', shiftKey: true });
      expect(lastTile).toHaveFocus();
      fireEvent.keyDown(lastTile, { key: 'Tab' });
      expect(back).toHaveFocus();
      expect(drawerKeys).not.toHaveBeenCalled();

      fireEvent.keyDown(back, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(drawerKeys).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /^All 5/ })).toHaveFocus();
    });

    it('keeps Tab and Shift+Tab in the picture view, then Escape closes only the view', () => {
      renderInDrawer();
      const tile = screen.getByRole('button', { name: 'Basil II 1000' });
      fireEvent.click(tile);
      const view = screen.getByRole('dialog', { name: 'Basil II' });
      expect(view).toHaveAttribute('aria-modal', 'true');
      const close = within(view).getByRole('button', { name: 'Close the picture' });
      const article = within(view).getByRole('link', { name: 'Article' });
      expect(close).toHaveFocus();

      fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
      expect(article).toHaveFocus();
      fireEvent.keyDown(article, { key: 'Tab' });
      expect(close).toHaveFocus();
      // In between, the browser moves the focus itself; the drawer still does not take the key
      fireEvent.keyDown(close, { key: 'Tab' });
      expect(drawerKeys).not.toHaveBeenCalled();

      fireEvent.keyDown(close, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(drawerKeys).not.toHaveBeenCalled();
      expect(tile).toHaveFocus();
    });
  });
});
