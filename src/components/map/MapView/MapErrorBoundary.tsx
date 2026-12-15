/**
 * MapErrorBoundary Component
 *
 * Error boundary wrapper for the MapView component.
 * Catches rendering errors and displays a fallback UI.
 *
 * Requirement 13.3: THE MapView SHALL be wrapped with an error boundary
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { trackRenderError } from '../../../analytics/trackExceptions';
import { useTranslation } from 'react-i18next';
import styles from './MapView.module.css';

/**
 * Props for the MapErrorBoundary component
 */
export interface MapErrorBoundaryProps {
  /** Child components to render */
  children: ReactNode;
  /** Optional callback when an error is caught */
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

/**
 * State for the MapErrorBoundary component
 */
export interface MapErrorBoundaryState {
  /** Whether an error has been caught */
  hasError: boolean;
  /** The caught error */
  error: Error | null;
}

interface MapErrorFallbackProps {
  /** The caught error */
  error: Error | null;
  onRetry: () => void;
  onRefresh: () => void;
}

const BUTTON_STYLE = {
  padding: '8px 16px',
  fontSize: '14px',
  cursor: 'pointer',
  color: 'white',
  border: 'none',
  borderRadius: '4px',
} as const;

/**
 * What the boundary shows in place of the map. A function component, because
 * a class cannot call useTranslation(): the hook renders the texts again when
 * the language changes.
 */
function MapErrorFallback({ error, onRetry, onRefresh }: MapErrorFallbackProps) {
  const { t } = useTranslation();

  return (
    <div className={styles['container']}>
      <div className={styles['webglError']}>
        <h2>{t('errors.appTitle')}</h2>
        <p>{t('errors.mapMessage')}</p>
        <p>{error?.message ?? t('errors.unexpected')}</p>
        <div style={{ display: 'flex', gap: '16px', marginTop: '16px' }}>
          <button onClick={onRetry} style={{ ...BUTTON_STYLE, backgroundColor: '#1976d2' }}>
            {t('errors.tryAgain')}
          </button>
          <button onClick={onRefresh} style={{ ...BUTTON_STYLE, backgroundColor: '#666' }}>
            {t('errors.refreshPage')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * MapErrorBoundary Component
 *
 * Catches errors in the MapView component tree and displays
 * a user-friendly fallback UI.
 *
 * Requirement 13.3: THE MapView SHALL be wrapped with an error boundary
 */
export class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  constructor(props: MapErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  /**
   * Updates state when an error is caught during rendering.
   */
  static getDerivedStateFromError(error: Error): MapErrorBoundaryState {
    return { hasError: true, error };
  }

  /**
   * Logs error information and calls optional callback.
   */
  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Map component error:', error);
    console.error('Error info:', errorInfo);
    // The failure analytics most needs to see: the map did not start (e.g. no WebGL)
    trackRenderError(error, 'map', true);

    // Call optional error callback
    this.props.onError?.(error, errorInfo);
  }

  /**
   * Handles the refresh button click.
   */
  handleRefresh = (): void => {
    window.location.reload();
  };

  /**
   * Handles the retry button click.
   */
  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <MapErrorFallback
          error={this.state.error}
          onRetry={this.handleRetry}
          onRefresh={this.handleRefresh}
        />
      );
    }

    return this.props.children;
  }
}

export default MapErrorBoundary;
