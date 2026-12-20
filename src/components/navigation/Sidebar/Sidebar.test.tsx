/**
 * Sidebar Component Unit Tests
 *
 * Tests for sidebar rendering, navigation items, and responsive behavior.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Sidebar } from './Sidebar';
import { useUIStore } from '../../../stores/uiStore';
import { useNavigationStore } from '../../../stores/navigationStore';
import { MOBILE_MEDIA_QUERY } from '../../../hooks/useIsMobile';
import { clearURLParams } from '../../../utils/urlStateUtils';

// Mock the stores
vi.mock('../../../stores/uiStore', () => ({
  useUIStore: vi.fn(),
}));

vi.mock('../../../stores/navigationStore', () => ({
  useNavigationStore: vi.fn(),
}));

vi.mock('../../../utils/urlStateUtils', () => ({
  clearURLParams: vi.fn(),
}));

const mockUseUIStore = useUIStore as unknown as ReturnType<typeof vi.fn>;
const mockUseNavigationStore = useNavigationStore as unknown as ReturnType<typeof vi.fn>;

describe('Sidebar', () => {
  const mockToggleDrawer = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    mockUseUIStore.mockReturnValue({ theme: 'light' });
    mockUseNavigationStore.mockReturnValue({
      toggleDrawer: mockToggleDrawer,
      drawerOpen: false,
      drawerContent: null,
    });
  });

  describe('Rendering', () => {
    it('should render the sidebar', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      expect(screen.getByTestId('navigation-sidebar')).toBeInTheDocument();
    });

    it('should render with custom testId', () => {
      render(
        <MemoryRouter>
          <Sidebar testId="custom-sidebar" />
        </MemoryRouter>
      );

      expect(screen.getByTestId('custom-sidebar')).toBeInTheDocument();
    });

    it('should apply custom className', () => {
      render(
        <MemoryRouter>
          <Sidebar className="custom-class" />
        </MemoryRouter>
      );

      const sidebar = screen.getByTestId('navigation-sidebar');
      expect(sidebar.className).toContain('custom-class');
    });

    it('should have aria-label for accessibility', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      const sidebar = screen.getByTestId('navigation-sidebar');
      expect(sidebar).toHaveAttribute('aria-label', 'Main navigation');
    });
  });

  describe('Logo', () => {
    it('should render the logo at the top', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      expect(screen.getByTestId('sidebar-logo')).toBeInTheDocument();
    });
  });

  describe('Navigation items', () => {
    it('should render top section navigation items', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      // Production-matching icons: Layers, Discover, Random, Settings, plus Search (issue #24)
      expect(screen.getByTestId('nav-item-layers')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-discover')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-random')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-search')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-settings')).toBeInTheDocument();
    });

    it('should render the items in order: 5 at the top, 4 at the bottom', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      const idsIn = (section: string) =>
        Array.from(
          screen.getByTestId(section).querySelectorAll('[data-testid^="nav-item-"]'),
          (el) => el.getAttribute('data-testid')
        );
      expect(idsIn('nav-section-top')).toEqual([
        'nav-item-layers',
        'nav-item-discover',
        'nav-item-random',
        'nav-item-search',
        'nav-item-settings',
      ]);
      expect(idsIn('nav-section-bottom')).toEqual([
        'nav-item-support',
        'nav-item-collections',
        'nav-item-play',
        'nav-item-help',
      ]);
    });

    it('should render bottom section navigation items', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      // Support, Collections, Play, Help. Logout was removed with the login (2026-11).
      expect(screen.getByTestId('nav-item-support')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-collections')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-play')).toBeInTheDocument();
      expect(screen.getByTestId('nav-item-help')).toBeInTheDocument();
      expect(screen.queryByTestId('nav-item-logout')).not.toBeInTheDocument();
      expect(screen.queryByTestId('sidebar-user-avatar')).not.toBeInTheDocument();
    });

    it('should render nav sections with test IDs', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      // Production has topMenuItems and bottomMenu sections
      expect(screen.getByTestId('nav-section-top')).toBeInTheDocument();
      expect(screen.getByTestId('nav-section-bottom')).toBeInTheDocument();
    });
  });

  describe('Drawer actions', () => {
    it('should toggle layers drawer when Layers button is clicked', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByTestId('nav-item-layers'));
      expect(mockToggleDrawer).toHaveBeenCalledWith('layers');
    });

    it('should show active state for Layers when drawer is open with layers content', () => {
      mockUseNavigationStore.mockReturnValue({
        toggleDrawer: mockToggleDrawer,
        drawerOpen: true,
        drawerContent: 'layers',
      });

      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      const layersButton = screen.getByTestId('nav-item-layers');
      expect(layersButton.className).toContain('active');
    });

    it('should toggle the search drawer when Search is clicked (issue #24)', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      const searchButton = screen.getByTestId('nav-item-search');
      expect(searchButton).toBeEnabled();
      fireEvent.click(searchButton);
      expect(mockToggleDrawer).toHaveBeenCalledWith('search');
    });

    it('should show active state for Search only while the search drawer is open', () => {
      mockUseNavigationStore.mockReturnValue({
        toggleDrawer: mockToggleDrawer,
        drawerOpen: true,
        drawerContent: 'search',
      });

      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      expect(screen.getByTestId('nav-item-search').className).toContain('active');
      expect(screen.getByTestId('nav-item-layers').className).not.toContain('active');
    });
  });

  describe('Phone layout', () => {
    const closeRightDrawer = vi.fn();
    /** What useUIStore.getState() reports when a nav item is clicked. */
    const stubRightDrawer = (rightDrawerOpen: boolean): void => {
      (mockUseUIStore as unknown as { getState: () => unknown }).getState = () => ({
        rightDrawerOpen,
        closeRightDrawer,
      });
    };

    beforeEach(() => {
      // jsdom has no matchMedia; report a phone-sized viewport to useIsMobile()
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === MOBILE_MEDIA_QUERY,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      stubRightDrawer(false);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      delete (mockUseUIStore as unknown as { getState?: () => unknown }).getState;
    });

    it('hides the disabled items and keeps the enabled ones, Search included', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      for (const id of ['random', 'collections']) {
        expect(screen.queryByTestId(`nav-item-${id}`)).not.toBeInTheDocument();
      }
      for (const id of ['layers', 'discover', 'search', 'settings', 'support', 'play', 'help']) {
        expect(screen.getByTestId(`nav-item-${id}`)).toBeEnabled();
      }
    });

    it('opens the search drawer from the rail', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByTestId('nav-item-search'));
      expect(mockToggleDrawer).toHaveBeenCalledWith('search');
      expect(closeRightDrawer).not.toHaveBeenCalled();
      expect(clearURLParams).not.toHaveBeenCalled();
    });

    // The bottom sheet lies above the menu drawer and would cover its lower half.
    it.each(['layers', 'discover', 'search', 'settings'] as const)(
      'closes the bottom sheet and clears its URL params when %s opens',
      (id) => {
        stubRightDrawer(true);
        render(
          <MemoryRouter>
            <Sidebar />
          </MemoryRouter>
        );

        fireEvent.click(screen.getByTestId(`nav-item-${id}`));
        expect(closeRightDrawer).toHaveBeenCalledTimes(1);
        expect(clearURLParams).toHaveBeenCalledWith(['type', 'value']);
        expect(mockToggleDrawer).toHaveBeenCalledWith(id === 'discover' ? 'stories' : id);
      }
    );

    it('leaves the bottom sheet alone when the click closes the menu drawer', () => {
      stubRightDrawer(true);
      mockUseNavigationStore.mockReturnValue({
        toggleDrawer: mockToggleDrawer,
        drawerOpen: true,
        drawerContent: 'search',
      });
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByTestId('nav-item-search'));
      expect(mockToggleDrawer).toHaveBeenCalledWith('search');
      expect(closeRightDrawer).not.toHaveBeenCalled();
      expect(clearURLParams).not.toHaveBeenCalled();
    });
  });

  describe('Desktop layout', () => {
    it('keeps the right drawer open when a menu drawer opens', () => {
      const closeRightDrawer = vi.fn();
      const ui = mockUseUIStore as unknown as { getState?: () => unknown };
      ui.getState = () => ({ rightDrawerOpen: true, closeRightDrawer });

      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByTestId('nav-item-search'));
      delete ui.getState;
      expect(mockToggleDrawer).toHaveBeenCalledWith('search');
      expect(closeRightDrawer).not.toHaveBeenCalled();
      expect(clearURLParams).not.toHaveBeenCalled();
    });
  });

  describe('Open/Close state', () => {
    it('should have open class when isOpen is true', () => {
      render(
        <MemoryRouter>
          <Sidebar isOpen={true} />
        </MemoryRouter>
      );

      const sidebar = screen.getByTestId('navigation-sidebar');
      expect(sidebar.className).toContain('open');
    });

    it('should have closed class when isOpen is false', () => {
      render(
        <MemoryRouter>
          <Sidebar isOpen={false} />
        </MemoryRouter>
      );

      const sidebar = screen.getByTestId('navigation-sidebar');
      expect(sidebar.className).toContain('closed');
    });
  });

  describe('Toggle button', () => {
    it('should render toggle button when onToggle is provided', () => {
      const handleToggle = vi.fn();
      render(
        <MemoryRouter>
          <Sidebar onToggle={handleToggle} />
        </MemoryRouter>
      );

      expect(screen.getByTestId('sidebar-toggle')).toBeInTheDocument();
    });

    it('should not render toggle button when onToggle is not provided', () => {
      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      expect(screen.queryByTestId('sidebar-toggle')).not.toBeInTheDocument();
    });

    it('should call onToggle when toggle button is clicked', () => {
      const handleToggle = vi.fn();
      render(
        <MemoryRouter>
          <Sidebar onToggle={handleToggle} />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByTestId('sidebar-toggle'));
      expect(handleToggle).toHaveBeenCalledTimes(1);
    });
  });

  describe('Support item (Issue #53)', () => {
    it('is enabled and opens the support dialog', () => {
      const openSupportDialog = vi.fn();
      (mockUseUIStore as unknown as { getState: () => unknown }).getState = () => ({
        openSupportDialog,
      });

      render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      );

      const supportItem = screen.getByTestId('nav-item-support');
      expect(supportItem).toBeEnabled();
      fireEvent.click(supportItem);
      expect(openSupportDialog).toHaveBeenCalledTimes(1);
    });

    it('sends the support_open analytics event', () => {
      const gtag = vi.fn<(...args: unknown[]) => void>();
      window.gtag = gtag;
      (mockUseUIStore as unknown as { getState: () => unknown }).getState = () => ({
        openSupportDialog: vi.fn(),
      });

      try {
        render(
          <MemoryRouter>
            <Sidebar />
          </MemoryRouter>
        );
        fireEvent.click(screen.getByTestId('nav-item-support'));

        expect(gtag).toHaveBeenCalledTimes(1);
        expect(gtag).toHaveBeenCalledWith('event', 'support_open', {});
      } finally {
        delete window.gtag;
      }
    });
  });
});
