import { escapeHtml, mapQuery } from './staticHtml.ts';
import { atlasPages } from './atlas.ts';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { SUPPORTED_LANGUAGES } from '../src/i18n/languages.ts';
import { cards, cardPath, type CardLanguage, type StoryCard } from '../src/utils/storyPreview.ts';

// Build-only copy, separate from the interactive app's language bundles.
type Copy = Record<StoryCard['ruler'], string> & { description: string };
const copy: Record<CardLanguage, Copy> = {
  en: {
    GLH: 'Golden Horde',
    KHA: 'Mongol Empire',
    BYZ: 'Byzantine Empire',
    ROM: 'Roman Empire',
    TUR: 'Ottoman Empire',
    description: 'Explore the interactive map and watch the empire change over time.',
  },
  de: {
    GLH: 'Goldene Horde',
    KHA: 'Mongolisches Reich',
    BYZ: 'Byzantinisches Reich',
    ROM: 'Römisches Reich',
    TUR: 'Osmanisches Reich',
    description:
      'Entdecke auf der interaktiven Karte, wie sich das Reich im Laufe der Zeit veränderte.',
  },
  fr: {
    GLH: 'Horde d’or',
    KHA: 'Empire mongol',
    BYZ: 'Empire byzantin',
    ROM: 'Empire romain',
    TUR: 'Empire ottoman',
    description: 'Découvrez l’évolution de cet empire au fil du temps sur la carte interactive.',
  },
  es: {
    GLH: 'Horda de Oro',
    KHA: 'Imperio mongol',
    BYZ: 'Imperio bizantino',
    ROM: 'Imperio romano',
    TUR: 'Imperio otomano',
    description: 'Explora el mapa interactivo y descubre cómo cambió el imperio con el tiempo.',
  },
  it: {
    GLH: 'Orda d’Oro',
    KHA: 'Impero mongolo',
    BYZ: 'Impero bizantino',
    ROM: 'Impero romano',
    TUR: 'Impero ottomano',
    description: 'Esplora la mappa interattiva e scopri come è cambiato l’impero nel tempo.',
  },
  pt: {
    GLH: 'Horda de Ouro',
    KHA: 'Império Mongol',
    BYZ: 'Império Bizantino',
    ROM: 'Império Romano',
    TUR: 'Império Otomano',
    description: 'Explora o mapa interativo e descobre como o império mudou ao longo do tempo.',
  },
  nl: {
    GLH: 'Gouden Horde',
    KHA: 'Mongoolse Rijk',
    BYZ: 'Byzantijnse Rijk',
    ROM: 'Romeinse Rijk',
    TUR: 'Ottomaanse Rijk',
    description: 'Ontdek op de interactieve kaart hoe het rijk door de eeuwen heen veranderde.',
  },
  pl: {
    GLH: 'Złota Orda',
    KHA: 'Imperium Mongolskie',
    BYZ: 'Cesarstwo Bizantyjskie',
    ROM: 'Cesarstwo Rzymskie',
    TUR: 'Imperium Osmańskie',
    description: 'Odkryj na interaktywnej mapie, jak zmieniało się imperium na przestrzeni lat.',
  },
  sv: {
    GLH: 'Gyllene horden',
    KHA: 'Mongolväldet',
    BYZ: 'Bysantinska riket',
    ROM: 'Romerska riket',
    TUR: 'Osmanska riket',
    description: 'Utforska den interaktiva kartan och se hur riket förändrades med tiden.',
  },
  ru: {
    GLH: 'Золотая Орда',
    KHA: 'Монгольская империя',
    BYZ: 'Византийская империя',
    ROM: 'Римская империя',
    TUR: 'Османская империя',
    description: 'Проследите на интерактивной карте, как менялась империя с течением времени.',
  },
  el: {
    GLH: 'Χρυσή Ορδή',
    KHA: 'Μογγολική Αυτοκρατορία',
    BYZ: 'Βυζαντινή Αυτοκρατορία',
    ROM: 'Ρωμαϊκή Αυτοκρατορία',
    TUR: 'Οθωμανική Αυτοκρατορία',
    description: 'Δείτε στον διαδραστικό χάρτη πώς άλλαξε η αυτοκρατορία με το πέρασμα του χρόνου.',
  },
  tr: {
    GLH: 'Altın Orda',
    KHA: 'Moğol İmparatorluğu',
    BYZ: 'Bizans İmparatorluğu',
    ROM: 'Roma İmparatorluğu',
    TUR: 'Osmanlı İmparatorluğu',
    description: 'Etkileşimli haritada imparatorluğun zaman içinde nasıl değiştiğini keşfedin.',
  },
  ar: {
    GLH: 'القبيلة الذهبية',
    KHA: 'الإمبراطورية المغولية',
    BYZ: 'الإمبراطورية البيزنطية',
    ROM: 'الإمبراطورية الرومانية',
    TUR: 'الدولة العثمانية',
    description: 'استكشف الخريطة التفاعلية واكتشف كيف تغيّرت الإمبراطورية عبر الزمن.',
  },
  hi: {
    GLH: 'गोल्डन होर्ड',
    KHA: 'मंगोल साम्राज्य',
    BYZ: 'बीजान्टिन साम्राज्य',
    ROM: 'रोमन साम्राज्य',
    TUR: 'उस्मानी साम्राज्य',
    description: 'इंटरैक्टिव मानचित्र पर देखें कि समय के साथ साम्राज्य कैसे बदला।',
  },
  ja: {
    GLH: 'ジョチ・ウルス',
    KHA: 'モンゴル帝国',
    BYZ: '東ローマ帝国',
    ROM: 'ローマ帝国',
    TUR: 'オスマン帝国',
    description: 'インタラクティブな地図で、時代とともに移り変わる帝国の姿をたどりましょう。',
  },
  zh: {
    GLH: '金帐汗国',
    KHA: '蒙古帝国',
    BYZ: '拜占庭帝国',
    ROM: '罗马帝国',
    TUR: '奥斯曼帝国',
    description: '在互动地图上探索帝国如何随时间变迁。',
  },
  vi: {
    GLH: 'Kim Trướng hãn quốc',
    KHA: 'Đế quốc Mông Cổ',
    BYZ: 'Đế quốc Đông La Mã',
    ROM: 'Đế quốc La Mã',
    TUR: 'Đế quốc Ottoman',
    description: 'Khám phá bản đồ tương tác để xem đế quốc thay đổi như thế nào qua thời gian.',
  },
  ca: {
    GLH: 'Horda d’Or',
    KHA: 'Imperi Mongol',
    BYZ: 'Imperi Romà d’Orient',
    ROM: 'Imperi Romà',
    TUR: 'Imperi Otomà',
    description:
      'Explora el mapa interactiu i descobreix com va canviar l’imperi al llarg del temps.',
  },
};

function render(card: StoryCard, code: CardLanguage, image: string): string {
  const { ruler, year } = card;
  const translation = copy[code];
  const title = escapeHtml(`${translation[ruler]} · ${String(year)} · Chronas`);
  const description = escapeHtml(translation.description);
  return `<!doctype html>
<html lang="${code}" dir="${code === 'ar' ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta property="og:type" content="website">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <link rel="canonical" href="https://chronas.org${cardPath(card, code)}">
  <meta property="og:url" content="https://chronas.org${cardPath(card, code)}">
  <meta property="og:image" content="https://chronas.org${image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${title}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="https://chronas.org${image}">
  <meta name="twitter:image:alt" content="${title}">
  <script defer src="/s/open-v1.js"></script>
</head>
<body>
  <main><a href="/#/?${escapeHtml(mapQuery(card))}">${title}</a><p>${description}</p></main>
  <footer dir="ltr"><a href="https://chronas.org/">Chronas</a> · Wikipedia ·
    <a rel="license" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a> ·
    Natural Earth · OpenFreeMap · OpenMapTiles · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
  </footer>
</body>
</html>\n`;
}

export function previewPages(): Map<string, string> {
  const pages = new Map<string, string>();
  for (const card of cards) {
    const image = `/s/${card.ruler}-${String(card.year)}-v2.jpg`;
    for (const { code } of SUPPORTED_LANGUAGES) {
      pages.set(cardPath(card, code), render(card, code, image));
    }
  }
  return pages;
}

export function storyCards(): Plugin {
  let noindex = false;
  const pages = previewPages();
  return {
    name: 'chronas-story-cards',
    configResolved(config) {
      const environment = process.env.CHRONAS_ENV ?? config.mode;
      noindex =
        environment === 'staging' || (config.command === 'build' && environment !== 'production');
      for (const [path, content] of atlasPages(noindex)) pages.set(path, content);
    },
    transformIndexHtml() {
      return noindex ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } }] : [];
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const html = pages.get(req.url?.split('?')[0] ?? '');
        if (!html) {
          next();
          return;
        }
        const type = req.url?.split('?')[0]?.endsWith('.xml')
          ? 'application/xml'
          : req.url?.split('?')[0]?.endsWith('.txt')
            ? 'text/plain'
            : 'text/html';
        res.setHeader('Content-Type', type + '; charset=utf-8');
        res.end(html);
      });
    },
    generateBundle() {
      for (const card of cards) {
        const image = `s/${card.ruler}-${String(card.year)}-v2.jpg`;
        if (!existsSync(resolve('public', image))) this.error(`Missing story map: ${image}`);
      }
      for (const [path, source] of pages) {
        this.emitFile({ type: 'asset', fileName: path.slice(1), source });
      }
    },
  };
}

// Reuse the final app shell, including asset hashes, CSP-compatible scripts and staging noindex.
export function germanHome(): Plugin {
  return {
    name: 'chronas-german-home',
    enforce: 'post',
    generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (index?.type !== 'asset' || typeof index.source !== 'string')
        this.error('Missing built app shell');
      const source = index.source
        .replace('<html lang="en">', '<html lang="de">')
        .replaceAll(
          'Chronas - Interactive Historical Map',
          'Chronas – Interaktive Weltkarte zur Geschichte'
        )
        .replace(
          /<meta name="description" content="[^"]*"/,
          '<meta name="description" content="Entdecke 5.000 Jahre Weltgeschichte auf einer interaktiven Karte. Verfolge, wie sich Grenzen, Reiche und Kulturen verändert haben."'
        )
        .replace(
          /<meta property="og:description" content="[^"]*"/,
          '<meta property="og:description" content="Erkunde 5.000 Jahre Weltgeschichte und verfolge, wie sich Grenzen und Reiche verändert haben."'
        )
        .replace(
          'Chronas map of the Roman Empire in 117 AD',
          'Karte des Römischen Reichs im Jahr 117 n. Chr.'
        )
        .replace('Chronas Interactive Historical Map', 'Interaktive Geschichtskarte von Chronas')
        .replace(
          'Explore changing borders through time or read the <a href="/atlas.html">historical atlas</a>.',
          'Entdecke den Wandel der Grenzen im <a href="/atlas.html">historischen Atlas (Englisch)</a>.'
        );
      this.emitFile({ type: 'asset', fileName: 'index.de.html', source });
    },
  };
}
