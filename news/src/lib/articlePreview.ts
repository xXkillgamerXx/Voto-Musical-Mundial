export type ArticlePreview = {
  slug: string
  locale: 'es' | 'en'
  title: string
  coverUrl?: string
  category?: string
  href?: string
}

let current: ArticlePreview | null = null

export const rememberArticlePreview = (preview: ArticlePreview) => {
  current = preview
}

export const takeArticlePreview = (slug: string, locale: 'es' | 'en') => {
  if (!current || current.slug !== slug || current.locale !== locale) return null
  const preview = current
  current = null
  return preview
}
