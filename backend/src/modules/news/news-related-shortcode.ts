/** Shortcode mid-article: [relacionadas count="3"] | [related count="3" tag="bts"] */

export type RelatedShortcodeItem = {
  href?: string;
  title?: string;
  coverUrl?: string | null;
  category?: string;
  publishedAt?: string | Date | null;
};

export type RelatedShortcodeOpts = {
  count: number;
  tag: string;
  category: string;
};

const SHORTCODE_RE = /\[(?:relacionadas|related|mm-related)([^\]]*)\]/gi;

const escapeHtml = (value: unknown) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parseAttrs = (raw: string): RelatedShortcodeOpts => {
  const attrs: Record<string, string> = {};
  const text = String(raw || '');
  const re =
    /([a-zA-Z_]+)\s*=\s*"([^"]*)"|([a-zA-Z_]+)\s*=\s*'([^']*)'|([a-zA-Z_]+)\s*=\s*([^\s\]]+)/g;
  for (const match of text.matchAll(re)) {
    const key = String(match[1] || match[3] || match[5] || '')
      .trim()
      .toLowerCase();
    const value = String(match[2] || match[4] || match[6] || '').trim();
    if (key) attrs[key] = value;
  }
  const countRaw = attrs.count || attrs.cantidad || attrs.n || '3';
  const count = Math.min(6, Math.max(1, Number.parseInt(countRaw, 10) || 3));
  return {
    count,
    tag: String(attrs.tag || attrs.etiqueta || attrs.etiquetas || '')
      .trim()
      .toLowerCase(),
    category: String(attrs.category || attrs.categoria || attrs.categoría || '')
      .trim()
      .toLowerCase(),
  };
};

export const hasRelatedShortcode = (html: string) =>
  /\[(?:relacionadas|related|mm-related)\b/i.test(String(html || ''));

export const listRelatedShortcodes = (html: string) => {
  const found: RelatedShortcodeOpts[] = [];
  for (const match of String(html || '').matchAll(SHORTCODE_RE)) {
    found.push(parseAttrs(match[1] || ''));
  }
  return found;
};

const formatDate = (value: string | Date | null | undefined, locale: 'es' | 'en') => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

export const renderRelatedListHtml = (
  items: RelatedShortcodeItem[],
  locale: 'es' | 'en' = 'es',
) => {
  if (!items.length) return '';
  const rows = items
    .map((item) => {
      const href = escapeHtml(item.href || '#');
      const title = escapeHtml(item.title || '');
      const cover = escapeHtml(item.coverUrl || '/images/jungkook-hero.jpg');
      const category = escapeHtml(String(item.category || '').trim());
      const date = escapeHtml(formatDate(item.publishedAt, locale));
      return `<a class="mm-related-item" href="${href}">
  <span class="mm-related-photo"><img src="${cover}" alt="" loading="lazy" decoding="async" /></span>
  <span class="mm-related-copy">
    ${category ? `<span class="mm-related-chip">${category}</span>` : ''}
    <strong>${title}</strong>
    ${date ? `<time>${date}</time>` : ''}
  </span>
</a>`;
    })
    .join('\n');
  const label = locale === 'en' ? 'Related' : 'Relacionadas';
  return `<aside class="mm-related-list" data-mm-related="1"><p class="mm-related-kicker">${label}</p><div class="mm-related-stack">${rows}</div></aside>`;
};

export const replaceRelatedShortcodes = (
  html: string,
  resolve: (opts: RelatedShortcodeOpts) => RelatedShortcodeItem[],
  locale: 'es' | 'en' = 'es',
) =>
  String(html || '').replace(SHORTCODE_RE, (_full, attrsRaw = '') => {
    const opts = parseAttrs(attrsRaw);
    const items = resolve(opts).slice(0, opts.count);
    return renderRelatedListHtml(items, locale);
  });
