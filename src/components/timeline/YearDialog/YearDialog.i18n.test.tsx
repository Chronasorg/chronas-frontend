import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { YearDialog } from './YearDialog';

/**
 * The dialog keeps that the input is invalid, not the message, so the message
 * follows a language change while it is shown.
 */
describe('YearDialog texts', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  function renderDialog() {
    return render(<YearDialog isOpen={true} onClose={vi.fn()} onSubmit={vi.fn()} />);
  }

  it('shows the German texts when German is active', async () => {
    await act(() => i18n.changeLanguage('de'));
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Dialog zur Jahressuche' })).toBeInTheDocument();
    expect(screen.getByTestId('year-dialog-input')).toHaveAttribute('placeholder', 'Jahr eingeben');
    expect(screen.getByTestId('year-dialog-input')).toHaveAccessibleName('Jahr eingeben');
    expect(screen.getByTestId('year-dialog-search')).toHaveAccessibleName('Zum Jahr springen');
    expect(screen.getByTestId('year-dialog-close')).toHaveAccessibleName('Dialog schließen');
    expect(screen.getByText('Gültiger Bereich: -2000 bis 2000')).toBeInTheDocument();
  });

  it('keeps a placeholder the caller passes', async () => {
    await act(() => i18n.changeLanguage('de'));
    render(<YearDialog isOpen={true} onClose={vi.fn()} onSubmit={vi.fn()} placeholder="1066" />);

    expect(screen.getByTestId('year-dialog-input')).toHaveAttribute('placeholder', '1066');
  });

  it('changes the message for an invalid year when the language changes', async () => {
    renderDialog();
    fireEvent.change(screen.getByTestId('year-dialog-input'), { target: { value: '-' } });
    fireEvent.click(screen.getByTestId('year-dialog-search'));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid year');

    await act(() => i18n.changeLanguage('de'));

    expect(screen.getByRole('alert')).toHaveTextContent('Bitte geben Sie ein gültiges Jahr ein');
  });

  it('removes the message when the input changes', () => {
    renderDialog();
    const input = screen.getByTestId('year-dialog-input');
    fireEvent.change(input, { target: { value: '-' } });
    fireEvent.click(screen.getByTestId('year-dialog-search'));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '-5' } });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
