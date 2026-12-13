export const SITE_NAME = 'Music Mundial'
export const ORG_ID = 'https://www.musicmundial.com/#organization'
export const LOGO_ID = 'https://www.musicmundial.com/#logo'
export const LOGO_SQUARE = 'https://www.musicmundial.com/logo-cuadrado.png'
export const LOGO_512 = LOGO_SQUARE
export const LOGO_1000 = LOGO_SQUARE
export const SAME_AS = [
  'https://www.facebook.com/MusicMundialEn/',
  'https://twitter.com/MusicMundial',
  'https://www.instagram.com/MusicMundial',
]
/** Default Organization sameAs — overridable from site settings. */
export const DEFAULT_ORG_SAME_AS = [
  ...SAME_AS,
  'https://profile.google.com/@musicmundial',
  'https://www.youtube.com/@MusicMundial',
  'https://www.tiktok.com/@musicmundial_awards',
]
export const FACEBOOK_PAGE = 'https://www.facebook.com/MusicMundialEn/'
export const TWITTER_SITE = '@MusicMundial'

export type NewsSchemaInput = {
  locale: 'es' | 'en'
  origin: string
  url: string
  title: string
  description: string
  image: string
  published?: string
  modified?: string
  author?: string
  authorUrl?: string
  authorImage?: string
  authorDescription?: string
  authorJobTitle?: string
  authorSameAs?: string[]
  citations?: string[]
  organizationSameAs?: string[]
  keywords?: string[]
  sections?: string[]
  categoryName?: string
  categoryUrl?: string
  imageCaption?: string
  videos?: string[]
}

const compact = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, item]) => {
      if (item === undefined || item === '' || item === null) return false
      if (Array.isArray(item) && item.length === 0) return false
      return true
    }),
  ) as T

const cleanUrlList = (values?: string[]) => {
  const out: string[] = []
  for (const raw of values || []) {
    const value = String(raw || '').trim()
    if (!/^https?:\/\//i.test(value)) continue
    const https = value.replace(/^http:\/\//i, 'https://')
    if (!out.includes(https)) out.push(https)
  }
  return out
}

export const languageOf = (locale: 'es' | 'en') => (locale === 'es' ? 'es-ES' : 'en-US')
export const articleLanguage = (locale: 'es' | 'en') => (locale === 'es' ? 'es' : 'en-US')

export const publisherLogo = () => ({
  '@type': 'ImageObject',
  url: LOGO_SQUARE,
  width: 1000,
  height: 1000,
})

export const siteHome = (origin: string, locale: 'es' | 'en') =>
  `${origin.replace(/\/$/, '')}${locale === 'es' ? '/es' : '/'}`

export const websiteId = (locale: 'es' | 'en') =>
  locale === 'es' ? 'https://www.musicmundial.com/es/#website' : 'https://www.musicmundial.com/#website'

export const organizationNode = (origin: string, locale: 'es' | 'en', sameAs?: string[]) => {
  const lang = languageOf(locale)
  const links = cleanUrlList(sameAs?.length ? sameAs : DEFAULT_ORG_SAME_AS)
  return compact({
    '@type': ['Organization', 'NewsMediaOrganization'],
    '@id': ORG_ID,
    name: SITE_NAME,
    url: siteHome(origin, locale),
    sameAs: links.length ? links : undefined,
    logo: {
      '@type': 'ImageObject',
      '@id': LOGO_ID,
      url: LOGO_SQUARE,
      contentUrl: LOGO_SQUARE,
      caption: SITE_NAME,
      inLanguage: lang,
      width: 1000,
      height: 1000,
    },
    image: {
      '@type': 'ImageObject',
      url: LOGO_SQUARE,
      width: 1000,
      height: 1000,
    },
  })
}

export const websiteNode = (origin: string, locale: 'es' | 'en') => {
  const home = locale === 'es' ? 'https://www.musicmundial.com/es/' : 'https://www.musicmundial.com/'
  return {
    '@type': 'WebSite',
    '@id': websiteId(locale),
    url: home,
    name: SITE_NAME,
    publisher: { '@id': ORG_ID },
    inLanguage: languageOf(locale),
    potentialAction: {
      '@type': 'SearchAction',
      target: `${home}?s={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  }
}

const toHttpsUrl = (raw?: string) => {
  const value = String(raw || '').trim()
  if (!value) return ''
  return /^http:\/\//i.test(value) ? value.replace(/^http:\/\//i, 'https://') : value
}

const isOrganizationAuthor = (name?: string, authorUrl?: string) => {
  const clean = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  if (
    clean === 'music mundial' ||
    clean === 'musicmundial' ||
    clean === 'redacción music mundial' ||
    clean === 'redaccion music mundial' ||
    clean === 'music mundial staff'
  ) {
    return true
  }
  const slug = String(authorUrl || '').toLowerCase()
  return /\/author\/music-?mundial\/?$/.test(slug)
}

export const buildNewsArticleGraph = (input: NewsSchemaInput) => {
  const origin = toHttpsUrl(input.origin).replace(/\/$/, '')
  const url = toHttpsUrl(input.url).replace(/\/$/, '') || origin
  const lang = languageOf(input.locale)
  const year = Number(String(input.published || '').slice(0, 4)) || new Date().getFullYear()
  const pageId = `${url}/#webpage`
  const snippetId = `${url}/#richSnippet`
  const crumbId = `${url}/#breadcrumb`
  const home = siteHome(origin, input.locale).replace(/\/$/, '') || origin
  const authorUrl = input.authorUrl
    ? toHttpsUrl(/^https?:\/\//i.test(input.authorUrl) ? input.authorUrl : `${origin}${input.authorUrl}`)
    : ''
  const authorImage = toHttpsUrl(input.authorImage)
  const authorId = authorUrl || `${url}/#author`
  const authorIsOrg = isOrganizationAuthor(input.author, authorUrl)
  const keywords = (input.keywords || []).map((item) => String(item || '').trim()).filter(Boolean)
  const sections = (input.sections || []).map((item) => String(item || '').trim()).filter(Boolean)
  const imageId = toHttpsUrl(input.image)
  const articleLang = articleLanguage(input.locale)
  const imageCaption = input.imageCaption || input.title
  const videos = [...new Set((input.videos || []).map((id) => String(id || '').trim()).filter(Boolean))]
  const authorSameAs = cleanUrlList(input.authorSameAs)
  const citations = cleanUrlList(input.citations)
  const authorDescription = String(input.authorDescription || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
  const authorJobTitle =
    String(input.authorJobTitle || '').trim().slice(0, 120) ||
    (input.locale === 'es' ? 'Redactor' : 'Author')
  const orgSameAs = cleanUrlList(input.organizationSameAs)

  const person =
    input.author && !authorIsOrg
      ? compact({
          '@type': 'Person',
          '@id': authorId,
          name: input.author,
          url: authorUrl || undefined,
          image: authorImage
            ? {
                '@type': 'ImageObject',
                '@id': authorImage,
                url: authorImage,
                caption: input.author,
              }
            : undefined,
          description: authorDescription || undefined,
          jobTitle: authorJobTitle || undefined,
          sameAs: authorSameAs.length ? authorSameAs : undefined,
          inLanguage: lang,
          worksFor: { '@id': ORG_ID },
        })
      : null

  const crumbs = [
    {
      '@type': 'ListItem',
      position: 1,
      name: input.locale === 'es' ? 'Inicio' : 'Home',
      item: home,
    },
  ]
  if (input.categoryName && input.categoryUrl) {
    crumbs.push({
      '@type': 'ListItem',
      position: 2,
      name: input.categoryName,
      item: input.categoryUrl,
    })
  }
  crumbs.push({
    '@type': 'ListItem',
    position: crumbs.length + 1,
    name: input.title,
    item: url,
  })

  const videoNodes = videos.map((id) =>
    compact({
      '@type': 'VideoObject',
      '@id': `${url}/#video-${id}`,
      name: input.title,
      description: input.description,
      thumbnailUrl: imageId,
      uploadDate: input.published || undefined,
      embedUrl: `https://www.youtube.com/embed/${id}`,
      contentUrl: `https://www.youtube.com/watch?v=${id}`,
      isFamilyFriendly: true,
      publisher: { '@id': ORG_ID },
      inLanguage: articleLang,
      isPartOf: { '@id': pageId },
      mainEntityOfPage: { '@id': url },
    }),
  )

  return {
    '@context': 'https://schema.org',
    '@graph': [
      compact({
        '@type': 'NewsArticle',
        '@id': snippetId,
        headline: input.title,
        name: input.title,
        description: input.description,
        image: imageId
          ? {
              '@type': 'ImageObject',
              url: imageId,
              width: 1600,
              height: 900,
              caption: imageCaption,
            }
          : undefined,
        datePublished: input.published || undefined,
        dateModified: input.modified || input.published || undefined,
        keywords: keywords.length ? keywords.join(', ') : undefined,
        articleSection: input.categoryName || (sections.length ? sections[0] : undefined),
        author: authorIsOrg
          ? { '@id': ORG_ID }
          : person
            ? { '@id': authorId }
            : undefined,
        video: videoNodes.length ? videoNodes.map((item) => ({ '@id': item['@id'] })) : undefined,
        publisher: { '@id': ORG_ID },
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': url,
        },
        isAccessibleForFree: true,
        inLanguage: articleLang,
        copyrightYear: year,
        copyrightHolder: { '@id': ORG_ID },
        citation: citations.length ? citations : undefined,
        url,
        isPartOf: { '@id': pageId },
        thumbnailUrl: imageId,
      }),
      person,
      organizationNode(origin, input.locale, orgSameAs.length ? orgSameAs : undefined),
      {
        '@type': 'WebPage',
        '@id': pageId,
        url,
        name: input.title,
        datePublished: input.published || undefined,
        dateModified: input.modified || input.published || undefined,
        isPartOf: { '@id': websiteId(input.locale) },
        primaryImageOfPage: { '@id': imageId },
        inLanguage: lang,
        breadcrumb: { '@id': crumbId },
      },
      websiteNode(origin, input.locale),
      {
        '@type': 'ImageObject',
        '@id': imageId,
        url: imageId,
        contentUrl: imageId,
        width: 1600,
        height: 900,
        caption: imageCaption,
        inLanguage: lang,
      },
      {
        '@type': 'BreadcrumbList',
        '@id': crumbId,
        itemListElement: crumbs,
      },
      ...videoNodes,
    ].filter(Boolean),
  }
}

export const buildAuthorProfileGraph = (input: {
  locale: 'es' | 'en'
  origin: string
  url: string
  name: string
  description: string
  image?: string
  sameAs?: string[]
  jobTitle?: string
  organizationSameAs?: string[]
}) => {
  const origin = toHttpsUrl(input.origin).replace(/\/$/, '')
  const url = toHttpsUrl(input.url).replace(/\/$/, '') || origin
  const image = toHttpsUrl(input.image)
  const lang = languageOf(input.locale)
  const authorIsOrg = isOrganizationAuthor(input.name, url)
  const personId = `${url}/#person`
  const pageId = `${url}/#webpage`
  const crumbId = `${url}/#breadcrumb`
  const home = siteHome(origin, input.locale)
  const sameAs = cleanUrlList(input.sameAs)
  const jobTitle =
    String(input.jobTitle || '').trim().slice(0, 120) ||
    (input.locale === 'es' ? 'Redactor' : 'Author')
  const description = String(input.description || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
  const orgSameAs = cleanUrlList(input.organizationSameAs)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationNode(origin, input.locale, orgSameAs.length ? orgSameAs : undefined),
      compact({
        '@type': 'ProfilePage',
        '@id': pageId,
        url,
        name: `${input.name}, Author at ${SITE_NAME}`,
        description: description || undefined,
        inLanguage: lang,
        isPartOf: { '@id': websiteId(input.locale) },
        about: { '@id': authorIsOrg ? ORG_ID : personId },
        primaryImageOfPage: image ? { '@id': image } : undefined,
        breadcrumb: { '@id': crumbId },
      }),
      authorIsOrg
        ? null
        : compact({
            '@type': 'Person',
            '@id': personId,
            name: input.name,
            url,
            image: image || undefined,
            description: description || undefined,
            sameAs: sameAs.length ? sameAs : undefined,
            jobTitle: jobTitle || undefined,
            worksFor: { '@id': ORG_ID },
          }),
      {
        '@type': 'BreadcrumbList',
        '@id': crumbId,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: home },
          { '@type': 'ListItem', position: 2, name: input.name, item: url },
        ],
      },
    ].filter(Boolean),
  }
}
