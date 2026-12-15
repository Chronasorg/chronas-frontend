import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { useUIStore } from '@/stores/uiStore';
import { AnnouncementBanner } from './AnnouncementBanner';

/**
 * The banner's texts come from the language files. Its sentence has two parts
 * that narrow screens leave out, so the text carries <optional> tags that
 * <Trans> turns into the spans the stylesheet hides.
 */
describe('AnnouncementBanner', () => {
  beforeEach(() => {
    useUIStore.setState({ bannerVisible: true });
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  /** The texts of the spans inside the message, in order */
  function optionalParts(): (string | null)[] {
    const message = screen.getByRole('banner').querySelector('span');
    return [...(message?.querySelectorAll('span') ?? [])].map((part) => part.textContent);
  }

  it('shows the English texts exactly as they were written in the component', () => {
    render(<AnnouncementBanner />);

    const banner = screen.getByRole('banner');
    expect(banner.querySelector('span')?.textContent).toBe(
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

    const banner = screen.getByRole('banner');
    expect(banner.querySelector('span')?.textContent).toBe(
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

    expect(screen.getByRole('banner').querySelector('span')?.textContent).toBe(
      'Bienvenue sur Chronas ! Un bug ou une idée ?'
    );
    expect(screen.getByRole('button', { name: 'Fermer le bandeau' })).toBeInTheDocument();
  });

  it('shows nothing once the banner was dismissed', () => {
    useUIStore.setState({ bannerVisible: false });
    render(<AnnouncementBanner />);

    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });
});
