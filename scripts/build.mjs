// Builds the static site into dist/.
//   content/recipes.json  recipe text (cleaned from the Google Doc)
//   content/zine.json     zine order, photos, captions, eggnog transcription
//   content/images.json   image sizes (written by `npm run images`)
//   src/                  CSS, JS, service worker
//   public/               images (from `npm run images`), copied as-is
// No dependencies beyond Node. All links are relative, so dist/ works from
// any folder or sub-path (Netlify, GitHub Pages, a USB stick behind a server).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const recipesRaw = json('content/recipes.json');
const zine = json('content/zine.json');
const images = json('content/images.json');

// ---------------------------------------------------------------- helpers
const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const slugify = (s) =>
  s.toLowerCase().replace(/[’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const imgSlug = (file) =>
  file.replace(/\.[a-z]+$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const pad = (n) => String(n).padStart(2, '0');
const plus = (html) => html.replace(/ \+ /g, ' <span class="plus">+</span> ');

// Vulgar fractions → stacked fractions in the body face (the web subsets of
// Crimson Pro lack ⅓ ⅔ ⅛, so build every fraction the same way).
const FRAC = { '¼': [1, 4], '½': [1, 2], '¾': [3, 4], '⅓': [1, 3], '⅔': [2, 3], '⅛': [1, 8] };
const fracRe = /(\d)?\s?([¼½¾⅓⅔⅛])/g;
function typeset(text) {
  let s = esc(text);
  s = s.replace(fracRe, (m, whole, f) => {
    const [n, d] = FRAC[f];
    return `${whole ? whole + ' ' : ''}<span class="frac" aria-hidden="true"><sup>${n}</sup>⁄<sub>${d}</sub></span><span class="visually-hidden">${f}</span>`;
  });
  // Gram weights in parentheses → quiet sans figures.
  s = s.replace(/\((~?\d[\d.,]*\s?(?:g|kg))\)/g, '<span class="grams">$1</span>');
  return s;
}

// Durations in steps become timer buttons.
const durRe = /\b(\d+)(?:\s?[–-]\s?(\d+))?\s?(min|minutes?|hrs?|hours?)\b/g;
function withTimers(html, label) {
  return html.replace(durRe, (m, a, b, unit) => {
    const mins = /^h/.test(unit) ? +a * 60 : +a;
    const maxMins = b ? (/^h/.test(unit) ? +b * 60 : +b) : null;
    return `<button type="button" class="timer-chip" data-minutes="${mins}"${maxMins ? ` data-max="${maxMins}"` : ''} data-label="${esc(label)}" aria-label="Start a ${esc(m)} timer"><svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="8" cy="9" r="5.5"/><path d="M8 6v3l2 1.5M6.5 1.5h3"/></svg>${m}</button>`;
  });
}

// Meta strings like "350°F · 9×13 pan · Makes 20" → labelled facts.
function parseMeta(meta) {
  if (!meta) return [];
  return meta.split(' · ').map((part) => {
    const p = part.trim();
    let m;
    if (/°F/.test(p)) return { k: 'Oven', v: p };
    if ((m = p.match(/^(Makes|Yields?)\s+(.*)$/i))) return { k: 'Makes', v: m[2] };
    if ((m = p.match(/^(Chill|Rest)\s+(.*)$/i))) return { k: m[1], v: m[2] };
    if (/pan|dish|sheet/i.test(p)) return { k: 'Pan', v: p.replace(/\s*pan$/i, '') };
    if (/\bmin\b|\bhr\b/.test(p)) return { k: 'Bake', v: p };
    return { k: 'Note', v: p };
  });
}

// <picture>-less responsive <img>: images are WebP (cover is PNG).
function img(file, { alt = '', sizes = '100vw', cls = '', prefix = '', eager = false, crop } = {}) {
  const s = imgSlug(file);
  const m = images[s];
  if (!m) throw new Error(`No web copy for ${file}. Run: npm run images`);
  const ext = m.ext || 'webp';
  const srcset = m.widths.map((w) => `${prefix}img/${s}-${w}.${ext} ${w}w`).join(', ');
  const mid = m.widths[Math.min(1, m.widths.length - 1)];
  const style = crop ? ` style="aspect-ratio:${crop}"` : '';
  return `<img class="${cls}" src="${prefix}img/${s}-${mid}.${ext}" srcset="${srcset}" sizes="${sizes}" width="${m.width}" height="${m.height}" alt="${esc(alt)}"${style} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
const imgUrl = (file, prefix, pick = 0) => {
  const s = imgSlug(file); const m = images[s];
  return `${prefix}img/${s}-${m.widths[Math.min(pick, m.widths.length - 1)]}.${m.ext || 'webp'}`;
};

// ---------------------------------------------------------------- recipes in zine order
const byTitle = new Map(recipesRaw.map((r) => [r.title, r]));
const recipes = zine.order.map((o, i) => {
  const r = byTitle.get(o.title);
  if (!r) throw new Error(`zine.json lists "${o.title}" but recipes.json has no such recipe`);
  const n = i + 1;
  const sections = r.sections.length ? r.sections : (o.transcription?.sections || []);
  const steps = r.steps.length ? r.steps : (o.transcription?.steps || []);
  return {
    ...r, ...o, n, no: pad(n),
    slug: `${pad(n)}-${slugify(r.title)}`,
    sections, steps,
    facts: parseMeta(r.meta),
    thumb: o.photos?.[0]?.image || o.card?.image || o.album?.image || null,
  };
});
if (recipes.length !== recipesRaw.length) {
  const missing = recipesRaw.filter((r) => !zine.order.some((o) => o.title === r.title)).map((r) => r.title);
  throw new Error(`Recipes missing from zine.json order: ${missing.join(', ')}`);
}

// ---------------------------------------------------------------- assets
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(path.join(ROOT, 'public'), DIST, { recursive: true });

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);
const css = read('src/site.css');
const js = read('src/site.js');
const cssName = `assets/site.${hash(css)}.css`;
const jsName = `assets/site.${hash(js)}.js`;
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
fs.writeFileSync(path.join(DIST, cssName), css);
fs.writeFileSync(path.join(DIST, jsName), js);

const FONTS = [
  ['@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-standard-normal.woff2', 'bodoni-moda.woff2'],
  ['@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-standard-italic.woff2', 'bodoni-moda-italic.woff2'],
  ['@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-normal.woff2', 'crimson-pro.woff2'],
  ['@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-italic.woff2', 'crimson-pro-italic.woff2'],
  ['@fontsource-variable/jost/files/jost-latin-wght-normal.woff2', 'jost.woff2'],
];
fs.mkdirSync(path.join(DIST, 'fonts'), { recursive: true });
for (const [from, to] of FONTS) fs.copyFileSync(path.join(ROOT, 'node_modules', from), path.join(DIST, 'fonts', to));

// ---------------------------------------------------------------- layout
const SITE = zine.title;
// Where the site lives on its domain; only the 404 page needs it (e.g. SITE_BASE=/coleman-christmas-cookies/ on GitHub Pages).
const BASE = (process.env.SITE_BASE || '/').replace(/\/?$/, '/');
const ICONS = {
  arrowL: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12H4m6-6-6 6 6 6"/></svg>',
  arrowR: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>',
  sun: '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  print: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/></svg>',
  reset: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/></svg>',
  list: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
};

function page({ title, description, prefix, body, bodyClass = '', ogImage }) {
  const fullTitle = title ? `${title} — ${SITE}` : `${SITE} · Christmas 2026`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#e3ead6">
<meta name="color-scheme" content="light">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="${prefix}${ogImage || 'img/og-cover.jpg'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${prefix}img/icon-192.png" type="image/png">
<link rel="apple-touch-icon" href="${prefix}img/icon-180.png">
<link rel="manifest" href="${prefix}manifest.webmanifest">
<link rel="preload" href="${prefix}fonts/crimson-pro.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${prefix}fonts/bodoni-moda.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${prefix}${cssName}">
<script>document.documentElement.classList.add('js')</script>
<script src="${prefix}${jsName}" defer></script>
</head>
<body class="${bodyClass}" data-root="${prefix}">
<a class="skip" href="#main">Skip to content</a>
${body}
<div class="timers" aria-live="polite" aria-label="Kitchen timers"></div>
</body>
</html>
`;
}

function runningHead({ prefix, current }) {
  return `<header class="running-head">
  <a class="rh-home" href="${prefix}index.html">${esc(SITE)}</a>
  ${current ? `<span class="rh-folio" aria-hidden="true">No. ${current.no} <span class="rh-of">/ ${pad(recipes.length)}</span></span>` : '<span class="rh-folio" aria-hidden="true">Christmas 2026</span>'}
  <a class="rh-contents" href="${prefix}index.html#contents">${ICONS.list}<span>Contents</span></a>
</header>`;
}

function backCover(prefix) {
  return `<footer class="back-cover" id="back-cover">
  <div class="bc-inner">
    <p class="bc-signoff">${plus(esc(zine.signoff).replace(/^Love,\s*/i, 'Love,<br>'))}</p>
    <div class="bc-colophon">
      <p class="label">${esc(SITE)}</p>
      <p class="label">${esc(zine.kicker)}</p>
      <p class="bc-small">Seventeen recipes, five frantic days, one magic holiday. Made for the family.</p>
      <p class="bc-small"><a href="${prefix}index.html#contents">Contents</a> · <a href="${prefix}index.html">Cover</a></p>
    </div>
  </div>
</footer>`;
}

// ---------------------------------------------------------------- home
function home() {
  const prefix = '';
  const rows = recipes.map((r) => {
    const facts = r.facts.filter((f) => f.k === 'Oven' || f.k === 'Makes').map((f) => esc(f.v)).join(' · ');
    return `<li class="toc-row">
      <a href="recipes/${r.slug}/" data-preview="${r.thumb ? esc(imgUrl(r.thumb, prefix, 1)) : ''}" data-preview-cap="${esc(r.photos?.[0] ? '' : (r.card ? 'The card' : r.album?.caption || ''))}">
        <span class="toc-no" style="view-transition-name:no-${r.no}">${r.no}</span>
        <span class="toc-main">
          <span class="toc-title" style="view-transition-name:title-${r.no}">${esc(r.title)}</span>
          <span class="toc-meta">${r.source ? `<span class="toc-source">${esc(r.source)}</span>` : ''}${facts ? `<span class="toc-facts">${facts}</span>` : ''}</span>
        </span>
        <span class="toc-arrow">${ICONS.arrowR}</span>
      </a>
    </li>`;
  }).join('\n');

  const album = recipes.flatMap((r) => [
    ...(r.album ? [{ ...r.album, r }] : []),
    ...(r.photos || []).filter((p) => p.caption).map((p) => ({ ...p, r })),
  ]);
  const albumHtml = album.map((a, i) => `<figure class="album-item album-${i % 6}">
      <a href="recipes/${a.r.slug}/">
        ${img(a.image, { alt: a.alt, sizes: '(min-width: 960px) 30vw, (min-width: 600px) 45vw, 80vw', prefix })}
      </a>
      <figcaption><span class="cap">${esc(a.caption)}</span> <span class="label">No. ${a.r.no}</span></figcaption>
    </figure>`).join('\n');

  const body = `${runningHead({ prefix })}
<main id="main">
  <section class="cover" aria-labelledby="cover-title">
    <div class="cover-type">
      <p class="label cover-kicker">${esc(zine.kicker)}</p>
      <h1 id="cover-title" class="cover-title"><span>Coleman</span> <span>Christmas</span> <span>Cookies</span></h1>
      <p class="cover-count"><span class="label">${recipes.length} recipes</span> <a class="cover-open" href="#contents">Open the zine ${ICONS.arrowR}</a></p>
    </div>
    <figure class="cover-art">
      ${img(zine.cover.image, { alt: zine.cover.alt, sizes: '(min-width: 960px) 52vw, 100vw', prefix, eager: true, cls: 'halftone-in' })}
    </figure>
  </section>

  <section class="contents" id="contents" aria-labelledby="contents-title">
    <div class="contents-head">
      <h2 id="contents-title" class="section-title">Contents</h2>
      <p class="label">No. 01 — ${pad(recipes.length)}</p>
    </div>
    <div class="contents-grid">
      <ol class="toc" role="list">
${rows}
      </ol>
      <figure class="toc-preview" aria-hidden="true">
        <img alt="" src="${imgUrl(recipes[0].thumb, prefix, 1)}" decoding="async">
        <figcaption class="label"><span class="toc-preview-no">No. 01</span><span class="toc-preview-cap"></span></figcaption>
      </figure>
    </div>
  </section>

  <section class="album" aria-labelledby="album-title">
    <div class="contents-head">
      <h2 id="album-title" class="section-title">From the album</h2>
      <p class="label">Between the recipes</p>
    </div>
    <div class="album-grid">
${albumHtml}
    </div>
  </section>
</main>
${backCover(prefix)}`;

  return page({
    title: '',
    description: `${recipes.length} family Christmas cookie recipes from the Coleman kitchen — Christmas 2026.`,
    prefix, body, bodyClass: 'home',
  });
}

// ---------------------------------------------------------------- recipe page
function recipePage(r, i) {
  const prefix = '../../';
  const prev = recipes[i - 1];
  const next = recipes[i + 1];
  const hero = r.photos?.[0];
  const extras = (r.photos || []).slice(1);

  const facts = r.facts.length
    ? `<dl class="facts">${r.facts.map((f) => `<div><dt class="label">${esc(f.k)}</dt><dd>${typeset(f.v)}</dd></div>`).join('')}</dl>`
    : '';

  let k = 0;
  const ingredients = r.sections.map((s) => `<div class="ing-group">
      ${r.sections.length === 1 && /^ingredients$/i.test(s.head) ? '' : `<h3 class="label ing-head">${esc(s.head)}</h3>`}
      <ul class="ing-list" role="list">
        ${s.items.map((it) => { const id = `i${k++}`; return `<li><input type="checkbox" id="${id}" data-check="${id}"><label for="${id}"><span class="box" aria-hidden="true"></span><span class="ing-text">${typeset(it)}</span></label></li>`; }).join('\n        ')}
      </ul>
    </div>`).join('\n');

  const steps = r.steps.map((s, j) => {
    const lead = s.lead.trim();
    const leadPlain = lead.replace(/:$/, '');
    const text = withTimers(typeset(s.text), leadPlain);
    return `<li class="step" data-step="s${j}">
        <button type="button" class="step-no" aria-pressed="false" aria-label="Step ${j + 1}: mark as done">${j + 1}</button>
        <p class="step-text"><strong class="lead">${esc(lead)}</strong> ${text}</p>
      </li>`;
  }).join('\n');

  const card = r.card ? `<figure class="card-photo">
      ${img(r.card.image, { alt: r.card.alt, sizes: '(min-width: 960px) 46vw, 100vw', prefix, eager: true })}
      <figcaption class="label">The card, as written</figcaption>
    </figure>` : '';

  const heroHtml = hero ? `<figure class="hero">
      ${img(hero.image, { alt: hero.alt, sizes: '(min-width: 960px) 40vw, 100vw', prefix, eager: true })}
    </figure>` : '';

  const extrasHtml = extras.length ? `<section class="extras" aria-label="More photos">
      ${extras.map((p) => `<figure>
        ${img(p.image, { alt: p.alt, sizes: '(min-width: 960px) 25vw, (min-width: 600px) 33vw, 50vw', prefix })}
        ${p.caption ? `<figcaption class="label">${esc(p.caption)}</figcaption>` : ''}
      </figure>`).join('\n')}
    </section>` : '';

  const albumHtml = r.album ? `<figure class="plate">
      <p class="label plate-label">From the album</p>
      ${img(r.album.image, { alt: r.album.alt, sizes: '(min-width: 960px) 40vw, 100vw', prefix })}
      <figcaption>${esc(r.album.caption)}</figcaption>
    </figure>` : '';

  const navLink = (target, dir) => {
    if (!target) {
      return `<a class="turn turn-${dir} turn-end" href="${prefix}index.html#${dir === 'prev' ? 'top' : 'back-cover'}" rel="${dir}">
        <span class="label">${dir === 'prev' ? ICONS.arrowL + ' Cover' : 'Back cover ' + ICONS.arrowR}</span>
        <span class="turn-title">${dir === 'prev' ? esc(SITE) : plus(esc(zine.signoff))}</span>
      </a>`;
    }
    return `<a class="turn turn-${dir}" href="${prefix}recipes/${target.slug}/" rel="${dir}" data-dir="${dir === 'prev' ? 'back' : 'forward'}">
      <span class="label">${dir === 'prev' ? ICONS.arrowL + ' Previous' : 'Next ' + ICONS.arrowR}</span>
      <span class="turn-no">No. ${target.no}</span>
      <span class="turn-title">${esc(target.title)}</span>
    </a>`;
  };

  const isCard = !!r.card;
  const body = `${runningHead({ prefix, current: r })}
<main id="main" class="recipe${hero ? ' has-hero' : ''}${isCard ? ' is-card' : ''}" data-recipe="${r.slug}">
  <header class="recipe-head">
    <div class="rh-number" aria-hidden="true">
      <span class="label">No.</span>
      <span class="big-no halftone-text" style="view-transition-name:no-${r.no}">${r.no}</span>
    </div>
    <div class="rh-title">
      <h1 class="recipe-title" style="view-transition-name:title-${r.no}"><span class="visually-hidden">No. ${r.no}: </span>${esc(r.title)}</h1>
      ${r.source ? `<p class="source">${esc(r.source)}</p>` : ''}
      ${facts}
      ${r.note ? `<p class="note">${typeset(r.note.replace(/^Note:\s*/i, ''))}</p>` : ''}
    </div>
    ${heroHtml}${card}
  </header>

  <div class="tools" role="toolbar" aria-label="Kitchen tools">
    <button type="button" class="tool tool-wake" aria-pressed="false" hidden>${ICONS.sun}<span>Keep screen on</span></button>
    <button type="button" class="tool tool-print">${ICONS.print}<span>Print</span></button>
    <button type="button" class="tool tool-reset" hidden>${ICONS.reset}<span>Clear checks</span></button>
    <span class="tool-progress label" aria-live="polite"></span>
  </div>

  <div class="cook">
    <section class="ingredients" id="ingredients" aria-labelledby="ing-title">
      <h2 id="ing-title" class="col-title">${isCard ? 'Ingredients <span class="col-sub">transcribed</span>' : 'Ingredients'}</h2>
      ${ingredients}
    </section>
    <section class="method" id="method" aria-labelledby="method-title">
      <h2 id="method-title" class="col-title">Method</h2>
      <ol class="steps" role="list">
${steps}
      </ol>
      ${isCard ? '<p class="note">Transcribed from the handwritten card above, as written.</p>' : ''}
    </section>
  </div>

  ${extrasHtml}
  ${albumHtml}

  <nav class="turns" aria-label="Recipes">
    ${navLink(prev, 'prev')}
    ${navLink(next, 'next')}
  </nav>
</main>
<nav class="cook-bar" aria-label="Jump to">
  <a href="#ingredients">Ingredients</a>
  <a href="#method">Method</a>
  <button type="button" class="tool-wake cook-bar-wake" aria-pressed="false" hidden>${ICONS.sun}<span class="visually-hidden">Keep screen on</span></button>
</nav>
${backCover(prefix)}`;

  const desc = `${r.title}${r.source ? ` (${r.source.replace(/^From\s+/i, 'from ')})` : ''} — recipe No. ${r.no} in ${SITE}, Christmas 2026.`;
  return page({
    title: r.title, description: desc, prefix, body, bodyClass: 'recipe-page',
    ogImage: r.thumb ? imgUrl(r.thumb, '', 2) : undefined,
  });
}

// ---------------------------------------------------------------- write
const pages = ['index.html'];
fs.writeFileSync(path.join(DIST, 'index.html'), home());
recipes.forEach((r, i) => {
  const dir = path.join(DIST, 'recipes', r.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), recipePage(r, i));
  pages.push(`recipes/${r.slug}/`);
});
// recipes/ itself → contents
fs.writeFileSync(path.join(DIST, 'recipes', 'index.html'),
  `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=../index.html#contents"><link rel="canonical" href="../index.html#contents"><title>Contents</title><a href="../index.html#contents">Contents</a>`);

fs.writeFileSync(path.join(DIST, '404.html'), page({
  title: 'Page not found', description: 'This page is not in the zine.', prefix: BASE,
  bodyClass: 'lost',
  body: `<main id="main" class="lost-main"><p class="label">Page not found</p><h1 class="section-title">This page fell behind the oven.</h1><p><a href="${BASE}">Back to the cover</a></p></main>`,
}));

fs.writeFileSync(path.join(DIST, 'manifest.webmanifest'), JSON.stringify({
  name: SITE, short_name: 'Coleman Cookies', start_url: './index.html', scope: './', display: 'standalone',
  background_color: '#e3ead6', theme_color: '#e3ead6',
  icons: [
    { src: 'img/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'img/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
}, null, 1));

// Service worker: precache pages, CSS/JS, fonts and one mid-size copy of each
// image so the zine works offline in the kitchen once it has been opened.
const precache = new Set([...pages, cssName, jsName, ...FONTS.map(([, f]) => `fonts/${f}`), 'manifest.webmanifest', 'img/icon-192.png']);
precache.add(imgUrl(zine.cover.image, '', 1));
for (const r of recipes) {
  for (const p of r.photos || []) precache.add(imgUrl(p.image, '', 1));
  if (r.album) precache.add(imgUrl(r.album.image, '', 1));
  if (r.card) precache.add(imgUrl(r.card.image, '', 1));
}
const version = hash(css + js + JSON.stringify([...precache]) + read('content/recipes.json') + read('content/zine.json') + read('scripts/build.mjs'));
fs.writeFileSync(path.join(DIST, 'sw.js'),
  read('src/sw.js').replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify([...precache])));

console.log(`Built ${pages.length} pages → dist/  (css ${cssName}, js ${jsName}, sw v${version})`);
