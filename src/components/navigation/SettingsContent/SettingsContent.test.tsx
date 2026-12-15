/**
 * SettingsContent: the analytics events it sends (issue #83).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import { SettingsContent } from './SettingsContent';
import { useUIStore } from '@/stores/uiStore';

describe('SettingsContent analytics', () => {
  const gtag = vi.fn<(...args: unknown[]) => void>();
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    gtag.mockClear();
    writeText.mockReset();
    window.gtag = gtag;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    useUIStore.getState().setLocale('en');
  });

  afterEach(() => {
    delete window.gtag;
    useUIStore.getState().setLocale('en');
  });

  it('sends language_change with the new and the previous language', () => {
    render(<SettingsContent onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId('language-select'), { target: { value: 'de' } });

    expect(useUIStore.getState().locale).toBe('de');
    expect(gtag).toHaveBeenCalledWith('event', 'language_change', {
      new_language: 'de',
      previous_language: 'en',
    });
  });

  it('sends share_copy once the link is on the clipboard', async () => {
    writeText.mockResolvedValue(undefined);
    render(<SettingsContent onClose={vi.fn()} />);

    fireEvent.click(screen.getByTestId('share-copy-link'));

    await waitFor(() => {
      expect(gtag).toHaveBeenCalledWith('event', 'share_copy', {});
    });
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    // The copied URL itself is not part of the event
    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<SettingsContent onClose={vi.fn()} />);

    fireEvent.click(screen.getByTestId('share-copy-link'));

    await waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
    expect(gtag).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
