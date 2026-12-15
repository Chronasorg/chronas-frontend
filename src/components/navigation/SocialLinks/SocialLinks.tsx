/**
 * SocialLinks — the Chronas channels at the foot of the navigation rail.
 *
 * Smaller and quieter than the nav items above them (they leave the app), set
 * off by the rail's gold hairline. Each icon takes its network's color on hover
 * or focus and names itself in the rail's tooltip.
 */

import { useTranslation } from 'react-i18next';
import { SOCIAL_LINKS } from '@/config/socialLinks';
import { trackEvent } from '@/analytics/trackEvent';
import { SocialIcon } from '@/components/global/SocialIcon/SocialIcon';
import { Tooltip } from '../Tooltip';
import styles from './SocialLinks.module.css';

const RAIL_LINKS = SOCIAL_LINKS.filter((link) => link.inRail);

export function SocialLinks() {
  const { t } = useTranslation();

  return (
    <ul className={styles['social']} aria-label={t('nav.socialMedia')} data-testid="nav-social">
      {RAIL_LINKS.map((link) => (
        <li key={link.network}>
          <Tooltip content={t(link.labelKey)} position="right">
            <a
              className={styles['link']}
              data-network={link.network}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t(link.labelKey)}
              data-testid={`nav-social-${link.network}`}
              onClick={() => {
                trackEvent('social_click', { network: link.network, placement: 'rail' });
              }}
            >
              <SocialIcon network={link.network} size={17} />
            </a>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

export default SocialLinks;
