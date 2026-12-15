import { injectNewsSsr, sizedCover } from './news-article-html';

export type ListingCard = {
  href: string;
  title: string;
  image?: string;
  category?: string;
  meta?: string;
  excerpt?: string;
  date?: string;
};

export type ListingSection = {
  title: string;
  href?: string;
  cards: ListingCard[];
};

const esc = (value: unknown) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const header = (homeHref: string) => `<header class="site-header news-ssr-header">
    <div class="container head-inner">
      <a href="${esc(homeHref)}" class="brand">
        <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async">
        <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async">
      </a>
    </div>
  </header>`;

const displayImage = (url: string, width: number) => sizedCover(url, width)

const cardHtml = (item: ListingCard, eager = false) => `<a class="pop-card" href="${esc(item.href)}">
          <div class="photo">${
            item.image
              ? `<img src="${esc(displayImage(item.image, eager ? 800 : 480))}" alt="${esc(item.title)}" ${
                  eager ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"'
                }>`
              : ''
          }${item.category ? `<div class="tag-row"><span class="category">${esc(item.category)}</span></div>` : ''}</div>
          <h3>${esc(item.title)}</h3>
          ${item.excerpt ? `<p>${esc(item.excerpt)}</p>` : ''}
          ${item.meta ? `<time>${esc(item.meta)}</time>` : ''}
        </a>`;

export const renderListingBody = (input: {
  locale: 'es' | 'en';
  eyebrow: string;
  title: string;
  intro?: string;
  homeHref: string;
  cards: ListingCard[];
}) => {
  const cards = (input.cards || []).map((item, index) => cardHtml(item, index === 0)).join('\n        ');
  return `<div id="news-ssr">
  ${header(input.homeHref)}
  <main class="category-page">
    <section class="category-hero category-hero-light">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a href="${esc(input.homeHref)}">Music Mundial</a>
          <span class="crumbs-sep" aria-hidden="true">›</span>
          <span class="crumbs-now">${esc(input.title)}</span>
        </nav>
        <div class="cats-eyebrow">${esc(input.eyebrow)}</div>
        <h1>${esc(input.title)}</h1>
        ${input.intro ? `<p>${esc(input.intro)}</p>` : ''}
      </div>
    </section>
    <div class="container article-layout category-body">
      <div class="pop-mag category-grid">
        ${cards}
      </div>
    </div>
  </main>
  </div>`;
};

const srcSet = (url: string) => {
  const full = String(url || '').split('?')[0]
  if (!/\/uploads\//i.test(full)) return ''
  const widths = /wp-content\/uploads\//i.test(full) ? [300, 768, 1024] : [480, 800, 1200]
  return widths.map((width) => `${esc(sizedCover(full, width))} ${width}w`).join(', ')
}

/** Same markup and classes as the SPA home top, so it paints before Vue mounts. */
const homeTop = (locale: 'es' | 'en', lead: ListingCard, latest: ListingCard[]) => {
  const set = lead.image ? srcSet(lead.image) : ''
  const img = lead.image
    ? `<img src="${esc(sizedCover(lead.image, 800))}"${set ? ` srcset="${set}" sizes="(max-width: 900px) 100vw, 720px"` : ''} alt="${esc(lead.title)}" decoding="async" fetchpriority="high">`
    : ''
  const cards = latest
    .map(
      (item, index) => `<a class="mini-card" href="${esc(item.href)}">
            <div class="mini-card-photo">${
              item.image
                ? `<img src="${esc(sizedCover(item.image, 480))}" alt="${esc(item.title)}"${index < 2 ? '' : ' loading="lazy"'} decoding="async">`
                : ''
            }${item.category ? `<span class="tag-row"><span class="pill">${esc(item.category)}</span></span>` : ''}</div>
            <h2>${esc(item.title)}</h2>
            ${item.date ? `<time>${esc(item.date)}</time>` : ''}
          </a>`,
    )
    .join('\n          ')
  return `<div class="container home-grid">
      <article class="spotlight">
        ${img}
        <div class="spotlight-copy">
          ${lead.category ? `<span class="chip">${esc(lead.category)}</span>` : ''}
          <h1>${esc(lead.title)}</h1>
          ${lead.excerpt ? `<p>${esc(lead.excerpt)}</p>` : ''}
          ${lead.date ? `<time>${esc(lead.date)}</time>` : ''}
          <a class="read-btn" href="${esc(lead.href)}">${locale === 'es' ? 'Leer más →' : 'Read more →'}</a>
        </div>
      </article>
      <section class="home-latest">
        <div class="home-latest-head">
          <h2>${locale === 'es' ? 'Últimas noticias' : 'Latest news'}</h2>
        </div>
        <div class="home-cards">
          ${cards}
        </div>
      </section>
    </div>`
}

export const renderHomeBody = (input: {
  locale: 'es' | 'en';
  title: string;
  intro: string;
  homeHref: string;
  categories: Array<{ href: string; name: string }>;
  sections: ListingSection[];
  lead?: ListingCard;
  latest?: ListingCard[];
}) => {
  const cats = (input.categories || [])
    .map((item) => `<a href="${esc(item.href)}">${esc(item.name)}</a>`)
    .join('\n          ');
  const top = input.lead ? homeTop(input.locale, input.lead, input.latest || []) : ''
  let firstImage = !top
  const sections = (input.sections || [])
    .filter((section) => section.cards?.length)
    .map((section) => {
      const cards = section.cards
        .map((item) => {
          const eager = firstImage && Boolean(item.image)
          if (eager) firstImage = false
          return cardHtml(item, eager)
        })
        .join('\n        ')
      return `<section>
        <h2>${section.href ? `<a href="${esc(section.href)}">${esc(section.title)}</a>` : esc(section.title)}</h2>
        <div class="pop-mag category-grid">
        ${cards}
        </div>
      </section>`
    })
    .join('\n      ');
  return `<div id="news-ssr">
  ${header(input.homeHref)}
  ${top ? `<main class="home">\n    ${top}\n  </main>` : ''}
  <main class="category-page">
    <section class="category-hero category-hero-light">
      <div class="container">
        ${top ? `<h2>${esc(input.title)}</h2>` : `<h1>${esc(input.title)}</h1>`}
        <p>${esc(input.intro)}</p>
        <nav class="ssr-cats" aria-label="${input.locale === 'es' ? 'Categorías' : 'Categories'}">
          ${cats}
        </nav>
      </div>
    </section>
    <div class="container category-body">
      ${sections}
    </div>
  </main>
  </div>`;
};

export const renderChartBody = (input: {
  locale: 'es' | 'en';
  title: string;
  intro: string;
  homeHref: string;
  rows: Array<{ position: number; label: string; href?: string }>;
}) => {
  const rows = (input.rows || [])
    .map((row) => {
      const text = `${row.position}. ${row.label}`;
      const inner = row.href ? `<a href="${esc(row.href)}">${esc(text)}</a>` : esc(text);
      return `<li>${inner}</li>`;
    })
    .join('\n          ');
  return `<div id="news-ssr">
  ${header(input.homeHref)}
  <main class="category-page">
    <section class="category-hero category-hero-light">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a href="${esc(input.homeHref)}">Music Mundial</a>
          <span class="crumbs-sep" aria-hidden="true">›</span>
          <span class="crumbs-now">${esc(input.title)}</span>
        </nav>
        <h1>${esc(input.title)}</h1>
        <p>${esc(input.intro)}</p>
      </div>
    </section>
    <div class="container category-body">
      <ol class="ssr-chart" style="list-style:none;padding:0;margin:0">
          ${rows}
      </ol>
    </div>
  </main>
  </div>`;
};

export type ListingHead = {
  locale: 'es' | 'en';
  title: string;
  description: string;
  canonical: string;
  hreflangEn: string;
  hreflangEs: string;
  jsonLd?: string;
};

const swap = (html: string, pattern: RegExp, value: string) =>
  pattern.test(html) ? html.replace(pattern, value) : html;

/** Updates the public shell and keeps the site schema already in index.html. */
export const paintListingIndex = (html: string, head: ListingHead, shell: string, visible = false) => {
  const lang = head.locale === 'es' ? 'es' : 'en';
  const locale = head.locale === 'es' ? 'es_ES' : 'en_US';
  const localeAlt = head.locale === 'es' ? 'en_US' : 'es_ES';
  let out = html.replace(/<html\b[^>]*>/i, `<html lang="${lang}">`);
  out = swap(out, /<title>[^<]*<\/title>/i, `<title>${head.title}</title>`);
  out = swap(
    out,
    /<meta\s+name="description"\s+content="[^"]*">/i,
    `<meta name="description" content="${head.description}">`,
  );
  out = swap(
    out,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${head.canonical}">`,
  );
  out = swap(out, /<meta\s+property="og:locale"\s+content="[^"]*">/i, `<meta property="og:locale" content="${locale}">`);
  out = swap(
    out,
    /<meta\s+property="og:locale:alternate"\s+content="[^"]*">/i,
    `<meta property="og:locale:alternate" content="${localeAlt}">`,
  );
  out = swap(out, /<meta\s+property="og:type"\s+content="[^"]*">/i, `<meta property="og:type" content="website">`);
  out = swap(out, /<meta\s+property="og:title"\s+content="[^"]*">/i, `<meta property="og:title" content="${head.title}">`);
  out = swap(
    out,
    /<meta\s+property="og:description"\s+content="[^"]*">/i,
    `<meta property="og:description" content="${head.description}">`,
  );
  out = swap(out, /<meta\s+property="og:url"\s+content="[^"]*">/i, `<meta property="og:url" content="${head.canonical}">`);
  out = swap(
    out,
    /<meta\s+name="twitter:title"\s+content="[^"]*">/i,
    `<meta name="twitter:title" content="${head.title}">`,
  );
  out = swap(
    out,
    /<meta\s+name="twitter:description"\s+content="[^"]*">/i,
    `<meta name="twitter:description" content="${head.description}">`,
  );
  out = swap(out, /<link\s+rel="alternate"\s+hreflang="es"\s+href="[^"]*"\s*\/?>/i, `<link rel="alternate" hreflang="es" href="${head.hreflangEs}">`);
  out = swap(
    out,
    /<link\s+rel="alternate"\s+hreflang="es-ES"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="es-ES" href="${head.hreflangEs}">`,
  );
  out = swap(out, /<link\s+rel="alternate"\s+hreflang="en"\s+href="[^"]*"\s*\/?>/i, `<link rel="alternate" hreflang="en" href="${head.hreflangEn}">`);
  out = swap(
    out,
    /<link\s+rel="alternate"\s+hreflang="en-US"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="en-US" href="${head.hreflangEn}">`,
  );
  out = swap(
    out,
    /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="alternate" hreflang="x-default" href="${head.hreflangEn}">`,
  );
  if (head.jsonLd && !out.includes('id="news-ssr-list"')) {
    out = out.replace(
      '</head>',
      `    <script id="news-ssr-list" type="application/ld+json">${head.jsonLd}</script>\n  </head>`,
    );
  }
  return injectNewsSsr(out, shell, visible);
};
