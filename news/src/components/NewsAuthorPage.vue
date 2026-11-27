<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { getNewsAuthor, getNewsPopular } from '../../../src/services/api/newsApi'
import { t } from '../lib/copy'
import { withLocale } from '../lib/locale'
import { coverErrorFallback, coverOf, formatNewsDate, type NewsCard } from '../lib/news'
import { applyNewsSeo } from '../lib/seo'
import { markNewsSpaReady } from '../lib/ssrHandoff'

const props = defineProps<{ slug: string; locale?: string }>()
const loc = computed(() => (props.locale === 'es' ? 'es' : 'en'))
const homeHref = computed(() => withLocale('/', loc.value))
const loading = ref(true)
const error = ref('')
const page = ref(1)
const total = ref(0)
const items = ref<NewsCard[]>([])
const popular = ref<NewsCard[]>([])
const popularLoading = ref(true)
type AuthorSocials = {
  x?: string
  instagram?: string
  tiktok?: string
  youtube?: string
  facebook?: string
  linkedin?: string
}

const author = ref<{
  name: string
  slug: string
  href?: string
  bio?: string
  photoUrl?: string
  website?: string
  socials?: AuthorSocials
  postCount?: number
} | null>(null)

const socialLinks = computed(() => {
  const s = author.value?.socials || {}
  const list: Array<{ key: string; label: string; href: string }> = []
  if (s.x) list.push({ key: 'x', label: 'X', href: s.x })
  if (s.instagram) list.push({ key: 'instagram', label: 'Instagram', href: s.instagram })
  if (s.tiktok) list.push({ key: 'tiktok', label: 'TikTok', href: s.tiktok })
  if (s.youtube) list.push({ key: 'youtube', label: 'YouTube', href: s.youtube })
  if (s.facebook) list.push({ key: 'facebook', label: 'Facebook', href: s.facebook })
  if (s.linkedin) list.push({ key: 'linkedin', label: 'LinkedIn', href: s.linkedin })
  if (author.value?.website && /^https?:\/\//i.test(author.value.website)) {
    list.push({ key: 'web', label: 'Web', href: author.value.website })
  }
  return list
})

const countLabel = computed(() => {
  const n = Number(author.value?.postCount || total.value || 0)
  return `${n.toLocaleString(loc.value === 'en' ? 'en' : 'es')} ${t(loc.value, 'authorStories')}`
})
const initial = computed(() => (author.value?.name || 'A').trim().charAt(0).toUpperCase() || 'A')

async function load(reset = true) {
  if (reset) {
    page.value = 1
    items.value = []
    popular.value = []
    popularLoading.value = true
    author.value = null
  }
  loading.value = true
  error.value = ''
  const popularPromise = reset
    ? getNewsPopular({ limit: 5, locale: loc.value }).catch(() => ({ items: [] }))
    : Promise.resolve(null)
  try {
    const payload = await getNewsAuthor(props.slug, { page: page.value, limit: 18, locale: loc.value })
    author.value = {
      name: payload.name,
      slug: payload.slug,
      href: payload.href,
      bio: payload.bio,
      photoUrl: payload.photoUrl,
      website: payload.website,
      socials: payload.socials || {},
      postCount: payload.postCount || payload.total,
    }
    total.value = payload.total || 0
    items.value = reset ? payload.items || [] : [...items.value, ...(payload.items || [])]
    if (reset) {
      applyNewsSeo({
        type: 'profile',
        locale: loc.value,
        title: `${author.value.name}, ${t(loc.value, 'authorAt')}`,
        description:
          author.value.bio ||
          (loc.value === 'es'
            ? `${author.value.name} escribe en Music Mundial.`
            : `${author.value.name} writes for Music Mundial.`),
        path: author.value.href || withLocale(`/author/${props.slug}`, loc.value),
        image: author.value.photoUrl || coverOf(items.value[0], '/images/jungkook-hero.jpg', 'full'),
        imageAlt: author.value.name,
        author: author.value.name,
        authorUrl: author.value.href,
        authorImage: author.value.photoUrl,
        authorSameAs: socialLinks.value.map((item) => item.href),
        hreflangEn: withLocale(`/author/${props.slug}`, 'en'),
        hreflangEs: withLocale(`/author/${props.slug}`, 'es'),
      })
    }
  } catch {
    error.value = t(loc.value, 'authorMissing')
  } finally {
    loading.value = false
  }
  if (reset) {
    await nextTick()
    markNewsSpaReady()
  }
  const feed = await popularPromise
  if (feed) {
    popular.value = feed.items || []
    popularLoading.value = false
  }
}

function loadMore() {
  page.value += 1
  load(false)
}

onMounted(() => load(true))
watch(() => [props.slug, props.locale], () => load(true))
</script>

<template>
  <main class="category-page author-page">
    <section class="category-hero category-hero-light">
      <div class="container">
        <nav class="crumbs" aria-label="breadcrumb">
          <a :href="homeHref">Music Mundial</a>
          <span class="crumbs-sep" aria-hidden="true">›</span>
          <span class="crumbs-now">{{ author?.name || t(loc, 'authorCrumb') }}</span>
        </nav>
        <div v-if="loading && !author" class="author-hero">
          <span class="author-hero-photo skel"></span>
          <div>
            <div class="skel skel-chip"></div>
            <div class="skel skel-title"></div>
            <div class="skel skel-line"></div>
          </div>
        </div>
        <div v-else-if="author" class="author-hero">
          <img v-if="author.photoUrl" class="author-hero-photo" :src="author.photoUrl" :alt="author.name" />
          <span v-else class="author-hero-photo ph">{{ initial }}</span>
          <div>
            <div class="cats-eyebrow">{{ t(loc, 'authorCrumb') }}</div>
            <h1>{{ author.name }}</h1>
            <p v-if="author.bio" class="author-hero-bio">{{ author.bio }}</p>
            <div class="author-hero-meta">
              <p class="author-hero-count">{{ countLabel }}</p>
              <div v-if="socialLinks.length" class="author-socials" aria-label="Redes sociales">
                <a
                  v-for="item in socialLinks"
                  :key="item.key"
                  :href="item.href"
                  class="author-social-pill"
                  target="_blank"
                  rel="noopener noreferrer me"
                >
                  <svg v-if="item.key === 'x'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                  <svg v-else-if="item.key === 'instagram'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zm0 10.162a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>
                  <svg v-else-if="item.key === 'tiktok'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.3 0 .59.04.88.13V9.4a6.34 6.34 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg>
                  <svg v-else-if="item.key === 'youtube'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
                  <svg v-else-if="item.key === 'facebook'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M22.675 0H1.325C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24h-1.918c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z"/></svg>
                  <svg v-else-if="item.key === 'linkedin'" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>
                  <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14a8.18 8.18 0 0 1 0-4h3.38a16.52 16.52 0 0 0-.14 2c0 .68.05 1.35.14 2zm.81 2h2.95a15.65 15.65 0 0 0 1.38 3.56A8.03 8.03 0 0 1 5.07 16zm2.95-8H5.07a8.03 8.03 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.02 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 0 1-.16-2c0-.68.06-1.35.16-2h4.68a14.7 14.7 0 0 1 .16 2c0 .68-.06 1.35-.16 2zm.26 5.56A15.65 15.65 0 0 0 15.98 16h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14c.09-.65.14-1.32.14-2s-.05-1.35-.14-2h3.38a8.18 8.18 0 0 1 0 4z"/></svg>
                  <span>{{ item.label }}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="article-status">{{ error }} <a :href="homeHref">{{ t(loc, 'backHome') }}</a></p>
      </div>
    </section>
    <div class="container article-layout category-body">
      <div class="article-wrap">
        <div class="pop-mag category-grid">
          <a v-for="item in items" :key="item.id" class="pop-card" :href="item.href">
            <div class="photo">
              <img :src="coverOf(item, '/images/jungkook-hero.jpg', 'card')" :alt="item.title" loading="lazy" decoding="async" @error="coverErrorFallback" />
              <div class="tag-row"><span class="category">{{ item.category }}</span></div>
            </div>
            <h3>{{ item.title }}</h3>
            <time>{{ formatNewsDate(item.publishedAt, loc) }}</time>
          </a>
          <div v-for="n in loading && !items.length ? 6 : 0" :key="'skel-' + n" class="pop-card pop-card-skel">
            <div class="photo skel"></div>
            <span class="skel skel-line"></span>
            <span class="skel skel-meta"></span>
          </div>
        </div>
        <div v-if="loading && items.length" class="article-loader category-more-load" aria-live="polite">
          <p class="article-loader-copy">{{ t(loc, 'authorLoading') }}</p>
        </div>
        <div v-else-if="!loading && items.length < total" class="category-more-row">
          <button class="category-more" type="button" @click="loadMore">{{ t(loc, 'loadMore') }}</button>
        </div>
      </div>
      <aside v-if="popular.length || popularLoading" class="most-read">
        <div class="cats-eyebrow">{{ t(loc, 'mostRead') }}</div>
        <a v-for="(item, index) in popular" :key="item.id" class="most-read-card" :href="item.href">
          <div class="most-read-photo">
            <img :src="coverOf(item, '/images/jungkook-hero.jpg', 'card')" :alt="item.title" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <span class="most-read-num">{{ String(index + 1).padStart(2, '0') }}</span>
          </div>
          <h3>{{ item.title }}</h3>
        </a>
      </aside>
    </div>
  </main>
</template>
