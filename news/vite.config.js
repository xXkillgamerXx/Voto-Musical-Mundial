import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import vue from '@vitejs/plugin-vue'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')

/** Write crawler-ready HTML shells so Google/Discord/OG see per-chart SEO (SPA index.html alone is home SEO). */
const chartSeoShells = () => ({
  name: 'chart-seo-shells',
  closeBundle() {
    const outDir = path.join(repo, 'dist-news')
    const indexPath = path.join(outDir, 'index.html')
    if (!fs.existsSync(indexPath)) return
    const source = fs.readFileSync(indexPath, 'utf8')
    const charts = [
      {
        slug: 'radio',
        titleEn: 'US Radio Airplay Chart – Most Played Songs This Week | Music Mundial',
        titleEs: 'Ranking Radio EE. UU. – Canciones más tocadas esta semana | Music Mundial',
        descEn: 'US Radio Airplay Chart: most played songs on US radio this week (spins and audience) on Music Mundial.',
        descEs: 'Ranking de radio en EE. UU.: descubre las canciones más tocadas esta semana (spins y audiencia) en Music Mundial.',
      },
      {
        slug: 'spotify-daily',
        titleEn: 'Spotify Global Daily Chart – Most Streamed Songs Today | Music Mundial',
        titleEs: 'Spotify Global Diario – Canciones más escuchadas hoy | Music Mundial',
        descEn: 'Spotify Global Daily Chart: the most streamed songs worldwide today on Spotify, updated daily on Music Mundial.',
        descEs: 'Ranking diario global de Spotify: descubre las canciones más escuchadas hoy en todo el mundo en Music Mundial.',
      },
      {
        slug: 'listeners',
        titleEn: 'Spotify Monthly Listeners Chart – Top Artists Right Now | Music Mundial',
        titleEs: 'Oyentes mensuales de Spotify – Top artistas ahora | Music Mundial',
        descEn: 'Spotify Monthly Listeners Chart: top artists with the most monthly listeners right now on Spotify.',
        descEs: 'Ranking de oyentes mensuales de Spotify: los artistas con más oyentes ahora mismo en Music Mundial.',
      },
      {
        slug: 'youtube',
        titleEn: 'YouTube Most Viewed Videos – Last 24 Hours | Music Mundial',
        titleEs: 'YouTube Videos más vistos – Últimas 24 horas | Music Mundial',
        descEn: 'YouTube Most Viewed Videos in the last 24 hours: top music videos ranked by daily views on Music Mundial.',
        descEs: 'Videos más vistos en YouTube en las últimas 24 horas: el ranking diario de videos musicales en Music Mundial.',
      },
      {
        slug: 'trending',
        titleEn: 'YouTube Trending Worldwide – Top Videos Right Now | Music Mundial',
        titleEs: 'YouTube Tendencias mundiales – Top videos ahora | Music Mundial',
        descEn: 'YouTube Trending Worldwide: the top trending music videos globally right now on Music Mundial.',
        descEs: 'Tendencias mundiales de YouTube: los videos musicales en tendencia ahora mismo en Music Mundial.',
      },
      {
        slug: 'countries',
        titleEn: 'YouTube No. 1 Videos by Country – Top Song Per Country | Music Mundial',
        titleEs: 'YouTube Nº 1 por país – Canción top de cada país | Music Mundial',
        descEn: 'YouTube No. 1 Videos by Country: the top #1 song in every country right now on Music Mundial.',
        descEs: 'Nº 1 de YouTube por país: la canción número uno en cada país ahora mismo en Music Mundial.',
      },
    ]
    const shells = charts.flatMap((chart) => {
      const enUrl = `https://www.musicmundial.com/charts/${chart.slug}/`
      const esUrl = `https://www.musicmundial.com/es/charts/${chart.slug}/`
      return [
        {
          file: path.join(outDir, '_seo', `charts-${chart.slug}.html`),
          lang: 'en',
          title: chart.titleEn,
          ogTitle: chart.titleEn,
          description: chart.descEn,
          url: enUrl,
          enUrl,
          esUrl,
          locale: 'en_US',
          localeAlt: 'es_ES',
        },
        {
          file: path.join(outDir, '_seo', `es-charts-${chart.slug}.html`),
          lang: 'es',
          title: chart.titleEs,
          ogTitle: chart.titleEs,
          description: chart.descEs,
          url: esUrl,
          enUrl,
          esUrl,
          locale: 'es_ES',
          localeAlt: 'en_US',
        },
      ]
    })
    for (const shell of shells) {
      let html = source
        .replace(/<html\b[^>]*>/i, `<html lang="${shell.lang}">`)
        .replace(/<title>[^<]*<\/title>/i, `<title>${shell.title}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*">/i,
          `<meta name="description" content="${shell.description}">`,
        )
        .replace(
          /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="canonical" href="${shell.url}">`,
        )
        .replace(
          /<link\s+rel="alternate"\s+hreflang="es"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="alternate" hreflang="es" href="${shell.esUrl}" />`,
        )
        .replace(
          /<link\s+rel="alternate"\s+hreflang="es-ES"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="alternate" hreflang="es-ES" href="${shell.esUrl}" />`,
        )
        .replace(
          /<link\s+rel="alternate"\s+hreflang="en"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="alternate" hreflang="en" href="${shell.enUrl}" />`,
        )
        .replace(
          /<link\s+rel="alternate"\s+hreflang="en-US"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="alternate" hreflang="en-US" href="${shell.enUrl}" />`,
        )
        .replace(
          /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"\s*\/?>/i,
          `<link rel="alternate" hreflang="x-default" href="${shell.enUrl}" />`,
        )
        .replace(
          /<meta\s+property="og:locale"\s+content="[^"]*">/i,
          `<meta property="og:locale" content="${shell.locale}">`,
        )
        .replace(
          /<meta\s+property="og:locale:alternate"\s+content="[^"]*">/i,
          `<meta property="og:locale:alternate" content="${shell.localeAlt}">`,
        )
        .replace(
          /<meta\s+property="og:title"\s+content="[^"]*">/i,
          `<meta property="og:title" content="${shell.ogTitle}">`,
        )
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*">/i,
          `<meta property="og:description" content="${shell.description}">`,
        )
        .replace(
          /<meta\s+property="og:url"\s+content="[^"]*">/i,
          `<meta property="og:url" content="${shell.url}">`,
        )
        .replace(
          /<meta\s+property="og:image:alt"\s+content="[^"]*">/i,
          `<meta property="og:image:alt" content="${shell.ogTitle}">`,
        )
        .replace(
          /<meta\s+name="twitter:title"\s+content="[^"]*">/i,
          `<meta name="twitter:title" content="${shell.ogTitle}">`,
        )
        .replace(
          /<meta\s+name="twitter:description"\s+content="[^"]*">/i,
          `<meta name="twitter:description" content="${shell.description}">`,
        )
      fs.mkdirSync(path.dirname(shell.file), { recursive: true })
      fs.writeFileSync(shell.file, html)
    }
  },
})

export default defineConfig(({ mode }) => ({
  root: here,
  envDir: repo,
  base: '/',
  define:
    mode === 'production'
      ? { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') }
      : {},
  plugins: [
    vue({
      template: {
        transformAssetUrls: {
          includeAbsolute: false,
        },
      },
    }),
    chartSeoShells(),
  ],
  resolve: {
    alias: {
      '@news': path.join(here, 'src'),
    },
  },
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(repo)],
    },
  },
  build: {
    outDir: path.join(repo, 'dist-news'),
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  publicDir: path.join(here, 'public'),
}))
