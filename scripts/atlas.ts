import { cards } from '../src/utils/storyPreview.ts';
import { escapeHtml, mapQuery } from './staticHtml.ts';

const origin = 'https://chronas.org';
const catalogue = '/atlas.html';
const articles = [
  {
    path: '/atlas/roman-empire-117.html',
    ruler: 'ROM',
    year: 117,
    title: 'The Roman Empire in 117 AD',
    lead: 'How long did Rome hold its eastern conquests? Follow the Euphrates to see why a map of 117 captures a turning point.',
    text: 'In 116, Trajan’s army pushed into Mesopotamia during his war against Parthia. Roman garrisons faced revolts even before the campaign was over. When Hadrian succeeded Trajan in 117, he gave up much of the territory Rome had just claimed.',
    guide:
      'Start in Italy and trace the Mediterranean coast east to Syria. Compare the frontier beyond the Euphrates with the map for 125. A single year cannot show the sequence of advances and withdrawals, or where garrisons actually held ground.',
    alt: 'Roman territory around the Mediterranean in 117, with Italy near the centre',
    source: 'Harvard, First Empires · Trajan and Hadrian in Assyria',
    url: 'https://hist1039-18.omeka.fas.harvard.edu/items/show/345',
  },
  {
    path: '/atlas/byzantine-empire-1025.html',
    ruler: 'BYZ',
    year: 1025,
    title: 'The Byzantine Empire in 1025',
    lead: 'Look west from Constantinople into the Balkans and east across Anatolia at the end of Basil II’s reign.',
    text: 'Basil II annexed Bulgaria in 1018 after a long struggle for control of the Balkans. Some local autonomy survived the conquest. In the east, Byzantine power reached into the Caucasus. By the time Basil died in 1025, the empire held territory in both the Balkans and Anatolia.',
    guide:
      'Find the narrow Bosporus between Europe and Asia. Switch between 1000 and 1025 while looking northwest of Constantinople. The change in colour represents a change of ruler. It tells us little about the languages or local institutions that persisted.',
    alt: 'Byzantine lands across the Balkans and Anatolia in 1025',
    source: 'Columbia Encyclopedia · Basil II',
    url: 'https://www.infoplease.com/encyclopedia/people/history/byzantine/basil-ii',
  },
  {
    path: '/atlas/mongol-empire-1263.html',
    ruler: 'KHA',
    year: 1263,
    title: 'The Mongol Empire in 1263',
    lead: 'Who could speak for the Mongol Empire in 1263? The answer depended on which of two brothers you asked.',
    text: 'From 1260 to 1264, Kublai Khan and his younger brother Ariq Böke fought over succession to the position of Great Khan. Both gathered allies. In 1263 the struggle was still unresolved, so reading the empire as a single chain of command would be misleading.',
    guide:
      'Begin in the Altai region and zoom out until you can see northern China and Central Asia together. Compare 1259 with 1263. A ruler label at this scale cannot capture competing allegiances within the same territory.',
    alt: 'Mongol territories across Asia during the succession struggle in 1263',
    source: 'Távol-keleti Tanulmányok · 17 (2025), issue 1, p. 58 (PDF)',
    url: 'https://www.epa.hu/04500/04539/00029/pdf/EPA04539_tavol-keleti_tanulmanyok_2025_1.pdf#page=58',
  },
];

export function atlasPages(noindex: boolean) {
  const pages = new Map<string, string>();
  const links = articles
    .map((a) => `<li><a href="${a.path}">${escapeHtml(a.title)}</a></li>`)
    .join('');
  function add(path: string, title: string, lead: string, image: string, body: string) {
    const canonical = origin + path;
    pages.set(
      path,
      `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${noindex ? '<meta name="robots" content="noindex">' : ''}
<title>${escapeHtml(title)} | Chronas</title>
<meta name="description" content="${escapeHtml(lead)}">
<link rel="canonical" href="${canonical}">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:type" content="website">
<meta property="og:description" content="${escapeHtml(lead)}">
<meta property="og:image" content="${origin + image}">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/atlas-v1.css">
</head><body>
<nav><a href="/">Chronas</a> / <a href="${catalogue}">Historical atlas</a></nav>
<main><h1>${escapeHtml(title)}</h1><p class="lead">${escapeHtml(lead)}</p>${body}</main>
<footer>Map by Chronas · Wikipedia · Natural Earth · OpenFreeMap · OpenMapTiles ·
<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> ·
<a rel="license" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></footer>
</body></html>`
    );
  }
  add(
    catalogue,
    'Historical atlas',
    'Choose a year to read about an empire, then explore its borders on the interactive map.',
    '/s/ROM-117-v2.jpg',
    `<ul>${links}</ul><p>Each map reconstructs one year. Borders are approximate and the notes explain where control was disputed.</p>`
  );
  for (const a of articles) {
    const card = cards.find((c) => c.ruler === a.ruler && c.year === a.year);
    if (!card) throw new Error(`Missing story for ${a.path}`);
    const image = `/s/${a.ruler}-${String(a.year)}-v2.jpg`;
    add(
      a.path,
      a.title,
      a.lead,
      image,
      `
<img width="1200" height="630" src="${image}" alt="${escapeHtml(a.alt)}">
<a class="open" href="/?utm_source=atlas&amp;utm_medium=referral&amp;utm_content=${escapeHtml(a.path.slice(7, -5))}#/?${escapeHtml(mapQuery(card))}">Explore the interactive map in ${String(a.year)} →</a>
<p>${escapeHtml(a.text)}</p><h2>Reading the map</h2><p>${escapeHtml(a.guide)}</p>
<p>Source · <a href="${escapeHtml(a.url)}">${escapeHtml(a.source)}</a></p>
<h2>Explore the atlas</h2><ul>${links}</ul>`
    );
  }
  const urls = ['/', ...pages.keys()].map((path) => `<url><loc>${origin + path}</loc></url>`);
  pages.set(
    '/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('\n')}</urlset>\n`
  );
  pages.set(
    '/robots.txt',
    noindex
      ? 'User-agent: *\nDisallow: /\n'
      : `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`
  );
  return pages;
}
