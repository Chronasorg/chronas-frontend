/**
 * RightDrawer Component Tests
 *
 * Tests for the sliding panel component that displays province/marker details.
 *
 * Requirements tested:
 * - 4.1: 25% viewport width
 * - 4.2: 300ms slide animation
 * - 4.3: Close button in header
 * - 4.4: Header with title
 * - 4.5: Scrollable content area
 * - 4.6: Escape key to close
 * - 4.10: ARIA attributes
 * - 10.4: Escape key closes drawer
 * - 10.5: Close button is focusable with aria-label
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RightDrawer } from './RightDrawer';
import { loadRulerStory } from '@/components/content/ProvinceDrawerContent/RulerStory.lazy';
import { type DrawerContent, useUIStore } from '@/stores/uiStore';
import { MOBILE_MEDIA_QUERY } from '@/hooks/useIsMobile';
import { useMapStore } from '@/stores/mapStore';
import { clearStoryCache, initialState as storyInitialState, useStoryStore } from '@/stores/storyStore';

// The story of a ruler reads through the API client; these reads never answer
const mockGet = vi.hoisted(() =>
  vi.fn((_url: string): Promise<unknown> => new Promise<never>(() => undefined))
);
vi.mock('@/api/client', () => ({
  apiClient: { get: mockGet },
}));

// Sample test data
const sampleAreaContent: DrawerContent = {
  type: 'area',
  provinceId: 'italia',
  provinceName: 'Italia',
  wikiUrl: 'https://en.wikipedia.org/wiki/Italia',
};

const sampleMarkerContent: DrawerContent = {
  type: 'marker',
  marker: {
    _id: 'battle_actium',
    name: 'Battle of Actium',
    type: 'battle',
    year: -31,
    coo: [20.5, 38.9],
    wiki: 'https://en.wikipedia.org/wiki/Battle_of_Actium',
  },
};

const sampleEpicContent: DrawerContent = {
  type: 'epic',
  epicId: 'roman-empire',
  epicName: 'Roman Empire',
  wikiUrl: 'https://en.wikipedia.org/wiki/Roman_Empire',
};

describe('RightDrawer', () => {
  const mockOnClose = vi.fn();

  // The ruler story is a lazy chunk (issue #116); loaded once here, it renders in the first render
  beforeAll(() => loadRulerStory());

  beforeEach(() => {
    mockOnClose.mockClear();
  });

  describe('Rendering', () => {
    it('should render the drawer element', () => {
      render(
        <RightDrawer
          isOpen={false}
          content={null}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer')).toBeInTheDocument();
    });

    it('should have correct ARIA attributes (Requirement 4.10)', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const drawer = screen.getByTestId('right-drawer');
      expect(drawer).toHaveAttribute('role', 'complementary');
      expect(drawer).toHaveAttribute('aria-label', 'Content details panel');
    });

    it('should set aria-hidden to true when closed', () => {
      render(
        <RightDrawer
          isOpen={false}
          content={null}
          onClose={mockOnClose}
        />
      );

      const drawer = screen.getByTestId('right-drawer');
      expect(drawer).toHaveAttribute('aria-hidden', 'true');
    });

    it('should set aria-hidden to false when open', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const drawer = screen.getByTestId('right-drawer');
      expect(drawer).toHaveAttribute('aria-hidden', 'false');
    });
  });

  describe('Open/Close State (Requirement 4.2)', () => {
    it('should have closed class when isOpen is false', () => {
      render(
        <RightDrawer
          isOpen={false}
          content={null}
          onClose={mockOnClose}
        />
      );

      const drawer = screen.getByTestId('right-drawer');
      expect(drawer.className).toContain('closed');
    });

    it('should have open class when isOpen is true', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const drawer = screen.getByTestId('right-drawer');
      expect(drawer.className).toContain('open');
    });
  });

  describe('Header (Requirements 4.3, 4.4)', () => {
    it('should display province name as title for area content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Italia');
    });

    it('should display marker name as title for marker content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleMarkerContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Battle of Actium');
    });

    it('should display empty title when content is null', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={null}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('');
    });

    it('should render close button (Requirement 4.3)', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const closeButton = screen.getByTestId('right-drawer-close');
      expect(closeButton).toBeInTheDocument();
    });

    it('should have aria-label on close button (Requirement 10.5)', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const closeButton = screen.getByTestId('right-drawer-close');
      expect(closeButton).toHaveAttribute('aria-label', 'Close panel');
    });
  });

  describe('Close Button Interaction (Requirement 4.3)', () => {
    it('should call onClose when close button is clicked', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const closeButton = screen.getByTestId('right-drawer-close');
      fireEvent.click(closeButton);

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('Keyboard Navigation (Requirements 4.6, 10.4)', () => {
    it('should call onClose when Escape key is pressed while open', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('should not call onClose when Escape key is pressed while closed', () => {
      render(
        <RightDrawer
          isOpen={false}
          content={null}
          onClose={mockOnClose}
        />
      );

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('should not call onClose for other keys', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      fireEvent.keyDown(document, { key: 'Enter' });
      fireEvent.keyDown(document, { key: 'Tab' });
      fireEvent.keyDown(document, { key: 'a' });

      expect(mockOnClose).not.toHaveBeenCalled();
    });
  });

  describe('Content Area (Requirement 4.5)', () => {
    it('should render content area', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-content')).toBeInTheDocument();
    });

    it('should display province info for area content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Italia');
      expect(screen.getByTestId('right-drawer-content')).toBeInTheDocument();
    });

    it('should display marker info for marker content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleMarkerContent}
          onClose={mockOnClose}
        />
      );

      // MarkerDrawerContent displays the marker name in the header and details
      expect(screen.getByTestId('marker-drawer-content')).toBeInTheDocument();
      expect(screen.getByTestId('marker-type')).toHaveTextContent('Battle');
      expect(screen.getByTestId('marker-year')).toHaveTextContent('31 BCE');
    });

    it('should display empty state when content is null', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={null}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByText('No content selected')).toBeInTheDocument();
    });
  });

  describe('Focus Management (Requirement 10.2)', () => {
    it('should have focusable close button', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleAreaContent}
          onClose={mockOnClose}
        />
      );

      const closeButton = screen.getByTestId('right-drawer-close');
      closeButton.focus();
      expect(document.activeElement).toBe(closeButton);
    });
  });

  describe('Content Type Handling', () => {
    it('should handle area content type correctly', () => {
      const areaContent: DrawerContent = {
        type: 'area',
        provinceId: 'test-province',
        provinceName: 'Test Province',
      };

      render(
        <RightDrawer
          isOpen={true}
          content={areaContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Test Province');
    });

    it('should handle marker content type correctly', () => {
      const markerContent: DrawerContent = {
        type: 'marker',
        marker: {
          _id: 'test-marker',
          name: 'Test Marker',
          type: 'city',
          year: 1000,
          coo: [0, 0],
        },
      };

      render(
        <RightDrawer
          isOpen={true}
          content={markerContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Test Marker');
    });

    it('should handle area content without wikiUrl', () => {
      const areaContentNoWiki: DrawerContent = {
        type: 'area',
        provinceId: 'no-wiki',
        provinceName: 'No Wiki Province',
      };

      render(
        <RightDrawer
          isOpen={true}
          content={areaContentNoWiki}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('No Wiki Province');
    });

    it('should handle epic content type correctly (Requirement 6.3)', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleEpicContent}
          onClose={mockOnClose}
        />
      );

      expect(screen.getByTestId('right-drawer-title')).toHaveTextContent('Roman Empire');
    });

    it('should display ArticleIframe for epic content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleEpicContent}
          onClose={mockOnClose}
        />
      );

      // ArticleIframe renders with data-testid="article-iframe-container"
      expect(screen.getByTestId('article-iframe-container')).toBeInTheDocument();
    });

    it('should pass correct wikiUrl to ArticleIframe for epic content', () => {
      render(
        <RightDrawer
          isOpen={true}
          content={sampleEpicContent}
          onClose={mockOnClose}
        />
      );

      // The iframe should be rendered with the wiki URL
      const iframe = screen.getByTestId('article-iframe');
      expect(iframe).toHaveAttribute('src', 'https://en.wikipedia.org/wiki/Roman_Empire');
    });
  });

  describe('The ruler story of a selection (Issue #17)', () => {
    const metadata = {
      ruler: {
        ROM: { name: 'Roman Empire', color: 'rgba(139, 0, 0, 1)' },
        PHC: { name: 'Phoenicia', color: 'rgba(128, 0, 128, 1)' },
      },
      culture: {},
      religion: {},
      religionGeneral: {},
    };
    const italia = (ruler: string) => ({
      italia: [ruler, 'latin', 'roman_paganism', 'Rome', 1000] as [
        string,
        string,
        string,
        string,
        number,
      ],
    });
    const select = (): DrawerContent => ({
      type: 'area',
      provinceId: 'italia',
      provinceName: 'Italia',
    });
    const initialMap = useMapStore.getState();

    beforeEach(() => {
      clearStoryCache();
      useStoryStore.setState(storyInitialState);
      mockGet.mockClear();
      useMapStore.setState({ metadata, currentAreaData: italia('ROM') });
    });

    afterEach(() => {
      useMapStore.setState({
        metadata: initialMap.metadata,
        currentAreaData: initialMap.currentAreaData,
      });
    });

    it('keeps the ruler through a year change and takes the new one on a new selection', () => {
      const content = select();
      const { rerender } = render(
        <RightDrawer isOpen={true} content={content} selection={1} onClose={mockOnClose} />
      );
      expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();

      // The year changes and Italia passes to Phoenicia: the story stays
      act(() => {
        useMapStore.setState({ currentAreaData: italia('PHC') });
      });
      expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();

      // Equal content rebuilt in another render is no new selection
      rerender(
        <RightDrawer isOpen={true} content={select()} selection={1} onClose={mockOnClose} />
      );
      expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();

      // A click on the same area, a deep link or back/forward is one (openRightDrawer
      // counts it), also with the same content object
      rerender(
        <RightDrawer isOpen={true} content={content} selection={2} onClose={mockOnClose} />
      );
      expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();
    });

    it('counts each openRightDrawer call as a new selection', () => {
      const content = select();
      const before = useUIStore.getState().rightDrawerSelection;
      act(() => {
        useUIStore.getState().openRightDrawer(content);
        useUIStore.getState().openRightDrawer(content);
      });
      expect(useUIStore.getState().rightDrawerSelection).toBe(before + 2);
      act(() => {
        useUIStore.getState().closeRightDrawer();
      });
    });

    describe('on a phone', () => {
      beforeEach(() => {
        // jsdom has no matchMedia; report a phone-sized viewport to useIsMobile()
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: query === MOBILE_MEDIA_QUERY,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));
        // The provinces of ROM answer, so the header has its chart; the linked records never do
        mockGet.mockImplementation((url: string) =>
          url.startsWith('/metadata/a_ruler_ROM')
            ? Promise.resolve({
                _id: 'a_ruler_ROM',
                data: { influence: [{ '-27': [30, 1000, 0.1] }, { '100': [60, 2000, 0.2] }] },
              })
            : new Promise<never>(() => undefined)
        );
      });

      afterEach(() => {
        vi.unstubAllGlobals();
        mockGet.mockImplementation(() => new Promise<never>(() => undefined));
      });

      it('shows the compact story header in the bottom sheet', async () => {
        render(
          <RightDrawer isOpen={true} content={select()} selection={1} onClose={mockOnClose} />
        );
        await screen.findByTestId('story-chart');
        expect(screen.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
      });

      it('takes a vertical drag on the chart for the slider, not for a sheet swipe', async () => {
        render(
          <RightDrawer isOpen={true} content={select()} selection={1} onClose={mockOnClose} />
        );
        const chart = await screen.findByTestId('story-chart');
        const handle = screen.getByTestId('right-drawer-sheet-handle');
        const drag = (fromY: number, toY: number) => {
          fireEvent.pointerDown(chart, {
            button: 0,
            pointerId: 1,
            pointerType: 'touch',
            clientY: fromY,
          });
          fireEvent.pointerMove(chart, { pointerId: 1, pointerType: 'touch', clientY: toY });
          fireEvent.pointerUp(chart, { pointerId: 1, pointerType: 'touch', clientY: toY });
        };

        // Far more than the swipe threshold, up and down
        drag(400, 200);
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        drag(200, 450);
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        expect(mockOnClose).not.toHaveBeenCalled();

        // The grab bar still swipes the sheet
        fireEvent.pointerDown(handle, { clientY: 400 });
        fireEvent.pointerUp(handle, { clientY: 300 });
        expect(handle).toHaveAttribute('aria-expanded', 'true');
      });
    });
  });

  describe('Bottom sheet (phone layout)', () => {
    const renderOpen = () =>
      render(<RightDrawer isOpen={true} content={sampleAreaContent} onClose={mockOnClose} />);

    /** A vertical swipe on the grab bar: pointer down at fromY, up at toY. */
    const swipe = (fromY: number, toY: number) => {
      const handle = screen.getByTestId('right-drawer-sheet-handle');
      fireEvent.pointerDown(handle, { clientY: fromY });
      fireEvent.pointerUp(handle, { clientY: toY });
    };

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('has no grab bar while the drawer is closed', () => {
      render(<RightDrawer isOpen={false} content={null} onClose={mockOnClose} />);
      expect(screen.queryByTestId('right-drawer-sheet-handle')).not.toBeInTheDocument();
    });

    it('has no grab bar on desktop, and a vertical drag on the header does nothing', () => {
      renderOpen();
      expect(screen.queryByTestId('right-drawer-sheet-handle')).not.toBeInTheDocument();
      const header = screen.getByTestId('right-drawer-title').parentElement as HTMLElement;
      fireEvent.pointerDown(header, { clientY: 300 });
      fireEvent.pointerUp(header, { clientY: 420 });
      fireEvent.pointerDown(header, { clientY: 300 });
      fireEvent.pointerUp(header, { clientY: 180 });
      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByTestId('right-drawer').className).not.toContain('sheetExpanded');
    });

    it('keeps Tab and Shift+Tab on the close button on desktop (no hidden grab bar in the trap)', () => {
      render(<RightDrawer isOpen={true} content={null} onClose={mockOnClose} />);
      const close = screen.getByTestId('right-drawer-close');
      close.focus();
      // fireEvent returns false when the trap called preventDefault
      expect(fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(close).toHaveFocus();
      expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(false);
      expect(close).toHaveFocus();
    });

    describe('on a phone', () => {
      beforeEach(() => {
        // jsdom has no matchMedia; report a phone-sized viewport to useIsMobile()
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: query === MOBILE_MEDIA_QUERY,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));
      });

      it('toggles between half and full height when the grab bar is tapped', () => {
        renderOpen();
        const handle = screen.getByTestId('right-drawer-sheet-handle');
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        expect(handle).toHaveAttribute('aria-label', 'Expand panel');

        fireEvent.click(handle);
        expect(handle).toHaveAttribute('aria-expanded', 'true');
        expect(handle).toHaveAttribute('aria-label', 'Shrink panel');
        expect(screen.getByTestId('right-drawer').className).toContain('sheetExpanded');

        fireEvent.click(handle);
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        expect(mockOnClose).not.toHaveBeenCalled();
      });

      it('is half height again after the drawer was closed and reopened', () => {
        const { rerender } = renderOpen();
        fireEvent.click(screen.getByTestId('right-drawer-sheet-handle'));
        expect(screen.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
          'aria-expanded',
          'true'
        );

        rerender(<RightDrawer isOpen={false} content={null} onClose={mockOnClose} />);
        rerender(<RightDrawer isOpen={true} content={sampleAreaContent} onClose={mockOnClose} />);
        expect(screen.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
          'aria-expanded',
          'false'
        );
      });

      it('shrinks to half height on collapseSheet() (a map action of the content)', () => {
        renderOpen();
        const handle = screen.getByTestId('right-drawer-sheet-handle');
        fireEvent.click(handle);
        expect(handle).toHaveAttribute('aria-expanded', 'true');

        act(() => {
          useUIStore.getState().collapseSheet();
        });
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByTestId('right-drawer').className).not.toContain('sheetExpanded');
        expect(mockOnClose).not.toHaveBeenCalled();
      });

      it('expands on a swipe up, shrinks on a swipe down, and closes on the next one', () => {
        renderOpen();
        const handle = screen.getByTestId('right-drawer-sheet-handle');

        swipe(400, 300);
        expect(handle).toHaveAttribute('aria-expanded', 'true');

        swipe(300, 400);
        expect(handle).toHaveAttribute('aria-expanded', 'false');
        expect(mockOnClose).not.toHaveBeenCalled();

        swipe(300, 400);
        expect(mockOnClose).toHaveBeenCalledTimes(1);
      });

      it('ignores a movement shorter than the swipe threshold', () => {
        renderOpen();
        swipe(300, 330);
        expect(mockOnClose).not.toHaveBeenCalled();
        expect(screen.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
          'aria-expanded',
          'false'
        );
      });
    });
  });
});
