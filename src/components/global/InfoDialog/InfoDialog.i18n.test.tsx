import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { InfoDialog } from './InfoDialog';

/**
 * The info dialog's texts come from the language files. Three of its sentences
 * have a highlight or a button inside; they are one text each, and <Trans> puts
 * the element where the text has its tag.
 */
describe('InfoDialog texts', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  /** The texts of the paragraphs of the open tab, in order */
  function paragraphs(panel: HTMLElement): (string | null)[] {
    return [...panel.querySelectorAll('p')].map((p) => p.textContent);
  }

  describe('in English', () => {
    it('keeps the sentences of the Welcome tab as they were written in the component', () => {
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);

      expect(paragraphs(screen.getByTestId('info-panel-welcome'))).toEqual([
        'Chronas is a history map application with over 50 million data points which users can curate and contribute to (similar to Wikipedia).',
        'Before you dive in, make sure to watch the short Tutorial Video in the How To section.',
        'If you have any inquiries, comments or questions, please use the Contact page.',
      ]);
      expect(screen.getByTestId('welcome-howto-link')).toHaveTextContent(/^Tutorial Video$/);
      expect(screen.getByTestId('welcome-contact-link')).toHaveTextContent(/^Contact$/);
    });

    it('names the dialog, its tabs and its close button', () => {
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByRole('dialog', { name: 'Information' })).toBeInTheDocument();
      expect(screen.getByRole('tablist', { name: 'Information tabs' })).toBeInTheDocument();
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
        'Welcome',
        'How To',
        'Contact',
      ]);
      expect(screen.getByTestId('info-dialog-close')).toHaveAccessibleName('Close');
    });

    it('keeps the credit for the translations with its link', () => {
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('info-tab-contact'));

      expect(screen.getByText(/^Translations by/, { selector: 'p' })).toHaveTextContent(
        'Translations by Ilya Vorontsov (Russian), Michel Gansmann (French), Yáser I. Mejías (Spanish), Dietmar Aumann (German) and Peiqi Shen (Chinese)'
      );
      expect(screen.getByRole('link', { name: 'Ilya Vorontsov' })).toHaveAttribute(
        'href',
        'https://twitter.com/vorontsovie'
      );
      expect(screen.getByRole('button', { name: 'Email Dietmar Aumann' })).toBeInTheDocument();
    });
  });

  describe('in German', () => {
    it('shows the Welcome tab in German', async () => {
      await act(() => i18n.changeLanguage('de'));
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);

      expect(screen.getByRole('dialog', { name: 'Informationen' })).toBeInTheDocument();
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
        'Willkommen',
        'Anleitung',
        'Kontakt',
      ]);
      expect(screen.getByRole('heading', { name: 'Willkommen bei Chronas' })).toBeInTheDocument();
      expect(paragraphs(screen.getByTestId('info-panel-welcome'))).toEqual([
        'Chronas ist eine Geschichtskarten-Anwendung mit über 50 Millionen Datenpunkten, die Nutzer pflegen und ergänzen können (ähnlich wie Wikipedia).',
        'Bevor Sie loslegen, sehen Sie sich am besten das kurze Einführungsvideo im Bereich „Anleitung“ an.',
        'Für Anfragen, Anmerkungen oder Fragen nutzen Sie bitte die Seite Kontakt.',
      ]);
      expect(screen.getByTestId('social-twitter')).toHaveTextContent('Folgen Sie uns auf Twitter');
      expect(screen.getByTestId('info-dialog-close')).toHaveAccessibleName('Schließen');
      // The Latin flourish and the version stay as they are
      expect(screen.getByTestId('welcome-begin-button')).toHaveTextContent('Sic infit!');
      expect(screen.queryByText(/Welcome to Chronas/)).not.toBeInTheDocument();
    });

    it('keeps the buttons inside the translated sentences working', async () => {
      await act(() => i18n.changeLanguage('de'));
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);

      const tutorial = screen.getByTestId('welcome-howto-link');
      expect(tutorial).toHaveTextContent(/^Einführungsvideo$/);
      fireEvent.click(tutorial);

      const howTo = screen.getByTestId('info-panel-howto');
      expect(howTo).toHaveTextContent('Bedienung in etwa 5 Minuten');
      expect(screen.getByTitle('Chronas – Bedienung')).toBeInTheDocument();
    });

    it('shows the Contact tab in German', async () => {
      await act(() => i18n.changeLanguage('de'));
      render(<InfoDialog isOpen={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('welcome-contact-link'));

      const contact = screen.getByTestId('info-panel-contact');
      expect(contact).toHaveTextContent('Feedback auf GitHub geben');
      expect(screen.getByTestId('contact-github-link')).toHaveTextContent('GitHub öffnen');
      expect(screen.getByRole('heading', { name: 'Entwickler' })).toBeInTheDocument();
      expect(contact).toHaveTextContent('Gründer, Frontend- und Backend-Entwicklung');
      expect(screen.getByRole('button', { name: 'E-Mail an Joachim Aumann' })).toBeInTheDocument();
      // The names in the credit stay, the languages are translated
      expect(screen.getByRole('link', { name: 'Ilya Vorontsov' })).toHaveAttribute(
        'href',
        'https://twitter.com/vorontsovie'
      );
      expect(contact).toHaveTextContent('Michel Gansmann (Französisch)');
    });
  });

  it('changes its texts when the language changes while it is open', async () => {
    render(<InfoDialog isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByTestId('info-tab-howto')).toHaveTextContent('How To');

    await act(() => i18n.changeLanguage('de'));

    expect(screen.getByTestId('info-tab-howto')).toHaveTextContent('Anleitung');
    expect(screen.getByTestId('welcome-contact-link')).toHaveTextContent(/^Kontakt$/);
  });
});
