import { existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/** WordPress intermediate sizes by width; the API resizer does not serve wp-content. */
const WP_WIDTHS: Array<[number, string]> = [
  [300, '-300x169'],
  [768, '-768x432'],
  [1024, '-1024x576'],
];

export const sizedCover = (url: string, width: number) => {
  const full = String(url || '').split('?')[0];
  if (!/\/uploads\//i.test(full) || !/\.(?:jpe?g|png|webp|gif)$/i.test(full)) return full;
  if (/wp-content\/uploads\//i.test(full)) {
    const pick = WP_WIDTHS.find(([max]) => width <= max) || WP_WIDTHS[WP_WIDTHS.length - 1];
    return full
      .replace(/-(?:scaled|[0-9]+x[0-9]+)(?=\.(?:jpe?g|png|webp|gif)$)/i, '')
      .replace(/(\.(?:jpe?g|png|webp|gif))$/i, `${pick[1]}$1`);
  }
  return `${full}?w=${width}`;
};

const coverSrcSet = (url: string) => {
  if (!/\/uploads\//i.test(url)) return '';
  if (/wp-content\/uploads\//i.test(url)) {
    return WP_WIDTHS.map(([width]) => `${sizedCover(url, width)} ${width}w`).join(', ');
  }
  return [480, 800, 1200].map((width) => `${sizedCover(url, width)} ${width}w`).join(', ');
};

export type ArticleHead = {
  locale: 'es' | 'en';
  ogType?: 'article' | 'profile' | 'website';
  title: string;
  description: string;
  canonical: string;
  image: string;
  imageAlt?: string;
  imageType?: string;
  published?: string;
  modified?: string;
  author?: string;
  section?: string;
  tags?: string[];
  jsonLd: string;
  hreflangEn?: string;
  hreflangEs?: string;
};

export type ArticleSourceLink = {
  label: string;
  url: string;
};

export type ArticleBody = {
  locale: 'es' | 'en';
  title: string;
  /** Subtítulo manual (h2). Solo si el editor lo escribió. */
  dek?: string;
  excerpt?: string;
  author?: string;
  authorHref?: string;
  authorImage?: string;
  byLabel?: string;
  publishedLabel?: string;
  publishedIso?: string;
  image?: string;
  imageAlt?: string;
  imageCaption?: string;
  categoryName?: string;
  categoryHref?: string;
  homeHref?: string;
  bodyHtml: string;
  videos?: string[];
  sources?: ArticleSourceLink[];
  editId?: string;
};

let cache = { path: '', mtime: 0, html: '' };

const indexCandidates = () =>
  [
    process.env.NEWS_INDEX_PATH,
    '/app/news-html/index.html',
    join(process.cwd(), 'news-html/index.html'),
    join(process.cwd(), '../dist-news/index.html'),
    join(process.cwd(), '../news/index.html'),
  ].filter(Boolean) as string[];

export const loadNewsIndexHtml = () => {
  const path = indexCandidates().find((item) => existsSync(item));
  if (!path) return '';
  const mtime = statSync(path).mtimeMs;
  if (cache.path === path && cache.mtime === mtime && cache.html) return cache.html;
  cache = { path, mtime, html: readFileSync(path, 'utf8') };
  return cache.html;
};

const stripHomeSeo = (html: string) =>
  html
    .replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="robots"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="googlebot(?:-news)?"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>\s*/gi, '')
    .replace(/<meta\s+(?:property|name)="(?:og:[^"]*|article:[^"]*|twitter:[^"]*)"[^>]*>\s*/gi, '')
    .replace(/<!--\s*===== SCHEMA\.ORG =====\s*-->\s*/i, '')
    .replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>\s*/i, '');

const rankMathBlock = (head: ArticleHead) => {
  const locale = head.locale === 'es' ? 'es_ES' : 'en_US';
  const localeAlt = head.locale === 'es' ? 'en_US' : 'es_ES';
  const imageAlt = head.imageAlt || head.title;
  const imageType = head.imageType || 'image/jpeg';
  const hreflang = [
    head.hreflangEs ? `    <link rel="alternate" hreflang="es" href="${head.hreflangEs}">` : '',
    head.hreflangEs ? `    <link rel="alternate" hreflang="es-ES" href="${head.hreflangEs}">` : '',
    head.hreflangEn ? `    <link rel="alternate" hreflang="en" href="${head.hreflangEn}">` : '',
    head.hreflangEn ? `    <link rel="alternate" hreflang="en-US" href="${head.hreflangEn}">` : '',
    `    <link rel="alternate" hreflang="x-default" href="${head.hreflangEn || head.canonical}">`,
  ]
    .filter(Boolean)
    .join('\n');
  const tags = (head.tags || [])
    .map((tag) => String(tag || '').trim())
    .filter(Boolean)
    .map((tag) => `    <meta property="article:tag" content="${tag}">`)
    .join('\n');

  const lines = [
    `    <meta name="description" content="${head.description}">`,
    `    <meta name="robots" content="follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large">`,
    `    <meta name="googlebot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`,
    `    <meta name="googlebot-news" content="index, follow">`,
    `    <link rel="canonical" href="${head.canonical}">`,
    hreflang,
    `    <meta property="og:locale" content="${locale}">`,
    `    <meta property="og:locale:alternate" content="${localeAlt}">`,
    `    <meta property="og:type" content="${head.ogType || 'article'}">`,
    `    <meta property="og:title" content="${head.title}">`,
    `    <meta property="og:description" content="${head.description}">`,
    `    <meta property="og:url" content="${head.canonical}">`,
    `    <meta property="og:site_name" content="Music Mundial">`,
    `    <meta property="article:publisher" content="https://www.facebook.com/MusicMundialEn/">`,
    tags,
    head.section ? `    <meta property="article:section" content="${head.section}">` : '',
    head.image
      ? `    <link rel="preload" as="image" href="${sizedCover(head.image, 800)}"${coverSrcSet(head.image) ? ` imagesrcset="${coverSrcSet(head.image)}" imagesizes="(max-width: 900px) 100vw, 820px"` : ''} fetchpriority="high">`
      : '',
    `    <meta property="og:image" content="${head.image}">`,
    `    <meta property="og:image:secure_url" content="${head.image}">`,
    `    <meta property="og:image:width" content="1600">`,
    `    <meta property="og:image:height" content="900">`,
    `    <meta property="og:image:alt" content="${imageAlt}">`,
    `    <meta property="og:image:type" content="${imageType}">`,
    head.published ? `    <meta property="article:published_time" content="${head.published}">` : '',
    head.modified ? `    <meta property="article:modified_time" content="${head.modified}">` : '',
    head.author ? `    <meta property="article:author" content="${head.author}">` : '',
    `    <meta name="twitter:card" content="summary_large_image">`,
    `    <meta name="twitter:title" content="${head.title}">`,
    `    <meta name="twitter:description" content="${head.description}">`,
    `    <meta name="twitter:site" content="@MusicMundial">`,
    `    <meta name="twitter:image" content="${head.image}">`,
    `    <script type="application/ld+json" id="news-article-schema">${head.jsonLd}</script>`,
  ].filter(Boolean);

  return `${lines.join('\n')}\n`;
};

const youtubeEmbed = (id: string, title: string) =>
  `<div class="yt-embed"><iframe src="https://www.youtube.com/embed/${id}" title="${title}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>`;

const withYoutubeEmbeds = (body: ArticleBody) => {
  let html = String(body.bodyHtml || '').trim();
  for (const id of body.videos || []) {
    const key = String(id || '').trim();
    if (!key) continue;
    // Already present as iframe, facade, shortcode, or watch URL — never append a second copy.
    if (
      html.includes(`/embed/${key}`) ||
      html.includes(`watch?v=${key}`) ||
      html.includes(`data-youtube-id="${key}"`) ||
      html.includes(`youtu.be/${key}`)
    ) {
      continue;
    }
    html += `\n${youtubeEmbed(key, body.title)}`;
  }
  return html;
};

export const renderArticleBody = (body: ArticleBody) => {
  const homeHref = body.homeHref || (body.locale === 'es' ? '/es' : '/');
  const byLabel = body.byLabel || (body.locale === 'es' ? 'Por' : 'By');
  const author = body.authorHref
    ? `<a href="${body.authorHref}">${body.author}</a>`
    : body.author || '';
  const avatar = body.authorImage
    ? `<span class="article-author-avatar" aria-hidden="true"><img src="${sizedCover(body.authorImage, 96)}" alt="" width="28" height="28" decoding="async" fetchpriority="low"></span>`
    : '';
  const crumbs = [
    `<a href="${homeHref}">Music Mundial</a>`,
    body.categoryName
      ? `<span class="crumbs-sep" aria-hidden="true">›</span>${
          body.categoryHref ? `<a href="${body.categoryHref}">${body.categoryName}</a>` : `<span>${body.categoryName}</span>`
        }`
      : '',
    `<span class="crumbs-sep" aria-hidden="true">›</span><span class="crumbs-now">${body.title}</span>`,
  ]
    .filter(Boolean)
    .join('\n          ');
  const content = withYoutubeEmbeds(body);
  const sources = Array.isArray(body.sources) ? body.sources.filter((item) => item?.url) : [];
  const sourcesHeading = body.locale === 'es' ? 'Fuentes' : 'Sources';
  const sourcesHtml = sources.length
    ? `<section class="mm-sources"><h2>${sourcesHeading}</h2><ul>${sources
        .map((item) => `<li><a href="${item.url}">${item.label || item.url}</a></li>`)
        .join('')}</ul></section>`
    : '';
  const editId = String(body.editId || '').replace(/\D/g, '');
  const editHref = `/es/admin/noticias/${body.locale === 'en' ? 'en/' : ''}${editId}`;
  const editLabel = body.locale === 'es' ? 'Editar en el admin' : 'Edit in admin';
  const editScript = editId
    ? `<script>
      (function () {
        var href = ${JSON.stringify(editHref)};
        var label = ${JSON.stringify(editLabel)};
        function isAdmin() {
          try {
            var auth = JSON.parse(localStorage.getItem('vmm_api_auth') || 'null');
            var role = String((auth && auth.user && auth.user.role) || '').trim().toLowerCase();
            return role === 'admin' || role === 'superadmin' || role === 'owner';
          } catch (e) {
            return false;
          }
        }
        function paint() {
          var article = document.querySelector('#news-ssr article.article');
          if (!article) return;
          var existing = article.querySelector('.article-admin-edit');
          if (!isAdmin()) {
            if (existing) existing.remove();
            return;
          }
          if (existing) return;
          var link = document.createElement('a');
          link.className = 'article-admin-edit';
          link.href = href;
          link.textContent = label;
          link.style.cssText = 'display:inline-flex;align-items:center;min-height:36px;margin:0 0 14px;padding:0 14px;border-radius:999px;background:#2f6bff;color:#fff;font:800 13px/1 Manrope,sans-serif;text-decoration:none';
          article.insertBefore(link, article.firstChild);
        }
        paint();
        window.addEventListener('vmm-api-auth-change', paint);
      })();
    </script>`
    : '';

  // Keep a real header in SSR so the SPA swap does not shove the article down (CLS).
  const home = body.homeHref || (body.locale === 'es' ? '/es' : '/');
  return `<div id="news-ssr">
  <header class="site-header news-ssr-header">
    <div class="container head-inner">
      <a href="${home}" class="brand">
        <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async">
        <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async">
      </a>
    </div>
  </header>
  <main class="article-page">
    <div class="container article-layout">
      <div class="article-wrap">
        <article class="article">
          <nav class="crumbs" aria-label="breadcrumb">
          ${crumbs}
          </nav>
          <h1>${body.title}</h1>
          ${body.dek ? `<h2 class="article-dek">${body.dek}</h2>` : ''}
          <p class="article-meta">
            ${author ? `<span class="article-by">${avatar}${byLabel} ${author}</span>` : ''}
            ${
              body.publishedLabel
                ? `<span> · <time datetime="${body.publishedIso || ''}">${body.publishedLabel}</time></span>`
                : ''
            }
          </p>
          ${
            body.image
              ? `<figure class="article-cover"><img src="${sizedCover(body.image, 800)}"${coverSrcSet(body.image) ? ` srcset="${coverSrcSet(body.image)}" sizes="(max-width: 900px) 100vw, 820px"` : ''} alt="${body.imageAlt || body.title}" width="1600" height="900" fetchpriority="high" decoding="async">${
                  body.imageCaption
                    ? `<figcaption>${body.imageCaption}</figcaption>`
                    : ''
                }</figure>`
              : ''
          }
          <div class="article-body">
            ${content}
            ${sourcesHtml}
          </div>
        </article>
      </div>
    </div>
    ${editScript}
  </main>
  </div>`;
};

export type AuthorBody = {
  locale: 'es' | 'en';
  name: string;
  bio?: string;
  photo?: string;
  countLabel?: string;
  homeHref?: string;
  items: Array<{ href: string; title: string; image?: string; category?: string; meta?: string }>;
};

export const renderAuthorBody = (body: AuthorBody) => {
  const homeHref = body.homeHref || (body.locale === 'es' ? '/es' : '/');
  const cards = (body.items || [])
    .map(
      (item) => `<a class="pop-card" href="${item.href}">
          <div class="photo">${item.image ? `<img src="${item.image}" alt="${item.title}">` : ''}${
            item.category ? `<div class="tag-row"><span class="category">${item.category}</span></div>` : ''
          }</div>
          <h3>${item.title}</h3>
          ${item.meta ? `<time>${item.meta}</time>` : ''}
        </a>`,
    )
    .join('\n        ');
  return `<div id="news-ssr">
  <header class="site-header news-ssr-header">
    <div class="container head-inner">
      <a href="${homeHref}" class="brand">
        <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async">
        <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async">
      </a>
    </div>
  </header>
  <main class="category-page author-page">
    <section class="category-hero category-hero-light">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a href="${homeHref}">Music Mundial</a>
          <span class="crumbs-sep" aria-hidden="true">›</span>
          <span class="crumbs-now">${body.name}</span>
        </nav>
        <div class="author-hero">
          ${
            body.photo
              ? `<img class="author-hero-photo" src="${body.photo}" alt="${body.name}" width="160" height="160">`
              : `<span class="author-hero-photo ph">${body.name.slice(0, 1)}</span>`
          }
          <div>
            <div class="cats-eyebrow">${body.locale === 'es' ? 'Autor' : 'Author'}</div>
            <h1>${body.name}</h1>
            ${body.bio ? `<p class="author-hero-bio">${body.bio}</p>` : ''}
            ${body.countLabel ? `<p class="author-hero-count">${body.countLabel}</p>` : ''}
          </div>
        </div>
      </div>
    </section>
    <div class="container article-layout category-body">
      <div class="article-wrap">
        <div class="pop-mag category-grid">
        ${cards}
        </div>
      </div>
    </div>
  </main>
  </div>`;
};

/**
 * visible: the note is on screen until Vue is ready (no "Cargando noticia").
 * Otherwise the text stays in the HTML for Google and the designed page shows at once.
 */
export const injectNewsSsr = (html: string, shell: string, visible = false) => {
  let out = html;
  if (!out.includes('news-ssr-hide')) {
    const css = visible
      ? 'html:not(.news-spa-ready) #app{display:none}html.news-spa-ready #news-ssr{display:none}'
      : '#news-ssr{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;clip-path:inset(50%)!important;white-space:nowrap!important;border:0!important}#news-ssr img[loading=lazy]{display:none!important}';
    out = out.replace(
      '</head>',
      `    <style id="news-ssr-hide">${css}</style>\n  </head>`,
    );
  }
  // Vote missions: report ?vmm= visits even before the SPA boots on SSR HTML.
  if (!out.includes('mission-visit.js')) {
    out = out.replace(
      '</head>',
      '    <script src="/mission-visit.js" async></script>\n  </head>',
    );
  }
  return out.replace(/<div id="app"><\/div>/i, `<div id="app"></div>\n    ${shell}`);
};

export const paintArticleIndex = (html: string, head: ArticleHead, body?: ArticleBody, author?: AuthorBody) => {
  const lang = head.locale === 'es' ? 'es' : 'en';
  let out = html.replace(
    /<html\b[^>]*>/i,
    `<html lang="${lang}" prefix="og: https://ogp.me/ns# article: https://ogp.me/ns/article#">`,
  );
  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${head.title}</title>`);
  out = stripHomeSeo(out);
  out = out.replace(/<title>[^<]*<\/title>/i, (match) => `${match}\n${rankMathBlock(head)}`);
  if (body || author) {
    const shell = author ? renderAuthorBody(author) : renderArticleBody(body as ArticleBody);
    out = injectNewsSsr(out, shell, true);
  }
  return out;
};
