import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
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

  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
    resetExceptionTracking();
    delete window.gtag;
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
});
