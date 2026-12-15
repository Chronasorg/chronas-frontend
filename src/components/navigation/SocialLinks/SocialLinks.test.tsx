import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SocialLinks } from './SocialLinks';
import { SOCIAL_LINKS } from '@/config/socialLinks';

describe('SocialLinks (navigation rail)', () => {
  it('is a labelled list of the channels marked for the rail', () => {
    render(<SocialLinks />);
    const list = screen.getByRole('list', { name: 'Chronas on social media' });
    const links = list.querySelectorAll('a');
    const railLinks = SOCIAL_LINKS.filter((link) => link.inRail);
    expect(links).toHaveLength(railLinks.length);
    railLinks.forEach((link, index) => {
      expect(links[index]).toHaveAttribute('href', link.href);
    });
  });

  it('links Instagram, Facebook, Reddit and Twitter with accessible names', () => {
    render(<SocialLinks />);
    expect(screen.getByRole('link', { name: 'Follow us on Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/chronas.map/'
    );
    expect(screen.getByRole('link', { name: 'Follow us on Facebook' })).toHaveAttribute(
      'href',
      'https://www.facebook.com/profile.php?id=61597263405869'
    );
    expect(screen.getByRole('link', { name: 'Follow us on Reddit' })).toHaveAttribute(
      'href',
      'https://www.reddit.com/user/chronas_map/'
    );
    expect(screen.getByRole('link', { name: 'Follow us on Twitter' })).toHaveAttribute(
      'href',
      'https://twitter.com/Chronasorg'
    );
  });

  it('opens the links in a new tab without an opener', () => {
    render(<SocialLinks />);
    screen.getAllByRole('link').forEach((link) => {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  it('shows the label as a tooltip on keyboard focus', () => {
    vi.useFakeTimers();
    try {
      render(<SocialLinks />);
      fireEvent.focus(screen.getByTestId('nav-social-instagram'));
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Follow us on Instagram');
    } finally {
      vi.useRealTimers();
    }
  });

  describe('analytics', () => {
    const gtag = vi.fn<(...args: unknown[]) => void>();

    beforeEach(() => {
      window.gtag = gtag;
    });

    afterEach(() => {
      delete window.gtag;
      gtag.mockClear();
    });

    it('sends social_click with the network and the rail as placement', () => {
      render(<SocialLinks />);
      const link = screen.getByTestId('nav-social-facebook');
      link.addEventListener('click', (event) => {
        event.preventDefault();
      });

      fireEvent.click(link);

      expect(gtag).toHaveBeenCalledTimes(1);
      expect(gtag).toHaveBeenCalledWith('event', 'social_click', {
        network: 'facebook',
        placement: 'rail',
      });
    });
  });
});
