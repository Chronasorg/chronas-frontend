/**
 * Tests for the error boundaries: a failing part of the page shows its
 * fallback (or nothing) instead of unmounting everything around it.
 */

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { resetExceptionTracking } from '@/analytics/trackExceptions';
import { AppErrorBoundary, SectionErrorBoundary } from './ErrorBoundary';

function Fails({ message = 'render failed' }: { message?: string }): never {
  throw new Error(message);
}

function FailsInEffect() {
  useEffect(() => {
    throw new Error('effect failed');
  }, []);
  return <p>before the effect</p>;
}

function Works({ text = 'section content' }: { text?: string }) {
  return <p>{text}</p>;
}

describe('SectionErrorBoundary', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // React and the boundary both log the caught error
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
  });

  it('renders its children when nothing fails', () => {
    render(
      <SectionErrorBoundary name="test">
        <Works />
      </SectionErrorBoundary>
    );
    expect(screen.getByText('section content')).toBeInTheDocument();
  });

  it('shows nothing for a failed section by default and keeps its siblings', () => {
    render(
      <div>
        <p>sibling</p>
        <SectionErrorBoundary name="test">
          <Fails />
        </SectionErrorBoundary>
      </div>
    );
    expect(screen.getByText('sibling')).toBeInTheDocument();
    expect(screen.queryByText('section content')).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith(
      '[test] failed to render:',
      expect.objectContaining({ message: 'render failed' }),
      expect.anything()
    );
  });

  it('shows the fallback for a failed section', () => {
    render(
      <SectionErrorBoundary name="test" fallback={<p>fallback shown</p>}>
        <Fails />
      </SectionErrorBoundary>
    );
    expect(screen.getByText('fallback shown')).toBeInTheDocument();
  });

  it('catches an error thrown in an effect', () => {
    render(
      <SectionErrorBoundary name="test" fallback={<p>fallback shown</p>}>
        <FailsInEffect />
      </SectionErrorBoundary>
    );
    expect(screen.getByText('fallback shown')).toBeInTheDocument();
    expect(screen.queryByText('before the effect')).not.toBeInTheDocument();
  });

  it('keeps the fallback while resetKey stays the same', () => {
    const { rerender } = render(
      <SectionErrorBoundary name="test" resetKey="a" fallback={<p>fallback shown</p>}>
        <Fails />
      </SectionErrorBoundary>
    );
    rerender(
      <SectionErrorBoundary name="test" resetKey="a" fallback={<p>fallback shown</p>}>
        <Works />
      </SectionErrorBoundary>
    );
    expect(screen.getByText('fallback shown')).toBeInTheDocument();
  });

  it('renders the children again when resetKey changes', () => {
    const { rerender } = render(
      <SectionErrorBoundary name="test" resetKey="a" fallback={<p>fallback shown</p>}>
        <Fails />
      </SectionErrorBoundary>
    );
    rerender(
      <SectionErrorBoundary name="test" resetKey="b" fallback={<p>fallback shown</p>}>
        <Works text="next content" />
      </SectionErrorBoundary>
    );
    expect(screen.getByText('next content')).toBeInTheDocument();
    expect(screen.queryByText('fallback shown')).not.toBeInTheDocument();
  });
});

describe('error boundaries and analytics', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  let gtag: Mock<(...args: unknown[]) => void>;

  beforeEach(() => {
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

  it('reports a failed section as an exception that is not fatal', () => {
    render(
      <SectionErrorBoundary name="timeline">
        <Fails message="no axis" />
      </SectionErrorBoundary>
    );

    expect(gtag).toHaveBeenCalledWith('event', 'exception', {
      description: 'Error: no axis [timeline]',
      fatal: false,
    });
  });

  it('reports a failed app as a fatal exception', () => {
    render(
      <AppErrorBoundary>
        <Fails message="no store" />
      </AppErrorBoundary>
    );

    expect(gtag).toHaveBeenCalledWith('event', 'exception', {
      description: 'Error: no store [app]',
      fatal: true,
    });
  });

  it('does not fail without Google Analytics', () => {
    delete window.gtag;

    render(
      <SectionErrorBoundary name="timeline" fallback={<p>fallback</p>}>
        <Fails />
      </SectionErrorBoundary>
    );

    expect(screen.getByText('fallback')).toBeInTheDocument();
  });
});

describe('AppErrorBoundary', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
  });

  it('renders the app when nothing fails', () => {
    render(
      <AppErrorBoundary>
        <Works text="the app" />
      </AppErrorBoundary>
    );
    expect(screen.getByText('the app')).toBeInTheDocument();
    expect(screen.queryByTestId('app-error')).not.toBeInTheDocument();
  });

  it('shows a message and a reload button instead of a blank page', () => {
    render(
      <AppErrorBoundary>
        <Fails />
      </AppErrorBoundary>
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong');
    expect(alert).toHaveTextContent('Reloading it usually helps.');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith(
      '[app] failed to render:',
      expect.objectContaining({ message: 'render failed' }),
      expect.anything()
    );
  });

  it('reloads the page from the button', () => {
    // window.location.reload can't be replaced in jsdom
    const reload = vi.fn();
    class TestBoundary extends AppErrorBoundary {
      override handleReload = reload;
    }
    render(
      <TestBoundary>
        <Fails />
      </TestBoundary>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not show its message for an error a section boundary caught', () => {
    render(
      <AppErrorBoundary>
        <p>rest of the app</p>
        <SectionErrorBoundary name="section">
          <Fails />
        </SectionErrorBoundary>
      </AppErrorBoundary>
    );
    expect(screen.getByText('rest of the app')).toBeInTheDocument();
    expect(screen.queryByTestId('app-error')).not.toBeInTheDocument();
  });
});
