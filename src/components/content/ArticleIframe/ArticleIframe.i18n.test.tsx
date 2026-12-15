import { describe, it, expect, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { ArticleIframe } from './ArticleIframe';

const WIKI_URL = 'https://en.wikipedia.org/wiki/Roman_Empire';

/**
 * The texts around the article come from the language files.
 *
 * The message for an article that failed to load has no test: React attaches
 * no `error` listener to an <iframe>, so `onError` is never called and that
 * state cannot be reached, here or in a browser.
 */
describe('ArticleIframe texts', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('shows the German texts when German is active', async () => {
    await act(() => i18n.changeLanguage('de'));
    const { rerender } = render(<ArticleIframe url={WIKI_URL} title="Roman Empire" />);
    expect(screen.getByRole('status')).toHaveTextContent('Artikel wird geladen...');

    rerender(<ArticleIframe url={undefined} title="Roman Empire" />);
    expect(screen.getByText('Kein Wikipedia-Artikel verfügbar')).toBeInTheDocument();

    rerender(<ArticleIframe url="https://example.org/wiki/Roman_Empire" title="Roman Empire" />);
    expect(
      screen.getByText('Ungültige Artikel-URL. Nur Wikipedia-Artikel werden unterstützt.')
    ).toBeInTheDocument();
  });

  it('changes the loading text when the language changes while it is shown', async () => {
    render(<ArticleIframe url={WIKI_URL} title="Roman Empire" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading article...');

    await act(() => i18n.changeLanguage('fr'));

    expect(screen.getByRole('status')).not.toHaveTextContent('Loading article...');
    expect(screen.getByRole('status').textContent).not.toBe('');
  });
});
