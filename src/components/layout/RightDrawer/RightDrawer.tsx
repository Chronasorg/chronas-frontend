/**
 * RightDrawer Component
 *
 * A sliding panel from the right side of the screen (25% width) for displaying
 * detailed content about provinces or markers.
 *
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.10, 10.2, 10.4, 10.5
 */

import React, { useEffect, useRef, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUIStore, type DrawerContent } from '@/stores/uiStore';
import { useMapStore, getOwnProvinceData } from '@/stores/mapStore';
import { ProvinceDrawerContent } from '@/components/content/ProvinceDrawerContent/ProvinceDrawerContent';
import { MarkerDrawerContent } from '@/components/content/MarkerDrawerContent/MarkerDrawerContent';
import { ArticleIframe } from '@/components/content/ArticleIframe/ArticleIframe';
import { SectionErrorBoundary } from '@/components/global/ErrorBoundary';
import { useIsMobile } from '@/hooks/useIsMobile';
import { getOwn } from '@/utils/ownProperty';
import { isShown } from '@/utils/focusable';
import styles from './RightDrawer.module.css';

/** Vertical distance (px) a swipe on the mobile sheet must travel to count */
const SHEET_SWIPE_THRESHOLD = 50;

export interface RightDrawerProps {
  /** Whether the drawer is open */
  isOpen: boolean;
  /** Content to display */
  content: DrawerContent | null;
  /** The number of the selection (uiStore's `rightDrawerSelection`), for the ruler tab */
  selection?: number;
  /** Callback when close is requested */
  onClose: () => void;
}

/**
 * Gets the title to display in the drawer header based on content type
 */
function getDrawerTitle(content: DrawerContent | null): string {
  if (!content) return '';

  switch (content.type) {
    case 'area':
      return content.provinceName;
    case 'marker':
      return content.marker.name;
    case 'epic':
      return content.epicName;
    default:
      return '';
  }
}

/**
 * RightDrawer component - sliding panel from the right edge of the screen.
 *
 * Features:
 * - 25% viewport width (Requirement 4.1)
 * - 300ms slide animation (Requirement 4.2)
 * - Close button in header (Requirement 4.3)
 * - Header with title (Requirement 4.4)
 * - Scrollable content area (Requirement 4.5)
 * - Escape key to close (Requirement 4.6, 10.4)
 * - Shadow on left edge (Requirement 4.7)
 * - ARIA attributes for accessibility (Requirement 4.10, 10.5)
 * - Focus trap when open (Requirement 10.2)
 */
export const RightDrawer: React.FC<RightDrawerProps> = ({
  isOpen,
  content,
  selection,
  onClose,
}) => {
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const { t } = useTranslation();

  // Resize state (US-3.2)
  const [drawerWidth, setDrawerWidth] = useState('35%');
  const [isDragging, setIsDragging] = useState(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);

  // Mobile bottom sheet: half height by default, full height when expanded.
  // Collapses again whenever the drawer closes, and on collapseSheet() (a map
  // action of the content, which must show the map above the sheet).
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (!isOpen) setSheetExpanded(false);
  }
  const sheetCollapseRequest = useUIStore((s) => s.sheetCollapseRequest);
  const [seenCollapseRequest, setSeenCollapseRequest] = useState(sheetCollapseRequest);
  if (seenCollapseRequest !== sheetCollapseRequest) {
    setSeenCollapseRequest(sheetCollapseRequest);
    setSheetExpanded(false);
  }
  const isMobile = useIsMobile();
  const sheetSwipeStartY = useRef<number | null>(null);
  const sheetSwiped = useRef(false);

  // Get metadata and province data from mapStore for rendering content
  const metadata = useMapStore((state) => state.metadata);
  const currentAreaData = useMapStore((state) => state.currentAreaData);

  // Drag handle resize handlers (US-3.2)
  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartX.current = e.clientX;
    dragStartWidth.current = drawerRef.current?.getBoundingClientRect().width ?? window.innerWidth * 0.5;
  }, []);

  useEffect(() => {
    if (!isDragging) return undefined;

    const handleDragMove = (e: MouseEvent) => {
      const delta = dragStartX.current - e.clientX;
      const newWidth = Math.max(300, Math.min(window.innerWidth * 0.8, dragStartWidth.current + delta));
      setDrawerWidth(`${String(newWidth)}px`);
    };

    const handleDragEnd = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleDragMove);
    document.addEventListener('mouseup', handleDragEnd);
    return () => {
      document.removeEventListener('mousemove', handleDragMove);
      document.removeEventListener('mouseup', handleDragEnd);
    };
  }, [isDragging]);

  // Bottom-sheet swipe on the grab bar or header. Phones only: on desktop the
  // drawer is a side panel and a vertical mouse drag must not close it.
  const handleSheetPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!isMobile) return;
      sheetSwipeStartY.current = e.clientY;
      sheetSwiped.current = false;
    },
    [isMobile]
  );

  const handleSheetPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const startY = sheetSwipeStartY.current;
      sheetSwipeStartY.current = null;
      if (startY === null) return;
      const deltaY = e.clientY - startY;
      if (Math.abs(deltaY) < SHEET_SWIPE_THRESHOLD) return;
      sheetSwiped.current = true;
      if (deltaY < 0) {
        setSheetExpanded(true);
      } else if (sheetExpanded) {
        setSheetExpanded(false);
      } else {
        onClose();
      }
    },
    [sheetExpanded, onClose]
  );

  const handleSheetHandleClick = useCallback(() => {
    // A swipe that ends on the handle also fires click; it was already handled
    if (sheetSwiped.current) {
      sheetSwiped.current = false;
      return;
    }
    setSheetExpanded((expanded) => !expanded);
  }, []);

  // Handle Escape key to close drawer (Requirement 4.6, 10.4)
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        onClose();
      }
    },
    [isOpen, onClose]
  );

  // Focus trap implementation (Requirement 10.2)
  const handleFocusTrap = useCallback(
    (event: KeyboardEvent) => {
      if (!isOpen || event.key !== 'Tab' || !drawerRef.current) return;

      // Not those in a hidden panel or behind an open overlay: the browser skips them
      const focusableElements = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter(isShown);

      if (focusableElements.length === 0) return;

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      // Safety check for undefined elements
      if (!firstElement || !lastElement) return;

      if (event.shiftKey) {
        // Shift + Tab: if on first element, go to last
        if (document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        }
      } else {
        // Tab: if on last element, go to first
        if (document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    },
    [isOpen]
  );

  // Set up keyboard event listeners
  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keydown', handleFocusTrap);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keydown', handleFocusTrap);
    };
  }, [handleKeyDown, handleFocusTrap]);

  // Focus management: focus close button when opening, restore focus when closing
  useEffect(() => {
    if (isOpen) {
      // Store the currently focused element
      previousActiveElement.current = document.activeElement as HTMLElement;
      // Focus the close button after animation starts
      const timeoutId = setTimeout(() => {
        closeButtonRef.current?.focus();
      }, 50);
      return () => clearTimeout(timeoutId);
    }
    // Restore focus to the previously focused element when closing
    if (previousActiveElement.current) {
      previousActiveElement.current.focus();
      previousActiveElement.current = null;
    }
    return undefined;
  }, [isOpen]);

  const title = getDrawerTitle(content);
  const storyName = isMobile && content?.type === 'area' && content.storyRulerId
    ? getOwn(metadata?.ruler, content.storyRulerId)?.name
    : undefined;

  // Safe CSS class access
  const drawerClass = styles['drawer'] ?? '';
  const openClass = styles['open'] ?? '';
  const closedClass = styles['closed'] ?? '';
  const headerClass = styles['header'] ?? '';
  const titleClass = styles['title'] ?? '';
  const closeButtonClass = styles['closeButton'] ?? '';
  const contentClass = styles['content'] ?? '';
  const contentInnerClass = styles['contentInner'] ?? '';
  const placeholderClass = styles['placeholder'] ?? '';
  const placeholderNoteClass = styles['placeholderNote'] ?? '';
  const emptyStateClass = styles['emptyState'] ?? '';

  const draggingClass = styles['dragging'] ?? '';

  return (
    <aside
      ref={drawerRef}
      data-testid="right-drawer"
      className={`${drawerClass} ${isOpen ? openClass : closedClass} ${isDragging ? draggingClass : ''} ${sheetExpanded ? styles['sheetExpanded'] ?? '' : ''}`}
      style={isOpen ? { width: drawerWidth } : undefined}
      role="complementary"
      aria-label={t('drawer.detailsPanel')}
      aria-hidden={!isOpen}
    >
      {/* Drag handle for resizing (US-3.2) */}
      {isOpen && (
        <div
          className={styles['dragHandle'] ?? ''}
          onMouseDown={handleDragStart}
          data-testid="right-drawer-drag-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('drawer.resizePanel')}
        />
      )}
      {/* Bottom-sheet grab bar, rendered on phones only: hidden by CSS it would
          still count for the focus trap, which cannot tell it is not shown */}
      {isOpen && isMobile && (
        <button
          type="button"
          className={styles['sheetHandle'] ?? ''}
          onClick={handleSheetHandleClick}
          onPointerDown={handleSheetPointerDown}
          onPointerUp={handleSheetPointerUp}
          aria-label={
            sheetExpanded
              ? t('drawer.shrinkPanel', 'Shrink panel')
              : t('drawer.expandPanel', 'Expand panel')
          }
          aria-expanded={sheetExpanded}
          data-testid="right-drawer-sheet-handle"
        />
      )}
      {/* Header with title and close button (Requirements 4.3, 4.4) */}
      <header
        className={headerClass}
        onPointerDown={handleSheetPointerDown}
        onPointerUp={handleSheetPointerUp}
      >
        {/* Translation tools can replace the text node. On close or selection change,
            replace the heading as a unit so React never removes a detached child. */}
        <h2
          key={JSON.stringify([storyName, title])}
          className={titleClass}
          data-testid="right-drawer-title"
        >
          {storyName ?? title}
          {storyName && <small className={styles['province']}>{title}</small>}
        </h2>
        <button
          ref={closeButtonRef}
          type="button"
          className={closeButtonClass}
          onClick={onClose}
          aria-label={t('drawer.closePanel', 'Close panel')}
          data-testid="right-drawer-close"
        >
          <span aria-hidden="true">×</span>
        </button>
      </header>

      {/* Scrollable content area (Requirement 4.5) */}
      <div className={contentClass} data-testid="right-drawer-content">
        {content ? (
          // Content that fails to render leaves the drawer (and its close button) working
          <SectionErrorBoundary
            name="right drawer"
            resetKey={content}
            fallback={
              <div className={emptyStateClass}>
                <p>{t('drawer.contentUnavailable', 'This content could not be shown.')}</p>
              </div>
            }
          >
            <div className={contentInnerClass}>
              {/* Render ProvinceDrawerContent for area type */}
              {content.type === 'area' && (() => {
                const provinceData = getOwnProvinceData(currentAreaData, content.provinceId);
                if (provinceData) {
                  return (
                    <ProvinceDrawerContent
                      provinceId={content.provinceId}
                      provinceData={provinceData}
                      metadata={metadata}
                      {...(selection !== undefined ? { selection } : {})}
                      {...(content.wikiUrl ? { wikiUrl: content.wikiUrl } : {})}
                      {...(content.storyRulerId !== undefined
                        ? { storyRulerId: content.storyRulerId }
                        : {})}
                    />
                  );
                }
                // No province data — show Wikipedia article directly if URL available
                if (content.wikiUrl) {
                  return (
                    <ArticleIframe
                      url={content.wikiUrl}
                      title={t('drawer.wikiArticleFor', { name: content.provinceName })}
                    />
                  );
                }
                return (
                  <div className={placeholderClass}>
                    <p>{t('drawer.province', { name: content.provinceName })}</p>
                    <p className={placeholderNoteClass}>
                      {t('drawer.provinceDataNotAvailable', 'Province data not available for this selection.')}
                    </p>
                  </div>
                );
              })()}
              {/* Render MarkerDrawerContent for marker type */}
              {content.type === 'marker' && (
                <MarkerDrawerContent marker={content.marker} />
              )}
              {/* Render ArticleIframe for epic type (Requirement 6.3) */}
              {content.type === 'epic' && (
                <ArticleIframe
                  url={content.wikiUrl}
                  title={t('drawer.wikiArticleEpic', { name: content.epicName })}
                />
              )}
            </div>
          </SectionErrorBoundary>
        ) : (
          <div className={emptyStateClass}>
            <p>{t('drawer.noContent', 'No content selected')}</p>
          </div>
        )}
      </div>
    </aside>
  );
};

export default RightDrawer;
