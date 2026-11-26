import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import vue from '@vitejs/plugin-vue'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')

/** Write crawler-ready HTML shells so Discord/OG see chart titles (SPA index.html alone is home SEO). */
const chartSeoShells = () => ({
  name: 'chart-seo-shells',
  closeBundle() {
    const outDir = path.join(repo, 'dist-news')
    const indexPath = path.join(outDir, 'index.html')
    if (!fs.existsSync(indexPath)) return
    const source = fs.readFileSync(indexPath, 'utf8')
    const shells = [
      {
        file: path.join(outDir, '_seo', 'charts-radio.html'),
        lang: 'en',
        title: 'United States radio chart airplay — Music Mundial',
        ogTitle: 'United States radio chart airplay',
        description:
          'United States radio chart airplay: most played songs on US radio (spins + audience) on Music Mundial.',
        url: 'https://www.musicmundial.com/charts/radio/',
        locale: 'en_US',
        localeAlt: 'es_ES',
      },
      {
        file: path.join(outDir, '_seo', 'es-charts-radio.html'),
        lang: 'es',
        title: 'United States radio chart airplay — Music Mundial',
        ogTitle: 'United States radio chart airplay',
        description:
          'United States radio chart airplay: canciones más tocadas en radio de EE. UU. (spins + audiencia) en Music Mundial.',
        url: 'https://www.musicmundial.com/es/charts/radio/',
        locale: 'es_ES',
        localeAlt: 'en_US',
      },
    ]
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
