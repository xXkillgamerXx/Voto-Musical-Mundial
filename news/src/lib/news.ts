import { t, type CopyKey } from './copy'

export type NewsCard = {
  id: string
  slug: string
  title: string
  excerpt: string
  /** Subtítulo manual (h2). Vacío si el editor no lo escribió. */
  dek?: string
  coverUrl?: string | null
  category: string
  categorySlug: string
  authorName?: string
  authorUsername?: string
  authorSlug?: string
  authorHref?: string
  authorPhotoUrl?: string
  authorBio?: string
  authorPostCount?: number
  coverCaption?: string
  coverAlt?: string
  publishedAt?: string
  modifiedAt?: string
  href: string
  categories?: Array<{ slug: string; name: string }>
  tags?: Array<{ slug: string; name: string }>
  attachments?: Array<{ url: string; type?: string; name?: string }>
  commentCount?: number
  alternate?: { locale?: string; slug?: string; href?: string; id?: string } | null
}

export const CATEGORY_PATHS: Record<string, string> = {
  kpop: 'kpop',
  'k-pop': 'kpop',
  noticias: 'noticias',
  news: 'noticias',
  viral: 'viral',
  entertainment: 'viral',
  pop: 'pop',
  series: 'series',
  celebridades: 'celebridades',
  celebrities: 'celebridades',
  entretenimiento: 'viral',
  peliculas: 'peliculas',
  movies: 'peliculas',
  'k-drama': 'k-drama',
  'redes-sociales': 'redes-sociales',
  'social-network': 'redes-sociales',
}

/** WP category slugs differ by locale; ES key is canonical for UI/hero. */
export const CATEGORY_LOCALE_SLUG: Record<string, { es: string; en: string }> = {
  celebridades: { es: 'celebridades', en: 'celebrities' },
  celebrities: { es: 'celebridades', en: 'celebrities' },
  peliculas: { es: 'peliculas', en: 'movies' },
  movies: { es: 'peliculas', en: 'movies' },
  noticias: { es: 'noticias', en: 'news' },
  news: { es: 'noticias', en: 'news' },
  viral: { es: 'viral', en: 'entertainment' },
  entertainment: { es: 'viral', en: 'entertainment' },
  entretenimiento: { es: 'viral', en: 'entertainment' },
  'redes-sociales': { es: 'redes-sociales', en: 'social-network' },
  'social-network': { es: 'redes-sociales', en: 'social-network' },
  realeza: { es: 'realeza', en: 'royal-family' },
  'royal-family': { es: 'realeza', en: 'royal-family' },
  mundo: { es: 'mundo', en: 'world' },
  world: { es: 'mundo', en: 'world' },
}

export const canonicalCategorySlug = (slug: string) =>
  CATEGORY_PATHS[slug] || CATEGORY_LOCALE_SLUG[slug]?.es || slug

export const categorySlugForLocale = (slug: string, locale: 'es' | 'en') => {
  const mapped = CATEGORY_LOCALE_SLUG[slug]
  if (mapped) return mapped[locale]
  const canonical = CATEGORY_PATHS[slug]
  if (canonical && CATEGORY_LOCALE_SLUG[canonical]) return CATEGORY_LOCALE_SLUG[canonical][locale]
  return slug
}

export const CATEGORY_TITLES: Record<string, { es: string; en: string }> = {
  kpop: { es: 'KPOP', en: 'KPOP' },
  viral: { es: 'Viral', en: 'Viral' },
  celebridades: { es: 'Popular', en: 'Popular' },
  series: { es: 'Series', en: 'Series' },
  pop: { es: 'Pop y cultura', en: 'Pop & culture' },
  peliculas: { es: 'Películas y series', en: 'Movies & series' },
  noticias: { es: 'Noticias', en: 'News' },
  entrevista: { es: 'Entrevistas', en: 'Interviews' },
  'redes-sociales': { es: 'Redes sociales', en: 'Social' },
  'k-drama': { es: 'K-Drama', en: 'K-Drama' },
}

const CATEGORY_HERO_DARK: Record<string, 'kpop' | 'screen' | false> = {
  kpop: 'kpop',
  viral: false,
  celebridades: false,
  series: 'screen',
  peliculas: 'screen',
  pop: false,
}

const CATEGORY_HERO_COPY: Record<string, { lead: CopyKey; accent: CopyKey; blurb: CopyKey }> = {
  kpop: { lead: 'kpopLead', accent: 'kpopAccent', blurb: 'kpopBlurb' },
  viral: { lead: 'viralLead', accent: 'viralAccent', blurb: 'viralBlurb' },
  celebridades: { lead: 'popularLead', accent: 'popularAccent', blurb: 'popularBlurb' },
  series: { lead: 'screenLead', accent: 'screenAccent', blurb: 'screenBlurb' },
  peliculas: { lead: 'screenLead', accent: 'screenAccent', blurb: 'screenBlurb' },
  pop: { lead: 'popLead', accent: 'popAccent', blurb: 'popBlurb' },
}

export const categoryHero = (slug: string, locale: 'es' | 'en' = 'es') => {
  const key = canonicalCategorySlug(slug)
  const keys = CATEGORY_HERO_COPY[key]
  if (!keys) {
    return { lead: '', accent: categoryTitle(key, locale), blurb: '', dark: false as const }
  }
  return {
    lead: t(locale, keys.lead),
    accent: t(locale, keys.accent),
    blurb: t(locale, keys.blurb),
    dark: CATEGORY_HERO_DARK[key] || false,
  }
}

export const categoryTitle = (
  slug: string,
  locale: 'es' | 'en' = 'es',
  fallback?: string,
) => {
  const key = canonicalCategorySlug(slug)
  return CATEGORY_TITLES[key]?.[locale] || fallback || key.replace(/-/g, ' ')
}

export const formatNewsDate = (value?: string | Date | null, locale: 'es' | 'en' = 'es') => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(locale === 'en' ? 'en' : 'es', { day: 'numeric', month: 'long', year: 'numeric' })
}

export type NewsImageSize = 'thumb' | 'square' | 'card' | 'hero' | 'full'

const WP_UPLOAD_RE = /\/(?:en\/)?wp-content\/uploads\//i
const IMAGE_EXT_RE = /(\.(?:jpe?g|png|webp|gif))(?=$|\?|#)/i

/** Common WordPress intermediate sizes for covers (landscape + small square thumbs). */
const SIZE_SUFFIX: Record<Exclude<NewsImageSize, 'full'>, string> = {
  thumb: '-300x169',
  square: '-150x150',
  card: '-768x432',
  hero: '-1024x576',
}

/** Widths the API can build for /uploads images. */
const UPLOAD_WIDTH: Record<Exclude<NewsImageSize, 'full'>, number> = {
  thumb: 480,
  square: 480,
  card: 480,
  hero: 800,
}

export const largeNewsImage = (url?: string | null) => {
  const raw = String(url || '').trim()
  if (!raw) return raw
  return raw.replace(/-(?:scaled|[0-9]+x[0-9]+)(?=\.(?:jpe?g|png|webp|gif)(?:\?|#|$))/i, '')
}

/** WordPress intermediate sizes by width; the API resizer does not serve wp-content. */
const WP_WIDTHS: Array<[number, string]> = [
  [300, '-300x169'],
  [768, '-768x432'],
  [1024, '-1024x576'],
]

const wpSized = (full: string, suffix: string) => full.replace(IMAGE_EXT_RE, (_match, ext: string) => `${suffix}${ext}`)

/** Pick a WP-sized URL for the UI slot; non-WP/admin/local paths stay full-size. */
export const sizedUpload = (url?: string | null, width = 800) => {
  const full = largeNewsImage(url).split('?')[0]
  if (!full || !/\/uploads\//i.test(full) || !IMAGE_EXT_RE.test(full)) return full
  if (WP_UPLOAD_RE.test(full)) {
    const pick = WP_WIDTHS.find(([max]) => width <= max) || WP_WIDTHS[WP_WIDTHS.length - 1]!
    return wpSized(full, pick[1])
  }
  return `${full}?w=${width}`
}

export const uploadSrcSet = (url?: string | null) => {
  const full = largeNewsImage(url).split('?')[0]
  if (!full || !/\/uploads\//i.test(full) || !IMAGE_EXT_RE.test(full)) return ''
  if (WP_UPLOAD_RE.test(full)) return WP_WIDTHS.map(([width, suffix]) => `${wpSized(full, suffix)} ${width}w`).join(', ')
  return [480, 800, 1200].map((width) => `${full}?w=${width} ${width}w`).join(', ')
}

export const newsImage = (url?: string | null, size: NewsImageSize = 'card') => {
  const full = largeNewsImage(url)
  if (!full || size === 'full' || !IMAGE_EXT_RE.test(full)) return full
  if (WP_UPLOAD_RE.test(full)) return wpSized(full, SIZE_SUFFIX[size])
  if (/\/uploads\//i.test(full)) return sizedUpload(full, UPLOAD_WIDTH[size])
  return full
}

export const coverOf = (
  post?: Partial<NewsCard> | null,
  fallback = '/images/jungkook-hero.jpg',
  size: NewsImageSize = 'card',
) => newsImage(post?.coverUrl, size) || fallback

/** If a sized WP variant 404s, fall back to the original upload. */
export const coverErrorFallback = (event: Event) => {
  const img = event.target as HTMLImageElement | null
  if (!img?.src) return
  const current = img.currentSrc || img.src
  if (current.includes('?w=')) {
    img.onerror = null
    img.srcset = ''
    img.src = current.split('?')[0]
    return
  }
  const full = largeNewsImage(current)
  if (!full || full === img.src) return
  img.onerror = null
  img.srcset = ''
  img.src = full
}

export const categoryHref = (locale: 'es' | 'en', slug: string) => {
  const resolved = categorySlugForLocale(slug, locale)
  return locale === 'es' ? `/es/categoria/${resolved}` : `/category/${resolved}`
}

/** Perfil público de autor: /author/es/{slug} o /author/en/{slug}. */
export const authorPath = (locale: 'es' | 'en', slug: string) =>
  `/author/${locale === 'es' ? 'es' : 'en'}/${encodeURIComponent(slug)}`

export const tagHref = (locale: 'es' | 'en', slug: string) =>
  locale === 'es' ? `/es/tag/${encodeURIComponent(slug)}` : `/tag/${encodeURIComponent(slug)}`

export type NewsPage =
  | { name: 'home'; locale: 'es' | 'en' }
  | {
      name: 'admin'
      locale: 'es' | 'en'
      section?: 'dashboard' | 'posts' | 'categories' | 'authors' | 'tags' | 'forum' | 'pages' | 'comments' | 'reports' | 'users' | 'api-keys' | 'charts' | 'media' | 'post-form' | 'post-comments'
      postId?: string
      newsLocale?: 'es' | 'en'
    }
  | { name: 'profile'; locale: 'es' | 'en'; username?: string; edit?: boolean }
  | { name: 'categories'; locale: 'es' | 'en' }
  | { name: 'category'; locale: 'es' | 'en'; slug: string }
  | { name: 'tag'; locale: 'es' | 'en'; slug: string }
  | { name: 'author'; locale: 'es' | 'en'; slug: string }
  | { name: 'forum'; locale: 'es' | 'en'; board?: string; post?: string }
  | { name: 'static'; locale: 'es' | 'en'; slug: string }
  | { name: 'charts'; locale: 'es' | 'en'; board?: string }
  | { name: 'article'; locale: 'es' | 'en'; slug: string }

export const CHART_BOARD_IDS = new Set([
  'radio',
  'spotify',
  'listeners',
  'youtube',
  'trending',
  'countries',
])

/** URL slug → board id (spotify page cannot use /charts/spotify/ — reserved for JSON). */
export const CHART_BOARD_FROM_SLUG: Record<string, string> = {
  radio: 'radio',
  spotify: 'spotify',
  'spotify-daily': 'spotify',
  listeners: 'listeners',
  youtube: 'youtube',
  trending: 'trending',
  countries: 'countries',
}

export const chartBoardSlug = (boardId: string) => (boardId === 'spotify' ? 'spotify-daily' : boardId)

export const SITE_PAGE_SLUGS = new Set([
  'sobre-nosotros',
  'about-us',
  'terminos-y-condiciones',
  'terms-and-conditions',
  'cookies',
  'politica-de-privacidad',
  'privacy-policy',
  'dmca',
  'contactanos',
  'contact-us',
])

export type CategoryCard = {
  href: string
  image: string
  title: string
  sub: string
  icon: string
  tone: string
}

export const CATEGORY_CARD_META: Record<string, { icon: string; tone: string; fallback: string }> = {
  noticias: { icon: 'news', tone: '1', fallback: '/images/stray-kids-grammy.jpg' },
  news: { icon: 'news', tone: '1', fallback: '/images/stray-kids-grammy.jpg' },
  kpop: { icon: 'music', tone: '2', fallback: '/images/jungkook-hero.jpg' },
  peliculas: { icon: 'film', tone: '3', fallback: '/images/teach-you.jpg' },
  movies: { icon: 'film', tone: '3', fallback: '/images/teach-you.jpg' },
  series: { icon: 'series', tone: '4', fallback: '/images/screen-euphoria.jpg' },
  celebridades: { icon: 'artist', tone: '2', fallback: '/images/jennie-tame.webp' },
  celebrities: { icon: 'artist', tone: '2', fallback: '/images/jennie-tame.webp' },
  pop: { icon: 'note', tone: '1', fallback: '/images/jimin-tiktok.webp' },
  concierto: { icon: 'live', tone: '4', fallback: '/images/jungkook-peru.jpg' },
  viral: { icon: 'pop', tone: '3', fallback: '/images/katseye.jpg' },
  entertainment: { icon: 'pop', tone: '3', fallback: '/images/katseye.jpg' },
  entrevista: { icon: 'mic', tone: '1', fallback: '/images/rm-museo.webp' },
  'redes-sociales': { icon: 'social', tone: '2', fallback: '/images/jimin-tiktok.webp' },
  'social-network': { icon: 'social', tone: '2', fallback: '/images/jimin-tiktok.webp' },
  latin: { icon: 'note', tone: '3', fallback: '/images/taylor-swift.jpg' },
  realeza: { icon: 'artist', tone: '4', fallback: '/images/jennie-tame.webp' },
  'royal-family': { icon: 'artist', tone: '4', fallback: '/images/jennie-tame.webp' },
}

export const toCategoryCard = (
  row: { slug: string; name: string; href?: string; coverUrl?: string | null; postCount?: number },
  index: number,
  locale: 'es' | 'en',
): CategoryCard => {
  const meta = CATEGORY_CARD_META[row.slug] || {
    icon: 'news',
    tone: String((index % 4) + 1),
    fallback: '/images/jungkook-hero.jpg',
  }
  return {
    href: row.href || categoryHref(locale, row.slug),
    image: newsImage(row.coverUrl, 'card') || meta.fallback,
    title: row.name,
    sub: `${Number(row.postCount || 0).toLocaleString(locale === 'en' ? 'en' : 'es')} ${t(locale, 'notesCount')}`,
    icon: meta.icon,
    tone: meta.tone,
  }
}

export const FORUM_ENABLED = false

export const isForumPath = (path: string) => /^\/(?:(?:es|en)\/)?(?:forum|foro)(?:\/|$)/.test(path)

export const parseNewsPage = (pathname = window.location.pathname): NewsPage => {
  const decoded = decodeURIComponent(pathname).replace(/\/+$/, '') || '/'
  const authorLocalized = decoded.match(/^\/author\/(es|en)\/([a-zA-Z0-9_-]+)$/i)
  if (authorLocalized) {
    return {
      name: 'author',
      locale: authorLocalized[1].toLowerCase() === 'es' ? 'es' : 'en',
      slug: authorLocalized[2].toLowerCase(),
    }
  }
  const parts = decoded.split('/').filter(Boolean)
  const locale = parts[0] === 'es' ? 'es' : 'en'
  if (parts[0] === 'es' || parts[0] === 'en') parts.shift()
  const path = parts.length ? `/${parts.join('/')}` : '/'
  if (path === '/') return { name: 'home', locale }
  if (path === '/admin') return { name: 'admin', locale, section: 'dashboard' }
  if (path === '/admin/noticias/en/nueva') return { name: 'admin', locale, section: 'post-form', newsLocale: 'en' }
  if (path === '/admin/noticias/nueva') return { name: 'admin', locale, section: 'post-form', newsLocale: 'es' }
  const editEn = path.match(/^\/admin\/noticias\/en\/(\d+)$/)
  if (editEn) return { name: 'admin', locale, section: 'post-form', postId: editEn[1], newsLocale: 'en' }
  const editNews = path.match(/^\/admin\/noticias\/(\d+)$/)
  if (editNews) return { name: 'admin', locale, section: 'post-form', postId: editNews[1], newsLocale: 'es' }
  const commentsEn = path.match(/^\/admin\/noticias\/en\/(\d+)\/comentarios$/)
  if (commentsEn) return { name: 'admin', locale, section: 'post-comments', postId: commentsEn[1], newsLocale: 'en' }
  const commentsNews = path.match(/^\/admin\/noticias\/(\d+)\/comentarios$/)
  if (commentsNews) return { name: 'admin', locale, section: 'post-comments', postId: commentsNews[1], newsLocale: 'es' }
  if (path === '/admin/noticias') return { name: 'admin', locale, section: 'posts' }
  if (path === '/admin/categorias') return { name: 'admin', locale, section: 'categories' }
  if (path === '/admin/autores') return { name: 'admin', locale, section: 'authors' }
  if (path === '/admin/etiquetas') return { name: 'admin', locale, section: 'tags' }
  if (path === '/admin/foro') return { name: 'admin', locale, section: 'forum' }
  if (path === '/admin/paginas') return { name: 'admin', locale, section: 'pages' }
  if (path === '/admin/comentarios' || path === '/admin/comments') {
    return { name: 'admin', locale, section: 'comments' }
  }
  if (path === '/admin/reportes') return { name: 'admin', locale, section: 'reports' }
  if (path === '/admin/multimedia' || path === '/admin/media') return { name: 'admin', locale, section: 'media' }
  if (path === '/admin/usuarios') return { name: 'admin', locale, section: 'users' }
  if (path === '/admin/api-keys' || path === '/admin/claves') return { name: 'admin', locale, section: 'api-keys' }
  if (path === '/admin/charts' || path === '/admin/charts-bot') return { name: 'admin', locale, section: 'charts' }
  if (path.startsWith('/admin/')) return { name: 'admin', locale, section: 'dashboard' }
  if (path === '/perfil/editar' || path === '/profile/edit') return { name: 'profile', locale, edit: true }
  if (path === '/perfil' || path === '/profile') return { name: 'profile', locale }
  const person = path.match(/^\/user\/([a-zA-Z0-9_]{3,32})$/)
  if (person) return { name: 'profile', locale, username: person[1].toLowerCase() }
  const author = path.match(/^\/author\/([a-zA-Z0-9_-]+)$/)
  if (author) return { name: 'author', locale, slug: author[1].toLowerCase() }
  if (!FORUM_ENABLED && isForumPath(path)) return { name: 'home', locale }
  if (path === '/forum' || path === '/foro') return { name: 'forum', locale }
  const forumPost = path.match(/^\/(?:forum|foro)\/([a-z0-9-]+)\/([A-Za-z0-9_-]+)$/)
  if (forumPost) return { name: 'forum', locale, board: forumPost[1], post: forumPost[2] }
  const forumBoard = path.match(/^\/(?:forum|foro)\/([a-z0-9-]+)$/)
  if (forumBoard) return { name: 'forum', locale, board: forumBoard[1] }
  if (path === '/categorias' || path === '/categories') return { name: 'categories', locale }
  if (path === '/charts') return { name: 'charts', locale, board: 'radio' }
  const chartsBoard = path.match(/^\/charts\/([a-z0-9-]+)$/)
  if (chartsBoard) {
    const slug = chartsBoard[1]
    const board = CHART_BOARD_FROM_SLUG[slug]
    return {
      name: 'charts',
      locale,
      board: board && CHART_BOARD_IDS.has(board) ? board : 'radio',
    }
  }
  if (path.startsWith('/categoria/') || path.startsWith('/category/')) {
    const slug = path.split('/').filter(Boolean)[1] || ''
    return { name: 'category', locale, slug: categorySlugForLocale(slug, locale) }
  }
  const tag = path.match(/^\/tag\/([^/]+)$/)
  if (tag) return { name: 'tag', locale, slug: tag[1].toLowerCase() }
  const shortcutKey = path.replace(/^\//, '').toLowerCase()
  const shortcut = CATEGORY_PATHS[shortcutKey]
  if (shortcut) return { name: 'category', locale, slug: categorySlugForLocale(shortcut, locale) }
  const staticSlug = path.replace(/^\//, '').toLowerCase()
  if (SITE_PAGE_SLUGS.has(staticSlug)) return { name: 'static', locale, slug: staticSlug }
  return { name: 'article', locale, slug: path.replace(/^\//, '') }
}
