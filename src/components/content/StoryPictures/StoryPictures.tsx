/**
 * StoryPictures (issue #17): "Pictures of this time" in the Story view, as in
 * docs/mockups/empire-story.html (rules in StoryPictures.utils.ts).
 *
 * - The strip: up to ten pictures and videos nearest to the selected year,
 *   each a square with name and year. "All <n>" opens the gallery.
 * - The gallery, over the story panel: kind filters (only kinds with entries),
 *   a grid of twelve entries at a time and "Show more"; Back or Escape closes
 *   it and gives the focus back to "All <n>".
 * - The picture view, over the panel and the gallery: the picture large, its
 *   name and year, and "Show on the map" (sets the year and flies there; only
 *   with a place), "Article" (with a Wikipedia title) and, for a video, "Watch
 *   on YouTube" (a link; nothing of YouTube is loaded). On phones "Show on
 *   the map" also shrinks an expanded bottom sheet to its half height. The
 *   close button or Escape closes it and gives the focus back to the tile
 *   that opened it.
 * - Both overlays are modal dialogs over the story: Tab and Shift+Tab stay in
 *   the top one, and neither Tab nor Escape reaches the drawer's own focus
 *   trap and Escape (which would close the whole drawer). When the opener is
 *   gone (its picture failed), the focus goes to "All <n>", else to the heading;
 *   when none of them can take it (the section is hidden outside the ruler's
 *   lifetime), `onFocusLost` is called, so RulerStory puts it somewhere shown.
 * - While `paused` (hidden) the section keeps the year it showed and does not
 *   follow the timeline (useYearWhileShown); an open gallery keeps its order.
 *
 * Pictures come only from Wikimedia, each tried in the addresses of
 * `wikimediaSources()` in turn; a picture none of them loads is left out of
 * the strip and the gallery. A tile tries only thumbnails (at most 250 pixels
 * wide), never the original file, which has no size limit; only the picture
 * view, opened for one picture, falls back to the original. Accepted with
 * that: a raster original narrower than 120 pixels (the smallest thumbnail
 * Wikimedia delivers, and it delivers none wider than the original) gets no
 * tile, so it is left out too. Such a picture is a small icon rather than a
 * picture of the time, and a tile would show it scaled up. Videos have no
 * picture (no YouTube thumbnails): their tile shows a play sign.
 *
 * The overlays are rendered into `overlayHost` (an element RulerStory puts
 * over the whole story), and `onOverlayChange` tells RulerStory when one is
 * open, so it makes the story behind it inert. Opening a tile ends autoplay,
 * which would otherwise reorder the pictures under the visitor.
 *
 * Analytics: opening a picture view sends `story_picture_open` (its kind, and
 * whether it was opened from the strip or the gallery); "Show on the map" sends
 * `story_show_on_map` with `place: 'picture'`.
 */

import type React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { trackEvent } from '@/analytics/trackEvent';
import type { LinkedPicture, LinkedVideo } from '@/api/types';
import { ROW_FLY_DURATION_MS, ROW_FLY_ZOOM } from '@/components/content/AtThisTime/AtThisTime';
import { nameIn } from '@/components/content/AtThisTime/AtThisTime.utils';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useYearWhileShown } from '@/hooks/useYearWhileShown';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { isShown } from '@/utils/focusable';
import { mobileFlyOffset } from '@/utils/mobileFlyOffset';
import { wikimediaSources } from '@/utils/wikimediaImage';
import { formatYearForDisplay } from '@/utils/yearUtils';
import styles from './StoryPictures.module.css';
import {
  GALLERY_PAGE,
  TILE_WIDTH,
  VIEW_WIDTH,
  type GalleryEntry,
  type GalleryKind,
  galleryEntries,
  galleryList,
  kindCounts,
  stripEntries,
  wikipediaArticleUrl,
  youtubeWatchUrl,
} from './StoryPictures.utils';

export interface StoryPicturesProps {
  /** The dataset id of the entity whose story this is, for the analytics events. */
  entityId: string;
  /** The entity's linked pictures (`pictures` of LinkedStoryItems). */
  pictures: readonly LinkedPicture[];
  /** The entity's linked videos (`videos` of LinkedStoryItems). */
  videos: readonly LinkedVideo[];
  /** Where the gallery and the picture view are rendered; inline when absent. */
  overlayHost?: HTMLElement | null;
  /** Called with `true` when the gallery or the picture view opens, `false` when both are closed. */
  onOverlayChange?: (open: boolean) => void;
  /** The section is hidden: it keeps its strip and does not follow the year. */
  paused?: boolean;
  /** Called when an overlay closed and nothing of the section can take the focus back. */
  onFocusLost?: () => void;
}

const KIND_LABEL_KEYS: Record<GalleryKind, string> = {
  people: 'story.pictures.kinds.people',
  battles: 'story.pictures.kinds.battles',
  artefacts: 'story.pictures.kinds.artefacts',
  cities: 'story.pictures.kinds.cities',
  sources: 'story.pictures.kinds.sources',
  videos: 'story.pictures.kinds.videos',
  misc: 'story.pictures.kinds.misc',
};

/** What the overlays' Tab key moves between. */
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The keys of an overlay (`event.currentTarget`): Escape calls `close`, and
 * Tab and Shift+Tab wrap around inside it. Neither reaches the document, where
 * the drawer closes on Escape and wraps Tab around the whole drawer.
 */
function onOverlayKeyDown(event: React.KeyboardEvent<HTMLElement>, close: () => void): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (event.key !== 'Tab') return;
  event.stopPropagation();
  const focusable = event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    return;
  }
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

interface WikimediaImageProps {
  image: string;
  width: number;
  /** Whether the original file may be tried after the thumbnail (see `wikimediaSources()`). */
  original?: boolean;
  alt: string;
  className?: string | undefined;
  lazy?: boolean;
  /** Called once when none of the picture's addresses loaded. */
  onFailed?: () => void;
}

/** A Wikimedia picture: each address of `wikimediaSources()` in turn, nothing when none loads. */
function WikimediaImage({
  image,
  width,
  original = true,
  alt,
  className,
  lazy = false,
  onFailed,
}: WikimediaImageProps): React.ReactElement | null {
  const sources = useMemo(
    () => wikimediaSources(image, width, { original }),
    [image, width, original]
  );
  const [failedCount, setFailedCount] = useState(0);
  const source = sources[failedCount];
  if (source === undefined) return null;
  return (
    <img
      className={className}
      src={source}
      alt={alt}
      loading={lazy ? 'lazy' : 'eager'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (failedCount + 1 >= sources.length) onFailed?.();
        setFailedCount((count) => count + 1);
      }}
      data-testid="story-picture-image"
    />
  );
}

/** The play sign of a video tile (videos have no picture). */
function PlaySign(): React.ReactElement {
  return (
    <svg className={styles['play']} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="11" fill="currentColor" opacity="0.18" />
      <path d="M9.5 7.5v9l7-4.5z" fill="currentColor" />
    </svg>
  );
}

interface TileProps {
  entry: GalleryEntry;
  locale: string;
  className: string | undefined;
  testId: string;
  onOpen: (entry: GalleryEntry, opener: HTMLElement) => void;
  /** Called when the picture failed; the tile is removed then. */
  onFailed: (key: string, tile: HTMLElement | null) => void;
}

/**
 * Before a tile that has the focus is removed (its picture failed): the focus
 * goes to the element behind it, else in front of it, else to `fallback`.
 * Removed with the focus, the tile would leave it on the page, outside the
 * gallery dialog, whose Tab trap would then no longer get the keys.
 */
function moveFocusFromFailedTile(tile: HTMLElement | null, fallback: HTMLElement | null): void {
  if (!tile?.contains(document.activeElement)) return;
  const neighbour = tile.nextElementSibling ?? tile.previousElementSibling;
  (neighbour instanceof HTMLElement ? neighbour : fallback)?.focus();
}

/** A square with the picture (or a play sign), the name and the year. */
function Tile({
  entry,
  locale,
  className,
  testId,
  onOpen,
  onFailed,
}: TileProps): React.ReactElement {
  const { t } = useTranslation();
  const tileRef = useRef<HTMLButtonElement>(null);
  const name = nameIn(entry.record, locale);
  const { year } = entry.record;
  return (
    <button
      ref={tileRef}
      type="button"
      className={className}
      title={name}
      onClick={(event) => onOpen(entry, event.currentTarget)}
      data-testid={testId}
    >
      <span className={styles['photo']}>
        {entry.type === 'picture' ? (
          // The name beside it says what the picture shows, so it has no alt text of its own
          <WikimediaImage
            image={entry.record.image}
            width={TILE_WIDTH}
            original={false}
            alt=""
            className={styles['photoImage']}
            lazy
            onFailed={() => onFailed(entry.key, tileRef.current)}
          />
        ) : (
          <PlaySign />
        )}
      </span>
      {/* The spaces keep the parts apart in the button's accessible name */}
      <span className={styles['tileName']}>{name}</span>{' '}
      {entry.type === 'video' && (
        <>
          <span className={styles['srOnly']}>{t('story.pictures.video')}</span>{' '}
        </>
      )}
      {year !== undefined && (
        <span className={styles['tileYear']}>{formatYearForDisplay(year)}</span>
      )}
    </button>
  );
}

interface GalleryProps {
  entries: readonly GalleryEntry[];
  year: number;
  locale: string;
  inert: boolean;
  onBack: () => void;
  onOpen: (entry: GalleryEntry, opener: HTMLElement) => void;
  onFailed: (key: string) => void;
}

function Gallery({
  entries,
  year,
  locale,
  inert,
  onBack,
  onOpen,
  onFailed,
}: GalleryProps): React.ReactElement {
  const { t } = useTranslation();
  const [chosenKind, setChosenKind] = useState<GalleryKind | null>(null);
  const [shown, setShown] = useState(GALLERY_PAGE);
  const backRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const focusTile = useRef<number | null>(null);
  const titleId = useId();

  const counts = kindCounts(entries);
  // A kind whose last picture failed to load is no filter any more
  const kind = counts.some((count) => count.kind === chosenKind) ? chosenKind : null;
  const list = galleryList(entries, kind, year);
  const left = list.length - shown;

  useEffect(() => {
    backRef.current?.focus();
  }, []);

  // "Show more" hands the focus to the first tile it added
  useEffect(() => {
    const index = focusTile.current;
    if (index === null) return;
    focusTile.current = null;
    gridRef.current?.querySelectorAll<HTMLElement>('[data-testid="gallery-tile"]')[index]?.focus();
  }, [shown]);

  const tileFailed = (key: string, tile: HTMLElement | null): void => {
    moveFocusFromFailedTile(tile, backRef.current);
    onFailed(key);
  };

  const selectKind = (next: GalleryKind | null): void => {
    setChosenKind(next);
    setShown(GALLERY_PAGE);
  };

  const chip = (id: GalleryKind | null, count: number): React.ReactElement => (
    <button
      key={id ?? 'all'}
      type="button"
      className={`${styles['chip'] ?? ''} ${kind === id ? (styles['chipActive'] ?? '') : ''}`}
      aria-pressed={kind === id}
      onClick={() => selectKind(id)}
      data-testid={`gallery-kind-${id ?? 'all'}`}
    >
      {t('story.pictures.chip', {
        kind: t(id === null ? 'story.pictures.kinds.all' : KIND_LABEL_KEYS[id]),
        number: count,
      })}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={styles['gallery']}
      inert={inert}
      onKeyDown={(event) => onOverlayKeyDown(event, onBack)}
      data-testid="story-gallery"
    >
      <header className={styles['galleryHeader']}>
        <button
          ref={backRef}
          type="button"
          className={styles['back']}
          onClick={onBack}
          data-testid="gallery-back"
        >
          <span aria-hidden="true">‹ </span>
          {t('story.pictures.back')}
        </button>
        <h2 id={titleId} className={styles['galleryTitle']}>
          {t('story.pictures.gallery')}
        </h2>
      </header>
      <div className={styles['galleryBody']}>
        <div role="group" aria-label={t('story.pictures.filter')} className={styles['chips']}>
          {chip(null, entries.length)}
          {counts.map(({ kind: id, count }) => chip(id, count))}
        </div>
        <div ref={gridRef} className={styles['grid']}>
          {list.slice(0, shown).map((entry) => (
            <Tile
              key={entry.key}
              entry={entry}
              locale={locale}
              className={styles['gridTile']}
              testId="gallery-tile"
              onOpen={onOpen}
              onFailed={tileFailed}
            />
          ))}
          {left > 0 && (
            <button
              type="button"
              className={styles['showMore']}
              onClick={() => {
                focusTile.current = shown;
                setShown((count) => count + GALLERY_PAGE);
              }}
              data-testid="gallery-more"
            >
              {t('story.pictures.showMore', { number: left })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface PictureViewProps {
  entry: GalleryEntry;
  locale: string;
  onClose: () => void;
  onShowOnMap: () => void;
}

function PictureView({
  entry,
  locale,
  onClose,
  onShowOnMap,
}: PictureViewProps): React.ReactElement {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { record } = entry;
  const name = nameIn(record, locale);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={styles['viewer']}
      onKeyDown={(event) => onOverlayKeyDown(event, onClose)}
      data-testid="picture-view"
    >
      <button
        ref={closeRef}
        type="button"
        className={styles['close']}
        aria-label={t('story.pictures.close')}
        onClick={onClose}
        data-testid="picture-view-close"
      >
        <span aria-hidden="true">×</span>
      </button>
      <div className={styles['stage']}>
        {entry.type === 'picture' ? (
          <WikimediaImage
            key={entry.key}
            image={entry.record.image}
            width={VIEW_WIDTH}
            alt={name}
            className={styles['largeImage']}
          />
        ) : (
          <>
            <PlaySign />
            <span className={styles['srOnly']}>{t('story.pictures.video')}</span>
          </>
        )}
      </div>
      <h2 id={titleId} className={styles['viewerTitle']}>
        {name}
      </h2>
      {record.year !== undefined && (
        <p className={styles['viewerYear']}>{formatYearForDisplay(record.year)}</p>
      )}
      <div className={styles['actions']}>
        {record.coordinates && (
          <button
            type="button"
            className={`${styles['action'] ?? ''} ${styles['actionPrimary'] ?? ''}`}
            onClick={onShowOnMap}
            data-testid="picture-view-map"
          >
            {t('story.pictures.showOnMap')}
          </button>
        )}
        {entry.type === 'video' && (
          <a
            className={`${styles['action'] ?? ''} ${styles['actionPrimary'] ?? ''}`}
            href={youtubeWatchUrl(entry.record.youtubeId)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="picture-view-youtube"
          >
            {t('story.pictures.youtube')}
          </a>
        )}
        {record.wiki !== undefined && (
          <a
            className={styles['action']}
            href={wikipediaArticleUrl(record.wiki)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="picture-view-article"
          >
            {t('story.pictures.article')}
          </a>
        )}
      </div>
    </div>
  );
}

export function StoryPictures({
  entityId,
  pictures,
  videos,
  overlayHost,
  onOverlayChange,
  paused = false,
  onFocusLost,
}: StoryPicturesProps): React.ReactElement {
  const { t } = useTranslation();
  const year = useYearWhileShown(paused);
  const setYear = useTimelineStore((s) => s.setYear);
  const stopAutoplay = useTimelineStore((s) => s.stopAutoplay);
  // An overlay makes the story under it inert, its Pause too: it ends a play
  const stopStoryPlay = useTimelineStore((s) => s.stopStoryPlay);
  const flyTo = useMapStore((s) => s.flyTo);
  const locale = useUIStore((s) => s.locale);
  const collapseSheet = useUIStore((s) => s.collapseSheet);
  const isMobile = useIsMobile();
  const headingId = useId();

  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [viewing, setViewing] = useState<GalleryEntry | null>(null);
  const allRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  /** Where the focus goes once the overlays closed: the opener, else `fallbackFocus()`. */
  const restoreFocus = useRef<HTMLElement | null>(null);
  /** "All <n>", or the heading once no picture is left (the last one failed in an overlay). */
  const fallbackFocus = (): HTMLElement | null => allRef.current ?? headingRef.current;

  const entries = useMemo(
    () => galleryEntries(pictures, videos).filter((entry) => !failed.has(entry.key)),
    [pictures, videos, failed]
  );
  const strip = stripEntries(entries, year);

  // Closing the panel or another ruler while an overlay is open ends the inert story
  const overlayChange = useRef(onOverlayChange);
  useEffect(() => {
    overlayChange.current = onOverlayChange;
  }, [onOverlayChange]);
  useEffect(() => () => overlayChange.current?.(false), []);
  const focusLost = useRef(onFocusLost);
  useEffect(() => {
    focusLost.current = onFocusLost;
  }, [onFocusLost]);

  /** Opens or closes the overlays; RulerStory changes the story's inertness in the same render. */
  const showOverlays = (gallery: boolean, entry: GalleryEntry | null): void => {
    setGalleryOpen(gallery);
    setViewing(entry);
    onOverlayChange?.(gallery || entry !== null);
  };

  useEffect(() => {
    const target = restoreFocus.current;
    if (target === null) return;
    restoreFocus.current = null;
    // The opener, else "All" or the heading; none of them while the section is hidden
    const next = [target, allRef.current, headingRef.current].find(
      (element): element is HTMLElement => element !== null && isShown(element)
    );
    if (next) next.focus();
    else focusLost.current?.();
  }, [galleryOpen, viewing]);

  const markFailed = (key: string): void => {
    setFailed((previous) => (previous.has(key) ? previous : new Set(previous).add(key)));
  };

  const stripTileFailed = (key: string, tile: HTMLElement | null): void => {
    // "All <n>" stays while another picture is left
    moveFocusFromFailedTile(tile, entries.length > 1 ? allRef.current : headingRef.current);
    markFailed(key);
  };

  const openGallery = (): void => {
    stopAutoplay();
    stopStoryPlay();
    showOverlays(true, null);
  };

  const closeGallery = (): void => {
    restoreFocus.current = fallbackFocus();
    showOverlays(false, null);
  };

  const openPicture = (entry: GalleryEntry, from: HTMLElement): void => {
    stopAutoplay();
    stopStoryPlay();
    trackEvent('story_picture_open', {
      entity_id: entityId,
      picture_kind: entry.kind,
      place: galleryOpen ? 'gallery' : 'strip',
    });
    opener.current = from;
    showOverlays(galleryOpen, entry);
  };

  const closePicture = (): void => {
    restoreFocus.current = opener.current ?? fallbackFocus();
    showOverlays(galleryOpen, null);
  };

  const showOnMap = (): void => {
    if (!viewing?.record.coordinates) return;
    const [longitude, latitude] = viewing.record.coordinates;
    if (viewing.record.year !== undefined) setYear(viewing.record.year);
    // An expanded sheet covers the whole map; the offset is for the half-height one
    if (isMobile) collapseSheet();
    trackEvent('story_show_on_map', {
      entity_id: entityId,
      item_kind: viewing.kind,
      place: 'picture',
    });
    flyTo({
      longitude,
      latitude,
      zoom: ROW_FLY_ZOOM,
      duration: ROW_FLY_DURATION_MS,
      ...(isMobile ? { offset: mobileFlyOffset(window.innerHeight) } : {}),
    });
    // The map is what the visitor wants to see now: both overlays close
    restoreFocus.current = opener.current ?? fallbackFocus();
    showOverlays(false, null);
  };

  const overlays = (
    <>
      {galleryOpen && (
        <Gallery
          entries={entries}
          year={year}
          locale={locale}
          inert={viewing !== null}
          onBack={closeGallery}
          onOpen={openPicture}
          onFailed={markFailed}
        />
      )}
      {viewing && (
        <PictureView
          entry={viewing}
          locale={locale}
          onClose={closePicture}
          onShowOnMap={showOnMap}
        />
      )}
    </>
  );

  return (
    <section className={styles['section']} aria-labelledby={headingId} data-testid="story-pictures">
      <div className={styles['headingRow']}>
        {/* tabIndex -1: the focus can come back here when no picture is left */}
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles['heading']}>
          {t('story.pictures.title')}
        </h2>
        {entries.length > 0 && (
          <button
            ref={allRef}
            type="button"
            className={styles['all']}
            aria-describedby={headingId}
            onClick={openGallery}
            data-testid="story-pictures-all"
          >
            {t('story.pictures.all', { number: entries.length })}
          </button>
        )}
      </div>
      {strip.length === 0 ? (
        <p className={styles['empty']} data-testid="story-pictures-empty">
          {t('story.pictures.empty')}
        </p>
      ) : (
        <div className={styles['strip']} data-testid="story-pictures-strip">
          {strip.map((entry) => (
            <Tile
              key={entry.key}
              entry={entry}
              locale={locale}
              className={styles['stripTile']}
              testId="strip-tile"
              onOpen={openPicture}
              onFailed={stripTileFailed}
            />
          ))}
        </div>
      )}
      {overlayHost ? createPortal(overlays, overlayHost) : overlays}
    </section>
  );
}
