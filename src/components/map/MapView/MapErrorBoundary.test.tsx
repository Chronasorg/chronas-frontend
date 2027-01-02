import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../../i18n/i18n';
import { resetExceptionTracking } from '../../../analytics/trackExceptions';
import { MapErrorBoundary } from './MapErrorBoundary';

function Fails(): never {
  throw new TypeError('WebGL2 not supported');
}

describe('MapErrorBoundary', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  let gtag: Mock<(...args: unknown[]) => void>;

  beforeEach(() => {
    // React and the boundary both log the caught error
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gtag = vi.fn<(...args: unknown[]) => void>();
    window.gtag = gtag;
  });

  afterEach(async () => {
    cleanup();
    consoleError.mockRestore();
    resetExceptionTracking();
    delete window.gtag;
    await act(() => i18n.changeLanguage('en'));
  });

  it('renders the map when nothing fails', () => {
    render(
      <MapErrorBoundary>
        <p>the map</p>
      </MapErrorBoundary>
    );

    expect(screen.getByText('the map')).toBeInTheDocument();
    expect(gtag).not.toHaveBeenCalled();
  });

  it('reports a map that failed to render as a fatal exception', () => {
    const onError = vi.fn();
    render(
      <MapErrorBoundary onError={onError}>
        <Fails />
      </MapErrorBoundary>
    );

    expect(gtag).toHaveBeenCalledWith('event', 'exception', {
      description: 'TypeError: WebGL2 not supported [map]',
      fatal: true,
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('shows the English texts in place of the map that failed', () => {
    render(
      <MapErrorBoundary>
        <Fails />
      </MapErrorBoundary>
    );

    // tests/monitoring/mapHealth.ts looks for this heading
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(
      screen.getByText('The map failed to load. This could be due to a temporary issue.')
    ).toBeInTheDocument();
    // The message of the error is not translated
    expect(screen.getByText('WebGL2 not supported')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh Page' })).toBeInTheDocument();
  });

  it('changes its texts when the language changes while it is shown', async () => {
    render(
      <MapErrorBoundary>
        <Fails />
      </MapErrorBoundary>
    );

    await act(() => i18n.changeLanguage('de'));

    expect(screen.getByRole('heading', { name: 'Etwas ist schiefgelaufen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Seite neu laden' })).toBeInTheDocument();

    await act(() => i18n.changeLanguage('zh'));
    expect(screen.getByRole('heading', { name: '出了点问题' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新页面' })).toBeInTheDocument();
    expect(screen.getByText('WebGL2 not supported')).toBeInTheDocument();
  });
});
