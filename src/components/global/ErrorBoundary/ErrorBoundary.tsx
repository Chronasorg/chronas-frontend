/**
 * Error boundaries for the parts of the page that render API data.
 *
 * An error while rendering, or in an effect, that no boundary catches
 * unmounts the whole React tree and leaves a blank page. MapView has its own
 * boundary (MapErrorBoundary); these cover the rest:
 *
 * - `SectionErrorBoundary` keeps one failing part (the timeline, the content
 *   of the right drawer) from taking the page with it. It shows `fallback` (by
 *   default nothing) until `resetKey` changes.
 * - `AppErrorBoundary` is the last one, around the whole app: a short message
 *   and a reload button instead of a blank page.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { trackRenderError } from '@/analytics/trackExceptions';
import i18n from '@/i18n/i18n';
import styles from './ErrorBoundary.module.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

export interface SectionErrorBoundaryProps {
  /** Name of the section in the console message */
  name: string;
  children: ReactNode;
  /** What to show instead of a failed section (default: nothing) */
  fallback?: ReactNode;
  /** A new value renders the children again, e.g. the content the section shows */
  resetKey?: unknown;
  /** Called once the fallback is shown, e.g. to let the next render try again */
  onError?: (error: Error) => void;
}

export class SectionErrorBoundary extends Component<SectionErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(`[${this.props.name}] failed to render:`, error, errorInfo.componentStack);
    // React hands a caught render error to the boundary only, never to window.onerror
    trackRenderError(error, this.props.name);
    this.props.onError?.(error);
  }

  override componentDidUpdate(prevProps: SectionErrorBoundaryProps): void {
    if (this.state.hasError && !Object.is(prevProps.resetKey, this.props.resetKey)) {
      this.setState({ hasError: false });
    }
  }

  override render(): ReactNode {
    return this.state.hasError ? (this.props.fallback ?? null) : this.props.children;
  }
}

export interface AppErrorBoundaryProps {
  children: ReactNode;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[app] failed to render:', error, errorInfo.componentStack);
    trackRenderError(error, 'app', true);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className={styles['appError']} role="alert" data-testid="app-error">
        <h1 className={styles['appErrorTitle']}>
          {i18n.t('errors.appTitle', { defaultValue: 'Something went wrong' })}
        </h1>
        <p>
          {i18n.t('errors.appMessage', {
            defaultValue: 'Chronas could not show this page. Reloading it usually helps.',
          })}
        </p>
        <button type="button" className={styles['appErrorButton']} onClick={this.handleReload}>
          {i18n.t('errors.reload', { defaultValue: 'Reload' })}
        </button>
      </div>
    );
  }
}
