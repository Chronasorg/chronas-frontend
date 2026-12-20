/**
 * The story's share button (issue #116): it copies getShareableURL() with
 * the selected year and `story=<ruler>`, says
 * "Link to this story copied" in a status region for SHARE_CONFIRMATION_MS,
 * reports story_share_copy (not share_copy), and a refused clipboard only
 * logs a console warning.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { InfluencePoint } from '@/api/types';
import { MOBILE_MEDIA_QUERY } from '@/hooks/useIsMobile';
import { useTimelineStore } from '@/stores/timelineStore';
import * as urlStateUtils from '@/utils/urlStateUtils';
import { SHARE_CONFIRMATION_MS, StoryHeader } from './StoryHeader';

const POINTS: InfluencePoint[] = [
  { year: 395, provinces: 0 },
  { year: 396, provinces: 89 },
  { year: 1453, provinces: 3 },
  { year: 1454, provinces: 0 },
];

const ENTITY = { name: 'Byzantine Empire', color: 'rgba(146,19,66,1)' };
const LINK = 'https://chronas.org/#/?year=1025&type=area&value=Thrace';

function renderHeader(): ReturnType<typeof render> {
  return render(
    <StoryHeader entity={ENTITY} dimension="ruler" entityId="byz" influence={POINTS} />
  );
}

function shareButton(): HTMLElement {
  return screen.getByRole('button', {
    name: 'Share · Copy the link to the story of Byzantine Empire',
  });
}

/** Clicks the button and lets the clipboard promise settle. */
async function clickShare(): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/require-await
  await act(async () => {
    fireEvent.click(shareButton());
  });
}

describe('StoryHeader share', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  const gtag = vi.fn<(...args: unknown[]) => void>();
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  const shareEvents = (name: string): unknown[] =>
    gtag.mock.calls.filter((call) => call[1] === name).map((call) => call[2]);

  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    vi.spyOn(urlStateUtils, 'getShareableURL').mockReturnValue(LINK);
    gtag.mockClear();
    window.gtag = gtag;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete window.gtag;
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('is a button with a title, and the status region is there and empty', () => {
    renderHeader();
    expect(shareButton()).toHaveAttribute('type', 'button');
    expect(shareButton()).toHaveAttribute('title', 'Copy link to this story');
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('copies getShareableURL() with the selected year and the ruler of the story', async () => {
    useTimelineStore.setState({ selectedYear: 1200 });
    renderHeader();
    await clickShare();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(urlStateUtils.getShareableURL).toHaveBeenCalledWith({ year: 1200, story: 'byz' });
  });

  it('a copy right after a year change has the new year, before the map writes it to the URL', async () => {
    vi.mocked(urlStateUtils.getShareableURL).mockRestore();
    window.history.replaceState({}, '', '/#/?year=1025&type=area&value=Thrace');
    useTimelineStore.setState({ selectedYear: 1025 });
    renderHeader();
    act(() => {
      useTimelineStore.getState().setYear(1300);
    });
    await clickShare();
    expect(window.location.hash).toBe('#/?year=1025&type=area&value=Thrace');
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/#/?year=1300&type=area&value=Thrace&story=byz`
    );
  });

  it('leaves out a story id the receiving app would not read (over 200 characters)', async () => {
    vi.mocked(urlStateUtils.getShareableURL).mockRestore();
    window.history.replaceState({}, '', '/#/?year=1025&type=area&value=Thrace&story=byz');
    useTimelineStore.setState({ selectedYear: 1025 });
    render(
      <StoryHeader
        entity={ENTITY}
        dimension="ruler"
        entityId={'b'.repeat(201)}
        influence={POINTS}
      />
    );
    await clickShare();
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/#/?year=1025&type=area&value=Thrace`
    );
  });

  it('announces "Link to this story copied" and takes it away after SHARE_CONFIRMATION_MS', async () => {
    renderHeader();
    await clickShare();
    expect(screen.getByRole('status')).toHaveTextContent('Link to this story copied');
    act(() => {
      vi.advanceTimersByTime(SHARE_CONFIRMATION_MS - 1);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Link to this story copied');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('a second copy shows the confirmation for its full time again', async () => {
    renderHeader();
    await clickShare();
    act(() => {
      vi.advanceTimersByTime(SHARE_CONFIRMATION_MS - 500);
    });
    await clickShare();
    act(() => {
      vi.advanceTimersByTime(SHARE_CONFIRMATION_MS - 1);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Link to this story copied');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('sends story_share_copy with the entity, not share_copy', async () => {
    renderHeader();
    await clickShare();
    expect(shareEvents('story_share_copy')).toEqual([{ entity_type: 'ruler', entity_id: 'byz' }]);
    expect(shareEvents('share_copy')).toEqual([]);
  });

  it('a refused clipboard warns in the console, shows nothing and sends nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    writeText.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    renderHeader();
    await clickShare();
    expect(warn).toHaveBeenCalledWith('Clipboard write failed:', expect.any(DOMException));
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(shareEvents('story_share_copy')).toEqual([]);
    // The header still works: the button is there and copies on the next try
    writeText.mockResolvedValue(undefined);
    await clickShare();
    expect(screen.getByRole('status')).toHaveTextContent('Link to this story copied');
  });

  it('without a clipboard (an insecure origin) it warns and nothing breaks', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    renderHeader();
    await clickShare();
    expect(warn).toHaveBeenCalledWith('Clipboard write failed:', expect.any(TypeError));
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(shareButton()).toBeInTheDocument();
  });

  it('unmounting while the confirmation shows leaves no timer behind', async () => {
    const { unmount } = renderHeader();
    await clickShare();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  describe('phone sharing', () => {
    const share = vi.fn<Navigator['share']>();
    beforeEach(() => {
      share.mockReset();
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'share');
      vi.unstubAllGlobals();
    });

    it('copies the current story when Web Share is unavailable', async () => {
      Reflect.deleteProperty(navigator, 'share');
      renderHeader();
      await clickShare();
      expect(writeText).toHaveBeenCalledWith(LINK);
      expect(shareEvents('story_share_copy')).toEqual([{ entity_type: 'ruler', entity_id: 'byz' }]);
    });

    it.each(['success', 'cancel', 'failure'])('handles %s', async (outcome) => {
      if (outcome !== 'success') {
        share.mockRejectedValue(
          new DOMException('', outcome === 'cancel' ? 'AbortError' : 'NotAllowedError')
        );
      }
      useTimelineStore.setState({ selectedYear: 1263 });
      renderHeader();
      const button = screen.getByRole('button', { name: 'Share · Byzantine Empire' });
      expect(button).toHaveTextContent('Share');
      await act(async () => {
        fireEvent.click(button);
        await Promise.resolve();
      });
      expect(urlStateUtils.getShareableURL).toHaveBeenCalledWith({ year: 1263, story: 'byz' });
      expect(share).toHaveBeenCalledWith({ title: 'Byzantine Empire', url: LINK });
      const copies = outcome === 'failure' ? 1 : 0;
      expect(writeText).toHaveBeenCalledTimes(copies);
      expect(shareEvents('story_share_copy')).toHaveLength(copies);
      expect(screen.getByRole('status').textContent).toBe(
        copies ? 'Link to this story copied' : ''
      );
    });
  });
});

describe('StoryHeader share on phones', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is in the compact header', () => {
    // jsdom has no matchMedia: report a phone-sized viewport to useIsMobile()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === MOBILE_MEDIA_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderHeader();
    expect(screen.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
    expect(shareButton()).toBeInTheDocument();
  });
});
