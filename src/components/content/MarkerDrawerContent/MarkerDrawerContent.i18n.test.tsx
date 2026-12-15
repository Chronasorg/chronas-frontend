import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import type { Marker } from '@/api/types';
import { MarkerDrawerContent } from './MarkerDrawerContent';
import { formatYear, getMarkerTypeName } from './MarkerDrawerContent.utils';

// The article is not part of these tests; the mock shows the title it was given
vi.mock('@/components/content/ArticleIframe/ArticleIframe', () => ({
  ArticleIframe: ({ title }: { title: string }) => (
    <div data-testid="mock-article-iframe" data-title={title} />
  ),
}));

const ACTIUM: Marker = {
  _id: 'battle_actium',
  name: 'Battle of Actium',
  type: 'battle',
  year: -31,
  coo: [20.7, 38.9],
  wiki: 'https://en.wikipedia.org/wiki/Battle_of_Actium',
};

/**
 * The marker drawer's labels, the type names and the year format come from the
 * language files. The type name and the year are built by helpers outside the
 * component, which read the language from the i18n instance.
 */
describe('MarkerDrawerContent texts', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('shows the English texts as they were written in the component', () => {
    render(<MarkerDrawerContent marker={ACTIUM} />);

    expect(screen.getByTestId('type-row')).toHaveTextContent('Type:');
    expect(screen.getByTestId('marker-type')).toHaveTextContent(/^Battle$/);
    expect(screen.getByTestId('year-row')).toHaveTextContent('Year:');
    expect(screen.getByTestId('marker-year')).toHaveTextContent(/^31 BCE$/);
    expect(screen.getByTestId('details-section')).toHaveAttribute('aria-label', 'Marker details');
    expect(screen.getByTestId('article-section')).toHaveAttribute(
      'aria-label',
      'Wikipedia article'
    );
    expect(screen.getByTestId('mock-article-iframe')).toHaveAttribute(
      'data-title',
      'Wikipedia article for Battle of Actium'
    );
  });

  it('shows the German texts when German is active', async () => {
    await act(() => i18n.changeLanguage('de'));
    render(<MarkerDrawerContent marker={{ ...ACTIUM, data: { description: 'Seeschlacht' } }} />);

    expect(screen.getByTestId('type-row')).toHaveTextContent('Typ:');
    expect(screen.getByTestId('marker-type')).toHaveTextContent(/^Schlacht$/);
    expect(screen.getByTestId('year-row')).toHaveTextContent('Jahr:');
    expect(screen.getByTestId('marker-year')).toHaveTextContent(/^31 v\. Chr\.$/);
    expect(screen.getByTestId('description-section')).toHaveTextContent('Beschreibung:');
    expect(screen.getByTestId('details-section')).toHaveAttribute('aria-label', 'Marker-Details');
    expect(screen.getByTestId('article-section')).toHaveAttribute(
      'aria-label',
      'Wikipedia-Artikel'
    );
    // The marker's name is data and stays as the API sent it
    expect(screen.getByTestId('mock-article-iframe')).toHaveAttribute(
      'data-title',
      'Wikipedia-Artikel zu Battle of Actium'
    );
  });

  it('changes the type name and the year when the language changes while it is shown', async () => {
    render(<MarkerDrawerContent marker={ACTIUM} />);
    expect(screen.getByTestId('marker-type')).toHaveTextContent(/^Battle$/);

    await act(() => i18n.changeLanguage('de'));

    expect(screen.getByTestId('marker-type')).toHaveTextContent(/^Schlacht$/);
    expect(screen.getByTestId('marker-year')).toHaveTextContent(/^31 v\. Chr\.$/);
  });

  it('formats years and names types in the active language', async () => {
    expect(formatYear(1066)).toBe('1066 CE');
    expect(getMarkerTypeName('s')).toBe('Scholar');

    await act(() => i18n.changeLanguage('de'));

    expect(formatYear(-753)).toBe('753 v. Chr.');
    expect(formatYear(1066)).toBe('1066 n. Chr.');
    expect(getMarkerTypeName('s')).toBe('Gelehrter');
    // A type the app has no name for keeps the API's value, capitalized
    expect(getMarkerTypeName('monument')).toBe('Monument');
  });
});
