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
        title: 'US Radio Airplay Chart – Most Played Songs This Week',
        descEn: 'US Radio Airplay Chart: most played songs on US radio this week (spins and audience) on Music Mundial.',
        descEs: 'US Radio Airplay Chart: canciones más tocadas en la radio de EE. UU. esta semana en Music Mundial.',
      },
      {
        slug: 'spotify-daily',
        title: 'Spotify Global Daily Chart – Most Streamed Songs Today',
        descEn: 'Spotify Global Daily Chart: the most streamed songs worldwide today on Spotify, updated daily on Music Mundial.',
        descEs: 'Spotify Global Daily Chart: las canciones más escuchadas hoy en Spotify a nivel mundial en Music Mundial.',
      },
      {
        slug: 'listeners',
        title: 'Spotify Monthly Listeners Chart – Top Artists Right Now',
        descEn: 'Spotify Monthly Listeners Chart: top artists with the most monthly listeners right now on Spotify.',
        descEs: 'Spotify Monthly Listeners Chart: artistas con más oyentes mensuales en Spotify ahora mismo en Music Mundial.',
      },
      {
        slug: 'youtube',
        title: 'YouTube Most Viewed Videos – Last 24 Hours',
        descEn: 'YouTube Most Viewed Videos in the last 24 hours: top music videos ranked by daily views on Music Mundial.',
        descEs: 'YouTube Most Viewed Videos en las últimas 24 horas: los videos musicales más vistos del día en Music Mundial.',
      },
      {
        slug: 'trending',
        title: 'YouTube Trending Worldwide – Top Videos Right Now',
        descEn: 'YouTube Trending Worldwide: the top trending music videos globally right now on Music Mundial.',
        descEs: 'YouTube Trending Worldwide: los videos musicales en tendencia mundial ahora mismo en Music Mundial.',
      },
      {
        slug: 'countries',
        title: 'YouTube No. 1 Videos by Country – Top Song Per Country',
        descEn: 'YouTube No. 1 Videos by Country: the top #1 song in every country right now on Music Mundial.',
        descEs: 'YouTube No. 1 Videos by Country: la canción número 1 en YouTube por país ahora mismo en Music Mundial.',
      },
    ]
    const shells = charts.flatMap((chart) => {
      const enUrl = `https://www.musicmundial.com/charts/${chart.slug}/`
      const esUrl = `https://www.musicmundial.com/es/charts/${chart.slug}/`
      return [
        {
          file: path.join(outDir, '_seo', `charts-${chart.slug}.html`),
          lang: 'en',
          title: chart.title,
          ogTitle: chart.title,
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
          title: chart.title,
          ogTitle: chart.title,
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
