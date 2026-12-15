/**
 * Sidebar Component
 *
 * The main navigation container that renders the vertical icon menu.
 * Integrates with useUIStore and useNavigationStore.
 *
 * Requirements: 1.1-1.6, 7.1-7.5, 10.1, 10.3, 10.4
 */

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Logo } from '../Logo';
import { NavItem } from '../NavItem';
import { SocialLinks } from '../SocialLinks';
import { getNavItemsBySection, type NavItemConfig } from '../navConfig';
import { useUIStore } from '../../../stores/uiStore';
import { useNavigationStore, type DrawerContent } from '../../../stores/navigationStore';
import { useMapStore } from '../../../stores/mapStore';
import { useTimelineStore } from '../../../stores/timelineStore';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { clearURLParams } from '../../../utils/urlStateUtils';
import { trackEvent } from '../../../analytics/trackEvent';
import styles from './Sidebar.module.css';

export interface SidebarProps {
  /** Whether the sidebar is open (for mobile responsive behavior) */
  isOpen?: boolean;
  /** Callback when sidebar toggle is requested */
  onToggle?: () => void;
  /** Additional CSS class name */
  className?: string;
  /** Test ID for testing */
  testId?: string;
}

/**
 * Sidebar component - the main navigation container.
 * Renders the logo and the navigation items.
 */
export const Sidebar: React.FC<SidebarProps> = ({
  isOpen = true,
  onToggle,
  className,
  testId = 'navigation-sidebar',
}) => {
  const { t } = useTranslation();
  const { theme } = useUIStore();
  const { toggleDrawer, drawerOpen, drawerContent } = useNavigationStore();
  const currentAreaData = useMapStore((s) => s.currentAreaData);
  const openRightDrawer = useUIStore((s) => s.openRightDrawer);

  const topItems = getNavItemsBySection('top');
  const bottomItems = getNavItemsBySection('bottom');

  const isMobile = useIsMobile();

  /**
   * Toggle a menu drawer (Layers, Search, Settings).
   * Phones: the right drawer is a bottom sheet that lies above the menu drawer
   * and would cover its lower half, so opening a menu drawer closes the sheet
   * first, the way its close button does (drawer state and the URL's type/value).
   */
  const toggleMenuDrawer = useCallback(
    (content: DrawerContent) => {
      const opens = !(drawerOpen && drawerContent === content);
      if (isMobile && opens) {
        const ui = useUIStore.getState();
        if (ui.rightDrawerOpen) {
          ui.closeRightDrawer();
          clearURLParams(['type', 'value']);
        }
      }
      toggleDrawer(content);
    },
    [toggleDrawer, drawerOpen, drawerContent, isMobile]
  );

  /**
   * Handle navigation item click.
   * Routes to path or triggers action based on item configuration.
   */
  const handleItemClick = useCallback(
    (item: NavItemConfig) => {
      if (item.action) {
        switch (item.action) {
          case 'layers':
            toggleMenuDrawer('layers');
            break;
          case 'collections':
            toggleMenuDrawer('collections');
            break;
          case 'settings':
            toggleMenuDrawer('settings');
            break;
          case 'search':
            toggleMenuDrawer('search');
            break;
          case 'random': {
            // Pick a random province from area data and open its Wikipedia article
            if (currentAreaData) {
              const keys = Object.keys(currentAreaData);
              if (keys.length > 0) {
                const randomKey = keys[Math.floor(Math.random() * keys.length)];
                if (randomKey) {
                  const wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(randomKey.replace(/ /g, '_'))}`;
                  openRightDrawer({
                    type: 'area',
                    provinceId: randomKey,
                    provinceName: randomKey,
                    wikiUrl,
                  });
                }
              }
            }
            break;
          }
          case 'play': {
            // Issue #20: sidebar Play opens the autoplay menu (or stops autoplay if active)
            const ts = useTimelineStore.getState();
            if (ts.isAutoplayActive) {
              ts.stopAutoplay();
            } else {
              ts.toggleAutoplayMenu();
            }
            break;
          }
          case 'help':
            useUIStore.getState().toggleBanner();
            break;
          case 'info':
            useUIStore.getState().openInfoDialog();
            break;
          case 'support':
            // Issue #53: opens the Support Chronas (Patreon) dialog
            useUIStore.getState().openSupportDialog();
            trackEvent('support_open');
            break;
        }
      }
    },
    [toggleMenuDrawer, currentAreaData, openRightDrawer]
  );

  /**
   * Determine if a navigation item is active (drawer open with matching content).
   */
  const isItemActive = (item: NavItemConfig): boolean => {
    if (item.action === 'layers' && drawerOpen && drawerContent === 'layers') {
      return true;
    }
    if (item.action === 'collections' && drawerOpen && drawerContent === 'collections') {
      return true;
    }
    if (item.action === 'settings' && drawerOpen && drawerContent === 'settings') {
      return true;
    }
    if (item.action === 'search' && drawerOpen && drawerContent === 'search') {
      return true;
    }
    return false;
  };

  /**
   * Render a navigation item with optional separator.
   */
  const renderNavItem = (item: NavItemConfig) => {
    // Phones have no hover, so a greyed-out "coming soon" icon can't explain
    // itself there; leave it out to keep the rail short.
    if (isMobile && item.disabled === true) {
      return null;
    }

    return (
      <React.Fragment key={item.id}>
        <NavItem
          icon={item.icon}
          label={t(`nav.${item.id}`, item.label)}
          to={item.disabled ? undefined : item.to}
          onClick={item.action && !item.disabled ? () => handleItemClick(item) : undefined}
          isActive={isItemActive(item)}
          disabled={item.disabled === true}
          testId={`nav-item-${item.id}`}
        />
      </React.Fragment>
    );
  };

  const sidebarClass = [
    styles['sidebar'],
    isOpen && styles['open'],
    !isOpen && styles['closed'],
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <aside
      className={sidebarClass}
      aria-label={t('nav.mainNavigation')}
      data-testid={testId}
      data-theme={theme}
    >
      <div className={styles['content']}>
        {/* Logo at top */}
        <div className={styles['logoSection']}>
          <Logo testId="sidebar-logo" />
        </div>

        {/* Top navigation items */}
        <nav
          className={styles['topSection']}
          aria-label={t('nav.primaryNavigation')}
          data-testid="nav-section-top"
        >
          {topItems.map(renderNavItem)}
        </nav>

        {/* Spacer */}
        <div className={styles['spacer']} />

        {/* Bottom navigation items */}
        <nav
          className={styles['bottomSection']}
          aria-label={t('nav.secondaryNavigation')}
          data-testid="nav-section-bottom"
        >
          {bottomItems.map(renderNavItem)}
        </nav>

        {/* Social channels (SOCIAL_LINKS with inRail), below the navigation */}
        <SocialLinks />
      </div>

      {/* Mobile toggle button */}
      {onToggle && (
        <button
          type="button"
          className={styles['toggleButton']}
          onClick={onToggle}
          aria-label={isOpen ? t('nav.closeSidebar') : t('nav.openSidebar')}
          data-testid="sidebar-toggle"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {isOpen ? (
              <polyline points="15 18 9 12 15 6" />
            ) : (
              <>
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </>
            )}
          </svg>
        </button>
      )}
    </aside>
  );
};

export default Sidebar;
