import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { cards, type StoryCard } from '../../../utils/storyPreview';
import { storyLink } from './storyLink';
import styles from './StoriesContent.module.css';

const rulers = [...new Set(cards.map((card) => card.ruler))];

export function StoriesContent({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const mobile = useIsMobile();
  function entry(card: StoryCard, name: string) {
    const { ruler, year } = card;
    return (
      <a
        key={year}
        {...storyLink(card, mobile, onClose)}
        aria-label={`${name} · ${String(year)}`}
        data-testid={`story-entry-${ruler}-${String(year)}`}
      >
        <img src={`/s/${ruler}-${String(year)}-v2.jpg`} alt="" loading="lazy" />
        <span>
          {year}
          <span aria-hidden="true">→</span>
        </span>
      </a>
    );
  }

  return (
    <div
      className={styles['catalogue']}
      data-testid="stories-content"
      dir={i18n.dir(i18n.resolvedLanguage)}
    >
      {rulers.map((ruler) => {
        const name = t(`nav.empires.${ruler}`);
        return (
          <section key={ruler}>
            <h3>{name}</h3>
            <div className={styles['years']}>
              {cards
                .filter((c) => c.ruler === ruler)
                .sort((a, b) => a.year - b.year)
                .map((card) => entry(card, name))}
            </div>
          </section>
        );
      })}
      {i18n.resolvedLanguage === 'en' && <a href="/atlas.html">Historical atlas</a>}
    </div>
  );
}
