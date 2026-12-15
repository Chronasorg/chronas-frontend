/**
 * Tooltip Component
 *
 * A lightweight tooltip for navigation items that appears on hover.
 * Portalled to <body> with fixed coordinates taken from the trigger, so the
 * rail's scroll area (overflow-y: auto, which clips sideways too) can't cut it off.
 *
 * Requirements: 3.5, 3.6, 8.1
 */

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import styles from './Tooltip.module.css';

/**
 * Tooltip position options
 */
export type TooltipPosition = 'right' | 'bottom-right';

/**
 * Tooltip component props
 */
export interface TooltipProps {
  /** Content to display in tooltip */
  content: string;
  /** Position relative to trigger */
  position?: TooltipPosition;
  /** Delay before showing (ms) */
  delay?: number;
  /** Children to wrap */
  children: ReactNode;
  /** Whether tooltip is disabled */
  disabled?: boolean;
  /** Test ID for testing */
  testId?: string;
}

/**
 * Tooltip component that displays content on hover.
 *
 * @param props - Tooltip props
 * @returns The tooltip wrapper element
 */
export function Tooltip({
  content,
  position = 'right',
  delay = 200,
  children,
  disabled = false,
  testId,
}: TooltipProps) {
  const [anchor, setAnchor] = useState<CSSProperties | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showTooltip = useCallback(() => {
    if (disabled) return;
    // mouseenter and focus both arrive on a click; keep a single timer
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    timeoutRef.current = setTimeout(() => {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;
      setAnchor(
        position === 'bottom-right'
          ? { left: rect.right + 6, top: rect.bottom + 6 }
          : { left: rect.right + 12, top: rect.top + rect.height / 2 }
      );
    }, delay);
  }, [delay, disabled, position]);

  const hideTooltip = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setAnchor(null);
  }, []);

  // A fixed tooltip doesn't follow its trigger: hide it when anything scrolls
  // (the rail itself), the window resizes, a pointer goes down elsewhere (a tap
  // that closes the phone rail) or Escape is pressed (WCAG 1.4.13).
  const isShown = anchor !== null;
  useEffect(() => {
    if (!isShown) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideTooltip();
    };
    window.addEventListener('scroll', hideTooltip, true);
    window.addEventListener('resize', hideTooltip);
    window.addEventListener('pointerdown', hideTooltip, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', hideTooltip, true);
      window.removeEventListener('resize', hideTooltip);
      window.removeEventListener('pointerdown', hideTooltip, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isShown, hideTooltip]);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    []
  );

  const positionClass =
    position === 'bottom-right'
      ? (styles['tooltip--bottom-right'] ?? '')
      : (styles['tooltip--right'] ?? '');

  return (
    <div
      ref={wrapperRef}
      className={styles['tooltip-wrapper'] ?? ''}
      onMouseEnter={showTooltip}
      onMouseLeave={hideTooltip}
      onFocus={showTooltip}
      onBlur={hideTooltip}
      data-testid={testId}
    >
      {children}
      {anchor &&
        !disabled &&
        createPortal(
          <div
            className={`${styles['tooltip'] ?? ''} ${positionClass}`}
            style={anchor}
            role="tooltip"
            data-testid={testId ? `${testId}-content` : undefined}
          >
            {content}
          </div>,
          document.body
        )}
    </div>
  );
}

export default Tooltip;
