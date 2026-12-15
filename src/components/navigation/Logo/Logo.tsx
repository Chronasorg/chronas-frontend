/**
 * Logo Component
 *
 * Displays the Chronas logo as inline SVG for CSS styling.
 * A click opens the info dialog on its Welcome tab, like the Help item. There
 * is no /info route: the href is kept for the link semantics only.
 * Matches production styling (light theme).
 *
 * Production reference: chronas/src/components/menu/Menu.js
 * - Uses SVG from /images/newLogo10.svg with react-inlinesvg
 * - Has logoMenuContainer + lightTheme classes
 * - CSS targets svg g { fill: #1f1f1f } for light theme
 * - marginBottom: 24px, width: 50px
 *
 * Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
 */

import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import styles from './Logo.module.css';
import { LOGO_SVG_PATHS } from './logoSvgPaths';
import { useUIStore } from '../../../stores/uiStore';

/**
 * Maps theme name to CSS module class name.
 */
const themeClassMap: Record<string, string> = {
  light: 'lightTheme',
  dark: 'darkTheme',
  luther: 'lutherTheme',
};

/**
 * Logo component props
 */
export interface LogoProps {
  /** Additional CSS class name */
  className?: string | undefined;
  /** Test ID for testing */
  testId?: string;
}

/**
 * Logo component that displays the Chronas logo and opens the info dialog.
 * Uses inline SVG so CSS can style the fill color for light/dark themes.
 */
export function Logo({ className, testId }: LogoProps) {
  const { t } = useTranslation();
  const { theme } = useUIStore();
  const openInfoDialog = useUIStore((s) => s.openInfoDialog);
  const themeClass = themeClassMap[theme] ?? 'lightTheme';

  const combinedClassName = [
    styles['logo'] ?? '',
    styles['logoMenuContainer'] ?? '',
    styles[themeClass] ?? '',
    className ?? '',
  ].filter(Boolean).join(' ');

  return (
    <Link
      to="/info"
      className={combinedClassName}
      aria-label={t('nav.logo')}
      data-testid={testId}
      onClick={(event) => {
        // Without this the router follows /info, finds no route and sends the
        // user back to the map: the logo did nothing.
        event.preventDefault();
        openInfoDialog('welcome');
      }}
    >
      <svg
        version="1.0"
        xmlns="http://www.w3.org/2000/svg"
        width="50px"
        height="50px"
        viewBox="0 0 14930 16000"
        preserveAspectRatio="xMidYMid meet"
        className={styles['logo-svg'] ?? ''}
        aria-hidden="true"
      >
        <g id="layer101" fill="currentColor" stroke="none">
          {LOGO_SVG_PATHS.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </svg>
    </Link>
  );
}

export default Logo;
