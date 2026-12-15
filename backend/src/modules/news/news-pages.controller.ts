import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { ChartsService } from '../charts/charts.service';
import { loadNewsIndexHtml } from './news-article-html';
import {
  paintListingIndex,
  renderChartBody,
  renderHomeBody,
  renderListingBody,
  type ListingCard,
  type ListingSection,
} from './news-listing-html';
import { newsPublicOrigin } from './news-origin';
import { NewsService } from './news.service';

const SITE = 'Music Mundial';
const DESC_MAX = 160;

const CATEGORY_PATHS: Record<string, string> = {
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
};

const CATEGORY_LOCALE_SLUG: Record<string, { es: string; en: string }> = {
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
};

const CHARTS: Record<string, { key: string; titleEn: string; titleEs: string; descEn: string; descEs: string }> = {
  radio: {
    key: 'radio',
    titleEn: 'US Radio Airplay Chart – Most Played Songs This Week | Music Mundial',
    titleEs: 'Ranking Radio EE. UU. – Canciones más tocadas esta semana | Music Mundial',
    descEn: 'US Radio Airplay Chart: most played songs on US radio this week (spins and audience) on Music Mundial.',
    descEs: 'Ranking de radio en EE. UU.: descubre las canciones más tocadas esta semana (spins y audiencia) en Music Mundial.',
  },
  'spotify-daily': {
    key: 'daily',
    titleEn: 'Spotify Global Daily Chart – Most Streamed Songs Today | Music Mundial',
    titleEs: 'Spotify Global Diario – Canciones más escuchadas hoy | Music Mundial',
    descEn: 'Spotify Global Daily Chart: the most streamed songs worldwide today on Spotify, updated daily on Music Mundial.',
    descEs: 'Ranking diario global de Spotify: descubre las canciones más escuchadas hoy en todo el mundo en Music Mundial.',
  },
  listeners: {
    key: 'listeners',
    titleEn: 'Spotify Monthly Listeners Chart – Top Artists Right Now | Music Mundial',
    titleEs: 'Oyentes mensuales de Spotify – Top artistas ahora | Music Mundial',
    descEn: 'Spotify Monthly Listeners Chart: top artists with the most monthly listeners right now on Spotify.',
    descEs: 'Ranking de oyentes mensuales de Spotify: los artistas con más oyentes ahora mismo en Music Mundial.',
  },
  youtube: {
    key: 'latest',
    titleEn: 'YouTube Most Viewed Videos – Last 24 Hours | Music Mundial',
    titleEs: 'YouTube Videos más vistos – Últimas 24 horas | Music Mundial',
    descEn: 'YouTube Most Viewed Videos in the last 24 hours: top music videos ranked by daily views on Music Mundial.',
    descEs: 'Videos más vistos en YouTube en las últimas 24 horas: el ranking diario de videos musicales en Music Mundial.',
  },
  trending: {
    key: 'trending',
    titleEn: 'YouTube Trending Worldwide – Top Videos Right Now | Music Mundial',
    titleEs: 'YouTube Tendencias mundiales – Top videos ahora | Music Mundial',
    descEn: 'YouTube Trending Worldwide: the top trending music videos globally right now on Music Mundial.',
    descEs: 'Tendencias mundiales de YouTube: los videos musicales en tendencia ahora mismo en Music Mundial.',
  },
  countries: {
    key: 'insights',
    titleEn: 'YouTube No. 1 Videos by Country – Top Song Per Country | Music Mundial',
    titleEs: 'YouTube Nº 1 por país – Canción top de cada país | Music Mundial',
    descEn: 'YouTube No. 1 Videos by Country: the top #1 song in every country right now on Music Mundial.',
    descEs: 'Nº 1 de YouTube por país: la canción número uno en cada país ahora mismo en Music Mundial.',
  },
};

CHARTS.spotify = CHARTS['spotify-daily'];

type FeedCard = {
  title?: string;
  href?: string;
  excerpt?: string;
  coverUrl?: string | null;
  category?: string;
  publishedAt?: string;
  authorName?: string;
};

type ChartTrack = {
  position?: number;
  artist?: string | null;
  title?: string | null;
  country?: string | null;
  trackId?: string | null;
  videoId?: string | null;
};

const escapeHtml = (value: unknown) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const stripHtml = (value: unknown) =>
  String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const clip = (value: string, max: number) => {
  const text = String(value || '').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
};

const categorySlugForLocale = (slug: string, locale: 'es' | 'en') => {
  const key = String(slug || '').trim().toLowerCase();
  const mapped = CATEGORY_LOCALE_SLUG[key];
  if (mapped) return mapped[locale];
  const canonical = CATEGORY_PATHS[key];
  if (canonical && CATEGORY_LOCALE_SLUG[canonical]) return CATEGORY_LOCALE_SLUG[canonical][locale];
  return canonical || key;
};

const formatDate = (value: unknown, locale: 'es' | 'en') => {
  if (!value) return '';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '';
  }
};

const absoluteUrl = (origin: string, value: unknown) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  return `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
};

const itemListJson = (name: string, url: string, items: Array<{ href: string; title: string }>, origin: string) => {
  const list = items.slice(0, 24).map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: stripHtml(item.title),
    url: absoluteUrl(origin, item.href),
  }));
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    url,
    numberOfItems: list.length,
    itemListElement: list,
  }).replace(/</g, '\\u003c');
};

type HomeFeed = {
  spotlight?: FeedCard[];
  cards?: FeedCard[];
  trends?: FeedCard[];
  kpop?: FeedCard[];
  pop?: FeedCard[];
  series?: FeedCard[];
  more?: FeedCard[];
  categories?: Array<{ href?: string; name?: string }>;
};

type TagPage = {
  name?: string;
  slug?: string;
  description?: string;
  about?: string;
  items?: FeedCard[];
};

@Controller('news')
export class NewsPagesController {
  constructor(
    private readonly news: NewsService,
    private readonly charts: ChartsService,
    private readonly config: ConfigService,
  ) {}

  private origin(req: Request) {
    return newsPublicOrigin(this.config, req);
  }

  private sendMissing(res: Response) {
    const shell = loadNewsIndexHtml();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (!shell) return res.status(404).end();
    return res.status(404).send(shell.replace('</head>', '<meta name="robots" content="noindex, nofollow"></head>'));
  }

  private paint(
    res: Response,
    status: number,
    cache: string,
    head: {
      locale: 'es' | 'en';
      title: string;
      description: string;
      canonical: string;
      hreflangEn: string;
      hreflangEs: string;
      jsonLd?: string;
    },
    shell: string,
    bootJson = '',
  ) {
    const indexHtml = loadNewsIndexHtml();
    if (!indexHtml) return res.status(503).end();
    let html = paintListingIndex(
      indexHtml,
      {
        locale: head.locale,
        title: escapeHtml(head.title),
        description: escapeHtml(head.description),
        canonical: escapeHtml(head.canonical),
        hreflangEn: escapeHtml(head.hreflangEn),
        hreflangEs: escapeHtml(head.hreflangEs),
        jsonLd: head.jsonLd,
      },
      shell,
      Boolean(bootJson),
    );
    if (bootJson) {
      html = html.replace('</body>', `<script id="news-home-feed" type="application/json">${bootJson}</script>\n</body>`);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', cache);
    return res.status(status).send(html);
  }

  private cards(items: FeedCard[] | undefined, origin: string, locale: 'es' | 'en', limit = 8): ListingCard[] {
    return (items || []).slice(0, limit).map((item) => ({
      href: String(item.href || ''),
      title: stripHtml(item.title),
      image: absoluteUrl(origin, item.coverUrl),
      category: stripHtml(item.category),
      excerpt: clip(stripHtml(item.excerpt), 180),
      meta: [item.authorName ? `${locale === 'es' ? 'Por' : 'By'} ${stripHtml(item.authorName)}` : '', formatDate(item.publishedAt, locale)]
        .filter(Boolean)
        .join(' · '),
      date: formatDate(item.publishedAt, locale),
    })).filter((item) => item.href && item.title);
  }

  @Get('page/home')
  async home(@Query('locale') localeValue: string | undefined, @Req() req: Request, @Res() res: Response) {
    const locale = localeValue === 'es' ? 'es' : 'en';
    const origin = this.origin(req);
    let feed: HomeFeed | null = null;
    try {
      feed = (await this.news.home(locale)) as HomeFeed;
    } catch {
      feed = null;
    }
    if (!feed) return res.status(503).end();
    const homeHref = locale === 'es' ? '/es' : '/';
    const canonical = `${origin}${homeHref}`;
    const title = locale === 'es' ? 'Music Mundial — Cultura y entretenimiento' : 'Music Mundial — Entertainment news';
    const description =
      locale === 'es'
        ? 'Noticias de música, K-POP y entretenimiento en Music Mundial.'
        : 'Music, K-POP and entertainment news on Music Mundial.';
    const seen = new Set<string>();
    const take = (items: FeedCard[] | undefined, limit: number) =>
      this.cards(items, origin, locale, 24).filter((card) => {
        if (seen.has(card.href)) return false;
        if (seen.size >= 80) return false;
        seen.add(card.href);
        return true;
      }).slice(0, limit);
    const section = (label: string, items: FeedCard[] | undefined, href?: string): ListingSection => ({
      title: label,
      href,
      cards: take(items, 6),
    });
    const sections = [
      section(locale === 'es' ? 'Destacadas' : 'Spotlight', feed.spotlight),
      section(locale === 'es' ? 'Últimas' : 'Latest', feed.cards),
      section(locale === 'es' ? 'Tendencias' : 'Trending', feed.trends),
      section('K-POP', feed.kpop, locale === 'es' ? '/es/categoria/kpop' : '/category/kpop'),
      section('Pop', feed.pop, locale === 'es' ? '/es/categoria/pop' : '/category/pop'),
      section('Series', feed.series, locale === 'es' ? '/es/categoria/series' : '/category/series'),
      section(locale === 'es' ? 'Más noticias' : 'More news', feed.more),
    ];
    const categories = (Array.isArray(feed.categories) ? feed.categories : [])
      .map((item) => ({ href: String(item.href || ''), name: stripHtml(item.name) }))
      .filter((item) => item.href && item.name)
      .slice(0, 16);
    const listed = sections.flatMap((item) => item.cards);
    const [lead] = this.cards(feed.spotlight, origin, locale, 1);
    const latest = this.cards(feed.cards, origin, locale, 6);
    return this.paint(
      res,
      200,
      'public, max-age=120, stale-while-revalidate=300',
      {
        locale,
        title,
        description,
        canonical,
        hreflangEn: `${origin}/`,
        hreflangEs: `${origin}/es`,
        jsonLd: itemListJson(title, canonical, listed, origin),
      },
      renderHomeBody({
        locale,
        title: SITE,
        intro: description,
        homeHref,
        categories,
        sections,
        lead,
        latest,
      }),
      JSON.stringify({ locale, at: Date.now(), feed }).replace(/</g, '\\u003c'),
    );
  }

  @Get('page/category/:slug')
  async category(
    @Param('slug') slug: string,
    @Query('locale') localeValue: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const locale = localeValue === 'es' ? 'es' : 'en';
    const origin = this.origin(req);
    const querySlug = categorySlugForLocale(slug, locale);
    type CategoryCard = FeedCard & {
      categorySlug?: string;
      categories?: Array<{ slug?: string; name?: string }>;
    };
    let payload: { items?: CategoryCard[]; total?: number } = { items: [] };
    try {
      payload = (await this.news.listPublic({ locale, category: querySlug, page: 1, limit: 18 })) as typeof payload;
    } catch {
      payload = { items: [] };
    }
    const rows = payload.items || [];
    if (!rows.length) return this.sendMissing(res);
    const named = rows.find(
      (item) => item.categorySlug === querySlug || item.categories?.some((cat) => cat.slug === querySlug),
    );
    const fromTerm = named?.categories?.find((cat) => cat.slug === querySlug)?.name;
    const name = stripHtml(fromTerm || named?.category || querySlug);
    const enSlug = categorySlugForLocale(querySlug, 'en');
    const esSlug = categorySlugForLocale(querySlug, 'es');
    const path = locale === 'es' ? `/es/categoria/${esSlug}` : `/category/${enSlug}`;
    const canonical = `${origin}${path}`;
    const description = clip(
      locale === 'es' ? `Noticias de ${name} en Music Mundial.` : `${name} news on Music Mundial.`,
      DESC_MAX,
    );
    const cards = this.cards(payload.items, origin, locale, 18);
    return this.paint(
      res,
      200,
      'public, max-age=180, stale-while-revalidate=600',
      {
        locale,
        title: `${name} — ${SITE}`,
        description,
        canonical,
        hreflangEn: `${origin}/category/${enSlug}`,
        hreflangEs: `${origin}/es/categoria/${esSlug}`,
        jsonLd: itemListJson(name, canonical, cards, origin),
      },
      renderListingBody({
        locale,
        eyebrow: locale === 'es' ? 'Categoría' : 'Category',
        title: name,
        intro: description,
        homeHref: locale === 'es' ? '/es' : '/',
        cards,
      }),
    );
  }

  @Get('page/tag/:slug')
  async tag(
    @Param('slug') slug: string,
    @Query('locale') localeValue: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const locale = localeValue === 'es' ? 'es' : 'en';
    const origin = this.origin(req);
    let tag: TagPage | null = null;
    try {
      tag = (await this.news.findTag(slug, locale, 1, 24)) as unknown as TagPage;
    } catch {
      tag = null;
    }
    if (!tag) return this.sendMissing(res);
    const key = String(tag.slug || slug).trim();
    const name = stripHtml(tag.name || key);
    const path = locale === 'es' ? `/es/tag/${key}` : `/tag/${key}`;
    const canonical = `${origin}${path}`;
    const description = clip(
      stripHtml(tag.description || tag.about) ||
        (locale === 'es' ? `Noticias de ${name} en Music Mundial.` : `${name} on Music Mundial.`),
      DESC_MAX,
    );
    const cards = this.cards(tag.items, origin, locale, 24);
    return this.paint(
      res,
      200,
      'public, max-age=180, stale-while-revalidate=600',
      {
        locale,
        title: `${name} — ${SITE}`,
        description,
        canonical,
        hreflangEn: `${origin}/tag/${key}`,
        hreflangEs: `${origin}/es/tag/${key}`,
        jsonLd: itemListJson(name, canonical, cards, origin),
      },
      renderListingBody({
        locale,
        eyebrow: locale === 'es' ? 'Etiqueta' : 'Tag',
        title: name,
        intro: description,
        homeHref: locale === 'es' ? '/es' : '/',
        cards,
      }),
    );
  }

  @Get('page/chart/:board')
  async chart(
    @Param('board') board: string,
    @Query('locale') localeValue: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const locale = localeValue === 'es' ? 'es' : 'en';
    const spec = CHARTS[String(board || '').trim().toLowerCase()];
    if (!spec) return this.sendMissing(res);
    const origin = this.origin(req);
    const slug = board === 'spotify' ? 'spotify-daily' : String(board || '').trim().toLowerCase();
    const path = locale === 'es' ? `/es/charts/${slug}/` : `/charts/${slug}/`;
    const canonical = `${origin}${path}`;
    const title = locale === 'es' ? spec.titleEs : spec.titleEn;
    const description = locale === 'es' ? spec.descEs : spec.descEn;
    let tracks: ChartTrack[] = [];
    try {
      const pack = (await this.charts.getBoard(spec.key)) as { tracks?: ChartTrack[] };
      tracks = pack?.tracks || [];
    } catch {
      tracks = [];
    }
    const rows = tracks.slice(0, 40).map((track, index) => {
      const artist = stripHtml(track.artist);
      const song = stripHtml(track.title);
      const country = stripHtml(track.country);
      let label = [artist, song].filter(Boolean).join(' — ');
      if (spec.key === 'listeners') label = artist || song;
      if (spec.key === 'latest' || spec.key === 'trending') label = song || artist;
      if (spec.key === 'insights') label = [country, artist, song].filter(Boolean).join(' — ');
      const href = track.trackId
        ? `https://open.spotify.com/track/${encodeURIComponent(String(track.trackId))}`
        : track.videoId
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(String(track.videoId))}`
          : '';
      return { position: Number(track.position || index + 1), label, href };
    }).filter((row) => row.label);
    return this.paint(
      res,
      200,
      'public, max-age=300, stale-while-revalidate=900',
      {
        locale,
        title,
        description,
        canonical,
        hreflangEn: `${origin}/charts/${slug}/`,
        hreflangEs: `${origin}/es/charts/${slug}/`,
        jsonLd: itemListJson(
          title,
          canonical,
          rows.map((row) => ({ href: row.href || canonical, title: row.label })),
          origin,
        ),
      },
      renderChartBody({
        locale,
        title,
        intro: description,
        homeHref: locale === 'es' ? '/es' : '/',
        rows,
      }),
    );
  }
}
