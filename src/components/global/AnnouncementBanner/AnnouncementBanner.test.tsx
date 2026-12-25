import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { useMapStore } from '@/stores/mapStore';
import { useUIStore } from '@/stores/uiStore';
import { AnnouncementBanner, STORY_DEMO_HREF } from './AnnouncementBanner';

/**
 * The banner's texts come from the language files. Its sentence has two parts
 * that narrow screens leave out, so the text carries <optional> tags that
 * <Trans> turns into the spans the stylesheet hides.
 */
describe('AnnouncementBanner', () => {
  beforeEach(() => {
    useUIStore.setState({ bannerVisible: true, firstVisitHint: false });
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  /** The texts of the spans inside the message, in order */
  function optionalParts(): (string | null)[] {
    const message = screen.getByTestId('banner-message');
    return [...message.querySelectorAll('span')].map((part) => part.textContent);
  }

  it('shows the English texts exactly as they were written in the component', () => {
    render(<AnnouncementBanner />);

    expect(screen.getByTestId('banner-message').textContent).toBe(
      'Welcome to Chronas! Found a bug or have an idea?'
    );
    // The two parts a narrow screen leaves out, with their spaces
    expect(optionalParts()).toEqual(['Welcome to Chronas! ', ' or have an idea']);
    expect(screen.getByRole('link', { name: 'Let us know on GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/Chronasorg/chronas-frontend/issues'
    );
    expect(screen.getByRole('button', { name: 'Dismiss banner' })).toBeInTheDocument();
  });

  it('shows the German texts when German is active', async () => {
    await act(() => i18n.changeLanguage('de'));
    render(<AnnouncementBanner />);

    expect(screen.getByTestId('banner-message').textContent).toBe(
      'Willkommen bei Chronas! Fehler gefunden oder eine Idee?'
    );
    expect(optionalParts()).toEqual(['Willkommen bei Chronas! ', ' oder eine Idee']);
    expect(screen.getByRole('link', { name: 'Schreiben Sie uns auf GitHub' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Banner schließen' })).toBeInTheDocument();
    expect(screen.queryByText(/Found a bug/)).not.toBeInTheDocument();
  });

  it('changes its texts when the language changes while it is shown', async () => {
    render(<AnnouncementBanner />);
    expect(screen.getByRole('button', { name: 'Dismiss banner' })).toBeInTheDocument();

    await act(() => i18n.changeLanguage('fr'));

    expect(screen.getByTestId('banner-message').textContent).toBe(
      'Bienvenue sur Chronas ! Un bug ou une idée ?'
    );
    expect(screen.getByRole('button', { name: 'Fermer le bandeau' })).toBeInTheDocument();
  });

  it('links the new empire story to Thrace in 1025 and reports the click', () => {
    const gtag = vi.fn();
    window.gtag = gtag;
    try {
      render(<AnnouncementBanner />);
      const link = screen.getByRole('link', { name: 'New Empire stories: try it' });
      expect(link).toHaveAttribute('href', STORY_DEMO_HREF);
      expect(STORY_DEMO_HREF).toBe('#/?year=1025&type=area&value=Thrace&pos=41,28,5');
      expect(link).not.toHaveAttribute('target');

      link.addEventListener('click', (e) => {
        e.preventDefault();
      });
      fireEvent.click(link);
      expect(gtag).toHaveBeenCalledWith('event', 'story_banner_click', {});
      expect(useMapStore.getState().flyToTarget).toMatchObject({
        latitude: 41,
        longitude: 28,
        zoom: 5,
      });
    } finally {
      delete (window as { gtag?: unknown }).gtag;
    }
  });

  it('shows the new feature in the language of the page', async () => {
    await act(() => i18n.changeLanguage('de'));
    render(<AnnouncementBanner />);
    expect(
      screen.getByRole('link', { name: 'Neu Geschichten der Reiche: ausprobieren' })
    ).toBeInTheDocument();
  });

  it('gives only the new-feature link the direction of its text', async () => {
    render(<AnnouncementBanner />);
    expect(screen.getByRole('link', { name: 'New Empire stories: try it' })).toHaveAttribute(
      'dir',
      'ltr'
    );

    // Arabic reads right to left; the layout of the app stays left-to-right
    await act(() => i18n.changeLanguage('ar'));
    expect(screen.getByRole('link', { name: 'جديد قصص الإمبراطوريات: جرّبها' })).toHaveAttribute(
      'dir',
      'rtl'
    );
    expect(screen.getByRole('banner')).not.toHaveAttribute('dir');
    expect(screen.getByTestId('banner-message')).not.toHaveAttribute('dir');
  });

  it('offers one hint in place of the announcement, without moving focus', async () => {
    useUIStore.setState({ firstVisitHint: true });
    const previous = document.activeElement;
    render(<AnnouncementBanner />);
    expect(screen.getByText('Click a place or change the year')).toBeInTheDocument();
    expect(screen.getByText('Tap a place or change the year')).toBeInTheDocument();
    expect(screen.queryByTestId('banner-message')).toBeNull();
    expect(document.activeElement).toBe(previous);
    await act(() => i18n.changeLanguage('ar'));
    expect(screen.getByTestId('first-visit-hint')).toHaveAttribute('dir', 'rtl');
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('banner')).toBeNull();
    expect(useUIStore.getState().firstVisitHint).toBe(false);
  });

  it('shows nothing once the banner was dismissed', () => {
    useUIStore.setState({ bannerVisible: false });
    render(<AnnouncementBanner />);

    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });
});
