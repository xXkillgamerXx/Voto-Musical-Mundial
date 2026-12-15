<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import CookieConsentBanner from '../../src/components/CookieConsentBanner.vue'
import CatsCard from './components/CatsCard.vue'
import NavIcon from './components/NavIcon.vue'
const NewsArticle = defineAsyncComponent(() => import('./components/NewsArticle.vue'))
import { FORUM_BOARDS, forumCover } from './lib/forum'
import { handoffWhenImageReady, hasSsrShell, markNewsSpaReady, startSsrHandoff } from './lib/ssrHandoff'

const AuthDialog = defineAsyncComponent(() => import('./components/AuthDialog.vue'))
const NewsAdminPage = defineAsyncComponent(() => import('./components/NewsAdminPage.vue'))
const NewsAuthorPage = defineAsyncComponent(() => import('./components/NewsAuthorPage.vue'))
const NewsCategoriesPage = defineAsyncComponent(() => import('./components/NewsCategoriesPage.vue'))
const NewsCategoryPage = defineAsyncComponent(() => import('./components/NewsCategoryPage.vue'))
const NewsChartsPage = defineAsyncComponent(() => import('./components/NewsChartsPage.vue'))
const NewsTagPage = defineAsyncComponent(() => import('./components/NewsTagPage.vue'))
const NewsForumPage = defineAsyncComponent(() => import('./components/NewsForumPage.vue'))
const NewsProfilePage = defineAsyncComponent(() => import('./components/NewsProfilePage.vue'))
const NewsStaticPage = defineAsyncComponent(() => import('./components/NewsStaticPage.vue'))
import { getNewsHome, getNewsPosts, prefetchNewsPost } from '../../src/services/api/newsApi'
import { rememberArticlePreview } from './lib/articlePreview'
import { t, type CopyKey } from './lib/copy'
import {
  categoryHref,
  coverErrorFallback,
  coverOf,
  uploadSrcSet,
  FORUM_ENABLED,
  formatNewsDate,
  isForumPath,
  parseNewsPage,
  toCategoryCard,
  type NewsCard,
  type NewsImageSize,
  type NewsPage,
} from './lib/news'
import { ensureLocalePath, localeFromPath, swapLocalePath, voteHref, withLocale, withPageCacheBuster, type SiteLocale } from './lib/locale'
import { trackCurrentPage } from './lib/analytics'
import { reportMissionPageVisit, showMissionNotice } from './lib/missionVisit'
const loadPush = () => import('../../src/services/firebasePush')
import { applyHomeSeo, applyPrivateSeo } from './lib/seo'
import { newsRouteState } from './lib/route-state'
import { getTheme, toggleTheme as flipTheme, type SiteTheme } from './lib/theme'
import { readLocalCache, removeLocalCache, useDelayedLoading, writeLocalCache } from './lib/smartLoader'
import { getCurrentApiAuth, getMe, logout } from '../../src/services/api/authApi'
import { isSiteAdminPath, isStoredAdminUser, setAdminAdsSuppressed } from '../../src/utils/suppressPageAds'
import { onStoredAuthChange } from '../../src/services/api/client'
import { getNotifications } from '../../src/services/api/notificationsApi'
import {
  getNotificationBody,
  getNotificationTitle,
  shouldDisplayNotification,
} from '../../src/utils/notificationDisplay'
import { storyTags, type Story } from './data/home'

const menuOpen = ref(false)
const noticesOpen = ref(false)
const pushSupported = ref(false)
const pushEnabled = ref(false)
const pushBusy = ref(false)
const pushFeedback = ref('')
const searchOpen = ref(false)
const searchQuery = ref('')
const searchHits = ref<NewsCard[]>([])
const searchLoading = ref(false)
const searchInput = ref<HTMLInputElement | null>(null)
const navSearchInput = ref<HTMLInputElement | null>(null)
let searchTimer: ReturnType<typeof setTimeout> | null = null
let analyticsTimer: ReturnType<typeof setTimeout> | null = null
const slide = ref(0)
const slideMoved = ref(false)
const catPage = ref(0)
const catSize = ref(4)
const newsPage = ref<NewsPage>(parseNewsPage())
const homeReady = ref(false)
const homeFeedLocale = ref<SiteLocale | null>(null)
const enEmpty = ref(false)
let homeRequest = 0
const HOME_CACHE_TTL_MS = 15 * 60 * 1000
const homeCacheKey = (locale: SiteLocale) => `mm_news_home_v1:${locale}`
const emptyStory = (): Story => ({ category: '', title: '', image: '/images/teach-you.jpg', alt: '', meta: '' })

const siteLocale = computed(() => newsPage.value.locale || localeFromPath())
const theme = ref<SiteTheme>(getTheme())

function setSiteTheme(event: MouseEvent) {
  flipTheme()
  theme.value = getTheme()
  const btn = event.currentTarget as HTMLElement
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  btn.classList.remove('is-flipping')
  void btn.offsetWidth
  btn.classList.add('is-flipping')
  window.setTimeout(() => btn.classList.remove('is-flipping'), 560)
}

function txt(key: CopyKey) {
  return t(siteLocale.value, key)
}

function loc(path: string) {
  return withLocale(path, siteLocale.value)
}

function profileHref() {
  return loc(siteLocale.value === 'en' ? '/profile' : '/perfil')
}

function profileEditHref() {
  return loc(siteLocale.value === 'en' ? '/profile/edit' : '/perfil/editar')
}

function adminHref() {
  return loc('/admin')
}

function postHref(item?: { href?: string } | null, fallback = '/') {
  const href = item?.href || fallback
  const first = href.split('/').filter(Boolean)[0]
  if (first === 'es' || first === 'en') return href
  return withLocale(href, siteLocale.value)
}

function setLocale(next: SiteLocale) {
  if (next === siteLocale.value && newsPage.value.name === 'home') return
  closeMenu()
  closePops()
  searchHits.value = []
  searchQuery.value = ''
  if (newsPage.value.locale !== next) {
    enEmpty.value = false
    if (!hydrateHomeFromCache(next)) {
      homeReady.value = false
      clearHomeFeed()
    }
  }
  let path = next === 'en' ? '/' : '/es'
  if (newsPage.value.name === 'article') {
    const alt = newsRouteState.alternateHref
    path = alt ? `${alt}${window.location.search}${window.location.hash}` : swapLocalePath(next)
  } else if (newsPage.value.name !== 'home') {
    path = swapLocalePath(next)
  }
  window.history.pushState({}, '', path)
  syncNewsPage()
}

function onNewsClick(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest?.('a')
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
  const href = link.getAttribute('href') || ''
  if (!href || href.includes('#') || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:')) return
  if (href.startsWith('/vote') || href.startsWith('/api')) return
  event.preventDefault()
  const url = new URL(href, window.location.origin)
  const first = url.pathname.split('/').filter(Boolean)[0]
  const path = first === 'es' || first === 'en' ? url.pathname : withLocale(url.pathname, siteLocale.value)
  if (isSiteAdminPath(path) || isStoredAdminUser()) setAdminAdsSuppressed(true)
  const opened = parseNewsPage(path)
  if (opened.name === 'article') {
    const heading = link.querySelector('h1,h2,h3,h4')
    const title = (heading?.textContent || '').replace(/\s+/g, ' ').trim()
    const image = link.querySelector('img')?.getAttribute('src') || ''
    const category = (link.querySelector('.category, .chip')?.textContent || '').replace(/\s+/g, ' ').trim()
    if (title) {
      rememberArticlePreview({
        slug: opened.slug,
        locale: opened.locale,
        title,
        coverUrl: image,
        category,
        href: path,
      })
    }
    prefetchNewsPost(opened.slug, opened.locale)
  }
  const next = withPageCacheBuster(`${path}${url.search}`)
  closeMenu()
  if (`${window.location.pathname}${window.location.search}` === next) return
  window.history.pushState({}, '', next)
  syncNewsPage()
}

function closePops() {
  noticesOpen.value = false
  accountOpen.value = false
  searchOpen.value = false
}

function onDocumentClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target?.closest('.icon-pop')) closePops()
  onNewsClick(event)
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closePops()
}

function asStory(post: NewsCard, fallbackImage: string, size: NewsImageSize = 'card'): Story {
  const tags = (post.categories?.map((item) => item.name).filter(Boolean) || [post.category]).slice(0, 4)
  return {
    category: post.category,
    title: post.title,
    image: coverOf(post, fallbackImage, size),
    alt: post.title,
    meta: formatNewsDate(post.publishedAt, siteLocale.value),
    lead: post.excerpt,
    href: post.href,
    tags,
  }
}

function clearHomeFeed() {
  slides.value = []
  homeCards.value = []
  trends.value = []
  entertainmentStories.value = []
  kpopFeatureStories.value = []
  kpopMoreStories.value = []
  moreStories.value = []
  screenLeadStory.value = emptyStory()
  screenSideStories.value = []
  popStories.value = []
  socialStories.value = []
  interviewStories.value = []
  categories.value = []
  homeFeedLocale.value = null
}

function applyHomeFeed(feed: Record<string, any> | null | undefined, locale: SiteLocale) {
  const fromFeed = locale
  enEmpty.value = locale === 'en' && !feed?.spotlight?.length
  slides.value = (feed?.spotlight || []).map((post: NewsCard) => ({
    tag: post.category,
    title: post.title,
    text: post.excerpt,
    date: formatNewsDate(post.publishedAt, fromFeed),
    image: coverOf(post, '/images/jungkook-hero.jpg', 'hero'),
    alt: post.title,
    href: post.href,
  }))
  if (slide.value >= slides.value.length) slide.value = 0
  homeCards.value = (feed?.cards || []).map((post: NewsCard) => ({
    tags: (post.categories?.map((item) => item.name).filter(Boolean).slice(0, 2).length
      ? post.categories.map((item) => item.name).slice(0, 2)
      : [post.category]),
    title: post.title,
    date: formatNewsDate(post.publishedAt, fromFeed),
    image: coverOf(post, '/images/jungkook-hero.jpg', 'card'),
    alt: post.title,
    href: post.href,
  }))
  trends.value = (feed?.trends || []).map((post: NewsCard) => ({
    tag: post.category,
    title: post.title,
    date: formatNewsDate(post.publishedAt, fromFeed),
    image: coverOf(post, '/images/jungkook-hero.jpg', 'thumb'),
    alt: post.title,
    href: post.href,
  }))
  entertainmentStories.value = (feed?.entertainment || []).slice(0, 4).map((post: NewsCard, index: number) =>
    asStory(post, '/images/stray-kids-grammy.jpg', index === 0 ? 'card' : 'square'),
  )
  kpopFeatureStories.value = (feed?.kpop || []).slice(0, 3).map((post: NewsCard) => asStory(post, '/images/jungkook-hero.jpg', 'card'))
  kpopMoreStories.value = (feed?.kpop || []).slice(3, 6).map((post: NewsCard) => asStory(post, '/images/jungkook-hero.jpg', 'thumb'))
  moreStories.value = (feed?.more || []).map((post: NewsCard) => asStory(post, '/images/katseye.jpg', 'card'))
  screenLeadStory.value = feed?.series?.[0]
    ? asStory(feed.series[0], '/images/teach-you.jpg', 'card')
    : { category: '', title: '', image: '/images/teach-you.jpg', alt: '', meta: '' }
  screenSideStories.value = (feed?.series || []).slice(1, 5).map((post: NewsCard) => asStory(post, '/images/screen-euphoria.jpg', 'thumb'))
  popStories.value = (feed?.pop || []).map((post: NewsCard) => asStory(post, '/images/taylor-swift.jpg', 'card'))
  socialStories.value = (feed?.social || []).map((post: NewsCard) => asStory(post, '/images/katseye.jpg', 'thumb'))
  interviewStories.value = (feed?.interviews || []).map((post: NewsCard) => asStory(post, '/images/rm-museo.webp', 'thumb'))
  categories.value = (feed?.categories || [])
    .filter((row: { slug?: string; postCount?: number }) => Number(row.postCount || 0) > 0)
    .sort((a: { nav?: boolean }, b: { nav?: boolean }) => Number(Boolean(b.nav)) - Number(Boolean(a.nav)))
    .slice(0, 12)
    .map((row: { slug: string; name: string; href?: string; coverUrl?: string | null; postCount?: number }, index: number) =>
      toCategoryCard(row, index, fromFeed),
    )
  homeFeedLocale.value = locale
}

const BOOT_FEED_TTL_MS = 5 * 60 * 1000
let bootFeedLocale: SiteLocale | null = null

function hydrateHomeFromBoot(locale: SiteLocale): boolean {
  const node = document.getElementById('news-home-feed')
  if (!node) return false
  node.remove()
  try {
    const boot = JSON.parse(node.textContent || '{}')
    const feed = boot?.feed
    if (boot?.locale !== locale || Date.now() - Number(boot?.at || 0) > BOOT_FEED_TTL_MS) return false
    if (!feed?.spotlight?.length && !feed?.cards?.length) return false
    applyHomeFeed(feed, locale)
    writeLocalCache(homeCacheKey(locale), feed)
    homeReady.value = true
    bootFeedLocale = locale
    return true
  } catch {
    return false
  }
}

function hydrateHomeFromCache(locale: SiteLocale): boolean {
  const cached = readLocalCache<Record<string, any>>(homeCacheKey(locale), HOME_CACHE_TTL_MS)
  if (!cached || (!cached.spotlight?.length && !cached.cards?.length)) return false
  applyHomeFeed(cached, locale)
  homeReady.value = true
  return true
}

async function loadHomeFeed(force = false) {
  if (newsPage.value.name !== 'home') return
  const locale = newsPage.value.locale
  if (bootFeedLocale === locale && homeFeedLocale.value === locale) {
    bootFeedLocale = null
    await nextTick()
    bindRise()
    return
  }
  bootFeedLocale = null
  if (!force && homeFeedLocale.value === locale && homeReady.value) return
  if (homeFeedLocale.value !== locale || (!slides.value.length && !homeCards.value.length)) {
    hydrateHomeFromCache(locale)
  }
  const request = ++homeRequest
  try {
    const feed = await getNewsHome(locale)
    if (request !== homeRequest || newsPage.value.locale !== locale) return
    applyHomeFeed(feed, locale)
    if (feed?.spotlight?.length || feed?.cards?.length) {
      writeLocalCache(homeCacheKey(locale), feed)
    }
  } catch {
    if (request !== homeRequest) return
    if (!slides.value.length && !homeCards.value.length) {
      clearHomeFeed()
      homeFeedLocale.value = locale
      enEmpty.value = locale === 'en'
    }
  } finally {
    if (request === homeRequest) {
      homeReady.value = true
      await nextTick()
      bindRise()
    }
  }
}

function scrollToTop() {
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  document.documentElement.scrollTop = 0
  document.body.scrollTop = 0
}

function queueAnalyticsHit() {
  if (analyticsTimer) window.clearTimeout(analyticsTimer)
  // Wait for page components to finish SEO/title updates, then hit GA if still needed.
  analyticsTimer = window.setTimeout(() => {
    analyticsTimer = null
    trackCurrentPage()
  }, 350)
}

function syncNewsPage(opts?: { keepScroll?: boolean }) {
  ensureLocalePath()
  if (!FORUM_ENABLED && isForumPath(window.location.pathname)) {
    window.history.replaceState(null, '', withLocale('/', localeFromPath(window.location.pathname)))
  }
  newsPage.value = parseNewsPage()
  document.documentElement.lang = newsPage.value.locale
  if (newsPage.value.name === 'admin') {
    applyPrivateSeo('Panel Music Mundial')
  } else if (newsPage.value.name === 'profile') {
    applyPrivateSeo(
      `${t(newsPage.value.locale, newsPage.value.edit ? 'profileEdit' : newsPage.value.username ? 'profilePublicTitle' : 'profileTitle')} — Music Mundial`,
    )
  } else if (!['article', 'category', 'tag', 'author', 'categories', 'forum', 'static'].includes(newsPage.value.name)) {
    applyHomeSeo(newsPage.value.locale)
  }
  if (!opts?.keepScroll) scrollToTop()
  if (newsPage.value.name === 'home') loadHomeFeed(true)
  applySearchFromUrl()
  queueAnalyticsHit()
  // Vote missions: report Music Mundial page views (token from ?vmm= or logged-in Vote session).
  if (newsPage.value.name !== 'admin') {
    reportMissionPageVisit()
  }
}

function ssrHeroSlide() {
  if (typeof document === 'undefined' || newsPage.value.name !== 'home') return null
  const img = document.querySelector<HTMLImageElement>('#news-ssr .photo img')
  const image = img?.getAttribute('src') || ''
  if (!img || !image) return null
  const card = img.closest('a')
  const title = card?.querySelector('h3')?.textContent?.trim() || img.alt || ''
  if (!title) return null
  return {
    tag: card?.querySelector('.category')?.textContent?.trim() || '',
    title,
    text: card?.querySelector('p')?.textContent?.trim() || '',
    date: card?.querySelector('time')?.textContent?.trim() || '',
    image,
    alt: img.alt || title,
    href: card?.getAttribute('href') || '/',
  }
}

const ssrHero = ssrHeroSlide()
const slides = ref<Array<{
  tag: string
  title: string
  text: string
  date: string
  image: string
  alt: string
  href?: string
}>>(ssrHero ? [ssrHero] : [])
const currentSlide = computed(() => slides.value[slide.value] || slides.value[0]!)
const categories = ref<Array<{ href: string; image: string; title: string; sub: string; icon: string; tone: string }>>([])

const catPages = computed(() => {
  const pages = []
  const list = categories.value
  for (let i = 0; i < list.length; i += catSize.value) pages.push(list.slice(i, i + catSize.value))
  return pages
})

const forumHomeCards = computed(() =>
  FORUM_BOARDS.map((board, index) => ({
    href: loc(`/forum/${board.slug}`),
    image: forumCover(board.slug, index),
    title: board.name[siteLocale.value === 'es' ? 'es' : 'en'],
    sub: txt('forumViewTopics'),
    icon: board.icon,
    tone: String((index % 4) + 1),
  })),
)

let slideTimer: ReturnType<typeof setInterval> | null = null
let catTimer: ReturnType<typeof setInterval> | null = null
let revealObserver: IntersectionObserver | null = null

function stopSlides() {
  if (slideTimer) clearInterval(slideTimer)
  slideTimer = null
}

function startSlides() {
  stopSlides()
  slideTimer = setInterval(() => stepSlide(1), 6500)
}

function stepSlide(direction: number, manual = false) {
  if (!slides.value.length) return
  slideMoved.value = true
  slide.value = (slide.value + direction + slides.value.length) % slides.value.length
  if (manual) startSlides()
}

function syncCatSize() {
  const width = window.innerWidth
  catSize.value = width <= 720 ? 1 : width <= 980 ? 2 : 4
  if (catPage.value >= catPages.value.length) catPage.value = 0
}

function stopCats() {
  if (catTimer) clearInterval(catTimer)
  catTimer = null
}

function startCats() {
  stopCats()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  catTimer = setInterval(() => stepCats(1), 5200)
}

function stepCats(direction: number, manual = false) {
  const total = catPages.value.length
  if (!total) return
  catPage.value = (catPage.value + direction + total) % total
  if (manual) startCats()
}

function bindRise() {
  const nodes = document.querySelectorAll('.rise:not(.shown)')
  if (!nodes.length) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !revealObserver) {
    nodes.forEach((el) => el.classList.add('shown'))
    return
  }
  nodes.forEach((el) => revealObserver?.observe(el))
  window.setTimeout(() => {
    document.querySelectorAll('.home .rise:not(.shown)').forEach((el) => el.classList.add('shown'))
  }, 250)
}

function onPopState() {
  markNewsSpaReady()
  syncNewsPage({ keepScroll: true })
}

function markHomeStale() {
  homeReady.value = false
  homeFeedLocale.value = null
  removeLocalCache(homeCacheKey('es'))
  removeLocalCache(homeCacheKey('en'))
}

function onGtagReady() {
  trackCurrentPage({ force: true })
}

onMounted(() => {
  const listing = newsPage.value.name === 'home' || newsPage.value.name === 'category' || newsPage.value.name === 'tag' || newsPage.value.name === 'charts'
  if (newsPage.value.name === 'article' || newsPage.value.name === 'author' || (listing && hasSsrShell())) startSsrHandoff()
  else markNewsSpaReady()
  if (newsPage.value.name === 'home' && homeReady.value) void nextTick(() => handoffWhenImageReady('.spotlight img'))
  startSlides()
  syncCatSize()
  startCats()
  syncNewsPage({ keepScroll: true })
  window.addEventListener('resize', syncCatSize)
  window.addEventListener('popstate', onPopState)
  document.addEventListener('click', onDocumentClick)
  window.addEventListener('keydown', onDocumentKeydown)
  window.addEventListener('nmm:news-home-stale', markHomeStale)
  window.addEventListener('mm-gtag-ready', onGtagReady)
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return
      entry.target.classList.add('shown')
      revealObserver?.unobserve(entry.target)
    })
  }, { threshold: 0.08 })
  bindRise()
})

watch(
  () => [newsPage.value.name, homeReady.value, homeFeedLocale.value] as const,
  async ([name, ready]) => {
    if (name === 'home' && ready) markNewsSpaReady()
    if (name !== 'home' || !ready) return
    await nextTick()
    bindRise()
  },
)
onUnmounted(() => {
  stopSlides()
  stopCats()
  if (analyticsTimer) window.clearTimeout(analyticsTimer)
  window.removeEventListener('resize', syncCatSize)
  window.removeEventListener('popstate', onPopState)
  document.removeEventListener('click', onDocumentClick)
  window.removeEventListener('keydown', onDocumentKeydown)
  window.removeEventListener('nmm:news-home-stale', markHomeStale)
  window.removeEventListener('mm-gtag-ready', onGtagReady)
  revealObserver?.disconnect()
})

const homeCards = ref<Array<{ tags: string[]; title: string; date: string; image: string; alt: string; href?: string }>>([])
const trends = ref<Array<{ tag: string; title: string; date: string; image: string; alt: string; href?: string }>>([])
const entertainmentStories = ref<Story[]>([])
const kpopFeatureStories = ref<Story[]>([])
const kpopMoreStories = ref<Story[]>([])
const moreStories = ref<Story[]>([])
const screenLeadStory = ref<Story>(emptyStory())
const screenSideStories = ref<Story[]>([])
const popStories = ref<Story[]>([])
const socialStories = ref<Story[]>([])
const interviewStories = ref<Story[]>([])

if (newsPage.value.name === 'home') {
  if (!hydrateHomeFromBoot(newsPage.value.locale)) hydrateHomeFromCache(newsPage.value.locale)
}
const homePending = computed(() => newsPage.value.name === 'home' && !homeReady.value && !slides.value.length && !homeCards.value.length)
const showHomeSkeleton = useDelayedLoading(homePending, 400)

const readBlocks = computed(() => [
  { title: txt('social'), icon: 'social', items: socialStories.value },
  { title: txt('interviews'), icon: 'mic', items: interviewStories.value },
])

function visible(_story: Story) {
  return true
}

const eqBars = Array.from({ length: 72 }, (_, i) => ({
  h: `${18 + Math.round((Math.sin(i * 0.45) + 1) * 25 + ((i * 17) % 28))}px`,
  d: `${0.7 + ((i * 13) % 18) / 10}s`,
  delay: `${-((i * 7) % 30) / 10}s`,
}))

const inbox = ref<Array<Record<string, any>>>([])

const notices = computed(() => inbox.value.filter(shouldDisplayNotification))
const unreadCount = computed(() => notices.value.filter((item) => !item.readAt).length)

function noticeTitle(item: Record<string, any>) {
  return getNotificationTitle(item) || getNotificationBody(item) || 'Notificación'
}

function noticeTime(item: Record<string, any>) {
  const value = item.createdAt || item.created_at
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('es', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function noticeHref(item: Record<string, any>) {
  const url = item?.payload?.url
  if (typeof url === 'string' && url.trim()) {
    return url.startsWith('/vote') ? voteHref(url, siteLocale.value) : url
  }
  return voteHref('/vote/notificaciones', siteLocale.value)
}

async function loadInbox() {
  if (!isSignedIn.value) {
    inbox.value = []
    noticesOpen.value = false
    return
  }
  try {
    inbox.value = await getNotifications(40)
  } catch {
    inbox.value = []
  }
}

async function syncPushState() {
  try {
    const { isPushSupported, getStoredPushToken } = await loadPush()
    pushSupported.value = await isPushSupported()
    pushEnabled.value =
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      Boolean(getStoredPushToken())
  } catch {
    pushSupported.value = false
  }
}

async function enableNewsPush() {
  if (pushBusy.value || !isSignedIn.value) return
  pushBusy.value = true
  pushFeedback.value = ''
  try {
    const { requestAndRegisterPushToken } = await loadPush()
    const result = await requestAndRegisterPushToken()
    if (result?.ok) {
      pushEnabled.value = true
      const updates = Array.isArray(result.missionUpdates) ? result.missionUpdates : []
      const hit = updates.find((u: { awarded?: boolean }) => u?.awarded) || updates[0]
      showMissionNotice(
        hit || {
          awarded: true,
          progress: 1,
          target: 1,
          rewardPoints: Number(result.pointsAwarded || 0),
        },
        { kind: 'notifications', force: true },
      )
      pushFeedback.value =
        siteLocale.value === 'en'
          ? Number(result.pointsAwarded || 0) > 0
            ? `Notifications enabled! +${result.pointsAwarded} pts`
            : 'Notifications enabled!'
          : Number(result.pointsAwarded || 0) > 0
            ? `¡Notificaciones activadas! +${result.pointsAwarded} pts`
            : '¡Notificaciones activadas!'
      void getMe().catch(() => null)
    } else if (result?.permission === 'denied') {
      pushFeedback.value =
        siteLocale.value === 'en'
          ? 'Notifications are blocked in your browser settings.'
          : 'Las notificaciones están bloqueadas en tu navegador.'
    } else {
      pushFeedback.value =
        siteLocale.value === 'en'
          ? 'Could not enable notifications right now.'
          : 'No se pudieron activar las notificaciones ahora.'
    }
  } catch {
    pushFeedback.value =
      siteLocale.value === 'en'
        ? 'Could not enable notifications right now.'
        : 'No se pudieron activar las notificaciones ahora.'
  } finally {
    pushBusy.value = false
  }
}

function toggleNotices() {
  noticesOpen.value = !noticesOpen.value
  accountOpen.value = false
  searchOpen.value = false
  closeMenu()
  if (noticesOpen.value) {
    loadInbox()
    void syncPushState()
  }
}

async function runSearch(query: string) {
  const q = query.trim()
  if (q.length < 2) {
    searchHits.value = []
    searchLoading.value = false
    return
  }
  searchLoading.value = true
  try {
    const payload = await getNewsPosts({ page: 1, limit: 8, q, locale: siteLocale.value })
    if (searchQuery.value.trim() !== q) return
    searchHits.value = payload.items || []
  } catch {
    if (searchQuery.value.trim() === q) searchHits.value = []
  } finally {
    if (searchQuery.value.trim() === q) searchLoading.value = false
  }
}

function applySearchFromUrl() {
  const q = new URLSearchParams(window.location.search).get('s') || ''
  if (q.trim().length < 2) return
  searchQuery.value = q.trim()
  searchOpen.value = true
}

const COMPACT_NAV_QUERY = '(max-width: 1280px)'
const isCompactNav = () => typeof window !== 'undefined' && window.matchMedia?.(COMPACT_NAV_QUERY).matches

function toggleSearch() {
  noticesOpen.value = false
  accountOpen.value = false
  // Phone / tablet: the magnifier opens the full menu with the search field focused.
  if (isCompactNav()) {
    searchOpen.value = false
    if (menuOpen.value) {
      closeMenu()
      return
    }
    menuOpen.value = true
    nextTick(() => navSearchInput.value?.focus())
    return
  }
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    nextTick(() => searchInput.value?.focus())
  } else {
    searchQuery.value = ''
    searchHits.value = []
  }
}

watch(searchQuery, (value) => {
  if (searchTimer) clearTimeout(searchTimer)
  const q = value.trim()
  if (q.length < 2) {
    searchHits.value = []
    searchLoading.value = false
    return
  }
  searchLoading.value = true
  searchTimer = setTimeout(() => runSearch(q), 280)
})

function closeMenu() {
  if (menuOpen.value) {
    searchQuery.value = ''
    searchHits.value = []
  }
  menuOpen.value = false
}

watch(menuOpen, (open) => {
  document.documentElement.classList.toggle('nav-locked', open)
})

type AuthUser = {
  username?: string
  displayName?: string
  email?: string
  photoUrl?: string
  photoURL?: string
  role?: string
} | null

const currentUser = ref<AuthUser>(null)
const authOpen = ref(false)
const authMounted = ref(false)
const authMode = ref<'login' | 'register'>('login')
const accountOpen = ref(false)
const avatarFailed = ref(false)
let stopAuthWatch: (() => void) | null = null

const ADMIN_ROLES = new Set(['admin', 'superadmin', 'owner'])
const STAFF_ROLES = new Set(['admin', 'superadmin', 'owner', 'author'])
const isSignedIn = computed(() => Boolean(currentUser.value))
const isAdmin = computed(() => ADMIN_ROLES.has(String(currentUser.value?.role || '').toLowerCase()) || isStoredAdminUser())
const isNewsStaff = computed(
  () => STAFF_ROLES.has(String(currentUser.value?.role || '').toLowerCase()) || isStoredAdminUser(),
)

watch(
  () => newsPage.value.name === 'admin' || isAdmin.value,
  (hide) => setAdminAdsSuppressed(hide, { restoreScript: !hide }),
  { immediate: true, flush: 'sync' },
)
const userInitial = computed(() => {
  const name = currentUser.value?.displayName || currentUser.value?.username || currentUser.value?.email || 'M'
  return String(name).trim().charAt(0).toUpperCase() || 'M'
})
const userLabel = computed(
  () => currentUser.value?.displayName || currentUser.value?.username || currentUser.value?.email || txt('account'),
)
const avatarSrc = computed(() => currentUser.value?.photoUrl || currentUser.value?.photoURL || '')

function openAuth(mode: 'login' | 'register') {
  authMode.value = mode
  authMounted.value = true
  authOpen.value = true
  accountOpen.value = false
  closeMenu()
}

function closeAuth() {
  authOpen.value = false
  const hash = window.location.hash.replace('#', '').toLowerCase()
  if (hash === 'login' || hash === 'iniciar-sesion' || hash === 'registro' || hash === 'register') {
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`)
  }
}

function openAuthFromHash() {
  const hash = window.location.hash.replace('#', '').toLowerCase()
  if (hash === 'login' || hash === 'iniciar-sesion' || hash === 'registro' || hash === 'register') {
    if (isSignedIn.value) {
      closeAuth()
      return
    }
    openAuth(hash === 'registro' || hash === 'register' ? 'register' : 'login')
  }
}

function toggleAccount() {
  accountOpen.value = !accountOpen.value
  noticesOpen.value = false
  searchOpen.value = false
  if (accountOpen.value) menuOpen.value = false
}

function handleLogout() {
  logout()
  accountOpen.value = false
  noticesOpen.value = false
  inbox.value = []
}

function syncAuth(authState = getCurrentApiAuth()) {
  const user = authState?.user && !authState.user.isAnonymous ? authState.user : null
  currentUser.value = user
  setAdminAdsSuppressed(newsPage.value.name === 'admin' || isAdmin.value || isStoredAdminUser(), {
    restoreScript: newsPage.value.name !== 'admin' && !isAdmin.value && !isStoredAdminUser(),
  })
  avatarFailed.value = false
  accountOpen.value = false
  if (!user) {
    inbox.value = []
    noticesOpen.value = false
    return
  }
  getMe()
    .then((fresh: AuthUser) => {
      if (fresh && currentUser.value) currentUser.value = { ...currentUser.value, ...fresh }
    })
    .catch(() => {})
  loadInbox()
}

onMounted(() => {
  syncAuth()
  stopAuthWatch = onStoredAuthChange(syncAuth)
  openAuthFromHash()
  window.addEventListener('hashchange', openAuthFromHash)
})

onUnmounted(() => {
  stopAuthWatch?.()
  window.removeEventListener('hashchange', openAuthFromHash)
})
</script>

<template>
  <NewsAdminPage
    v-if="newsPage.name === 'admin'"
    :section="newsPage.section"
    :post-id="newsPage.postId"
    :news-locale="newsPage.newsLocale"
  />
  <template v-else>
  <header class="site-header">
    <div class="container head-inner">
      <button
        class="round mobile-toggle"
        type="button"
        :aria-label="txt('menu')"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen; if (menuOpen) closePops()"
      >
        ☰
      </button>
      <a :href="loc('/')" class="brand" @click="closeMenu">
        <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
        <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
      </a>
      <nav id="nav" class="nav" :class="{ open: menuOpen, searching: searchQuery.trim().length >= 2 }">
        <div class="nav-mobile-head">
          <a :href="loc('/')" class="brand" @click="closeMenu">
            <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
            <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
          </a>
          <a v-if="isSignedIn" class="nav-mobile-avatar" :href="profileHref()" :aria-label="userLabel" @click="closeMenu">
            <img v-if="avatarSrc && !avatarFailed" :src="avatarSrc" alt="" referrerpolicy="no-referrer" @error="avatarFailed = true" />
            <span v-else>{{ userInitial }}</span>
          </a>
          <button class="nav-close" type="button" :aria-label="txt('close')" @click="closeMenu">
            <NavIcon name="close" />
          </button>
        </div>
        <div class="nav-toolbar">
          <label class="search-box">
            <NavIcon name="search" />
            <input
              ref="navSearchInput"
              v-model="searchQuery"
              type="search"
              enterkeyhint="search"
              :placeholder="txt('searchPlaceholder')"
              autocomplete="off"
            />
          </label>
          <p v-if="searchLoading" class="search-status">{{ txt('searching') }}</p>
          <p v-else-if="searchQuery.trim().length >= 2 && !searchHits.length" class="search-status">{{ txt('searchNone') }}</p>
          <a
            v-for="item in searchHits"
            :key="'nav-' + item.id"
            class="search-hit"
            :href="item.href"
            @click="closeMenu()"
          >
            <img :src="coverOf(item, '/images/jungkook-hero.jpg', 'thumb')" :alt="item.title" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <div>
              <small>{{ item.category }}</small>
              <h3>{{ item.title }}</h3>
            </div>
          </a>
          <div class="nav-toolbar-row">
            <div class="lang-switch" role="group" :aria-label="txt('lang')">
              <a :class="{ on: siteLocale === 'en' }" :href="swapLocalePath('en')" @click.prevent="setLocale('en')">EN</a>
              <a :class="{ on: siteLocale === 'es' }" :href="swapLocalePath('es')" @click.prevent="setLocale('es')">ES</a>
            </div>
            <button
              class="round theme-toggle"
              type="button"
              :title="theme === 'dark' ? txt('themeLight') : txt('themeDark')"
              :aria-label="theme === 'dark' ? txt('themeLight') : txt('themeDark')"
              @click="setSiteTheme"
            >
              <svg v-if="theme === 'dark'" class="icon-sun" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
              </svg>
              <svg v-else class="icon-moon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M16.2 13.2A6.2 6.2 0 0 1 11 5.2 6.4 6.4 0 1 0 18.8 15a6.2 6.2 0 0 1-2.6-1.8z" />
              </svg>
            </button>
          </div>
        </div>
        <div class="nav-links">
          <a class="nav-link" :class="{ active: newsPage.name === 'home' }" :href="loc('/')" @click="closeMenu">
            <NavIcon name="home" /><span class="nav-label">{{ txt('navHome') }}</span>
          </a>
          <a class="nav-link" :class="{ active: newsPage.name === 'charts' }" :href="loc('/charts/radio/')" @click="closeMenu">
            <NavIcon name="charts" /><span class="nav-label">{{ txt('navCharts') }}</span>
          </a>
          <a class="nav-link" :class="{ active: newsPage.name === 'category' && newsPage.slug === 'kpop' }" :href="loc('/kpop')" @click="closeMenu">
            <NavIcon name="crown" /><span class="nav-label">KPOP</span>
          </a>
          <a class="nav-link" :href="categoryHref(siteLocale, 'viral')" @click="closeMenu">
            <NavIcon name="entertainment" /><span class="nav-label">{{ txt('navEntertainment') }}</span>
          </a>
          <a class="nav-link" :href="categoryHref(siteLocale, 'celebridades')" @click="closeMenu">
            <NavIcon name="star" /><span class="nav-label">{{ txt('navPopular') }}</span>
          </a>
          <a class="nav-link" :href="loc('/series')" @click="closeMenu">
            <NavIcon name="series" /><span class="nav-label">{{ txt('navSeries') }}</span>
          </a>
          <a class="nav-link" :href="siteLocale === 'es' ? '/vote/?lang=es' : '/vote/?lang=en'" @click="closeMenu">
            <NavIcon name="vote" /><span class="nav-label">{{ txt('navVote') }}</span>
          </a>
          <a v-if="FORUM_ENABLED" class="nav-link" :class="{ active: newsPage.name === 'forum' }" :href="loc('/forum')" @click="closeMenu">
            <NavIcon name="forum" /><span class="nav-label">{{ txt('navForum') }}</span>
          </a>
          <template v-if="!isSignedIn">
            <button class="nav-auth nav-auth-solid nav-account" type="button" @click="openAuth('login')">{{ txt('navLogin') }}</button>
            <button class="nav-auth nav-account" type="button" @click="openAuth('register')">{{ txt('navRegister') }}</button>
          </template>
          <template v-else>
            <a class="nav-link nav-account" :href="profileHref()" @click="closeMenu">
              <NavIcon name="user" /><span class="nav-label">{{ txt('navProfile') }}</span>
            </a>
            <a class="nav-link nav-account" :href="profileEditHref()" @click="closeMenu">
              <NavIcon name="settings" /><span class="nav-label">{{ txt('navSettings') }}</span>
            </a>
            <a v-if="isNewsStaff" class="nav-link nav-account" :href="adminHref()" @click="closeMenu">
              <NavIcon name="shield" /><span class="nav-label">{{ txt('navAdmin') }}</span>
            </a>
            <button class="nav-logout" type="button" @click="handleLogout">
              <NavIcon name="logout" /><span class="nav-label">{{ txt('navLogout') }}</span>
            </button>
          </template>
        </div>
      </nav>
      <div class="actions">
        <div class="lang-switch" role="group" :aria-label="txt('lang')">
          <a :class="{ on: siteLocale === 'en' }" :href="swapLocalePath('en')" @click.prevent="setLocale('en')">EN</a>
          <a :class="{ on: siteLocale === 'es' }" :href="swapLocalePath('es')" @click.prevent="setLocale('es')">ES</a>
        </div>
        <button
          class="round theme-toggle"
          type="button"
          :title="theme === 'dark' ? txt('themeLight') : txt('themeDark')"
          :aria-label="theme === 'dark' ? txt('themeLight') : txt('themeDark')"
          @click="setSiteTheme"
        >
          <svg v-if="theme === 'dark'" class="icon-sun" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
          </svg>
          <svg v-else class="icon-moon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16.2 13.2A6.2 6.2 0 0 1 11 5.2 6.4 6.4 0 1 0 18.8 15a6.2 6.2 0 0 1-2.6-1.8z" />
          </svg>
        </button>
        <div class="icon-pop search-slot">
          <button
            class="round"
            type="button"
            :aria-label="txt('search')"
            :aria-expanded="searchOpen"
            @click="toggleSearch"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16.2 16.2 21 21" />
            </svg>
          </button>
          <div v-if="searchOpen" class="pop-panel search-pop">
            <label class="search-box">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16.2 16.2 21 21" />
              </svg>
              <input
                ref="searchInput"
                v-model="searchQuery"
                type="search"
                :placeholder="txt('searchPlaceholder')"
                autocomplete="off"
              />
            </label>
            <p v-if="searchLoading" class="search-status">{{ txt('searching') }}</p>
            <p v-else-if="searchQuery.trim().length < 2" class="search-status is-hint">{{ txt('searchEmpty') }}</p>
            <p v-else-if="!searchHits.length" class="search-status">{{ txt('searchNone') }}</p>
            <a
              v-for="item in searchHits.slice(0, 6)"
              :key="item.id"
              class="search-hit"
              :href="item.href"
              @click="searchOpen = false"
            >
              <img :src="coverOf(item, '/images/jungkook-hero.jpg', 'thumb')" :alt="item.title" loading="lazy" decoding="async" @error="coverErrorFallback" />
              <div>
                <small>{{ item.category }}</small>
                <h3>{{ item.title }}</h3>
              </div>
            </a>
          </div>
        </div>
        <div v-if="isSignedIn" class="icon-pop notices-slot">
          <button
            class="round"
            type="button"
            :aria-label="txt('notices')"
            :aria-expanded="noticesOpen"
            @click="toggleNotices"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9" />
              <path d="M10 20a2 2 0 0 0 4 0" />
            </svg>
            <span v-if="unreadCount" class="badge">{{ unreadCount }}</span>
          </button>
          <div v-if="noticesOpen" class="pop-panel notices-pop">
            <div class="notice-head">
              <strong>{{ txt('notices') }}</strong>
              <a :href="voteHref('/vote/notificaciones', siteLocale)" @click="noticesOpen = false">{{ txt('seeMore') }}</a>
            </div>
            <div v-if="pushSupported && !pushEnabled" class="notice-push-cta">
              <p>
                {{
                  siteLocale === 'en'
                    ? 'Enable alerts for breaking news & earn Vote points.'
                    : 'Activa alertas de noticias y gana puntos para votar.'
                }}
              </p>
              <button type="button" :disabled="pushBusy" @click="enableNewsPush">
                {{
                  pushBusy
                    ? siteLocale === 'en'
                      ? 'Enabling…'
                      : 'Activando…'
                    : siteLocale === 'en'
                      ? 'Enable notifications'
                      : 'Activar notificaciones'
                }}
              </button>
              <small v-if="pushFeedback">{{ pushFeedback }}</small>
            </div>
            <p v-else-if="pushFeedback" class="notice-push-ok">{{ pushFeedback }}</p>
            <a
              v-for="item in notices.slice(0, 4)"
              :key="item.id"
              class="notice-row notice-row-text"
              :href="noticeHref(item)"
              @click="noticesOpen = false"
            >
              <div>
                <h3>{{ noticeTitle(item) }}</h3>
                <time>{{ noticeTime(item) }}</time>
              </div>
            </a>
            <p v-if="!notices.length" class="notice-empty">
              {{ siteLocale === 'en' ? 'No notifications yet.' : 'Todavía no tienes notificaciones.' }}
            </p>
          </div>
        </div>
        <div v-if="!isSignedIn" class="auth-links">
          <button
            class="auth-guest-chip"
            type="button"
            :aria-label="txt('navLogin')"
            @click="openAuth('login')"
          >
            <span class="auth-guest-avatar" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="9" r="3.4" />
                <path d="M5.2 19.2c1.4-3.2 3.7-4.8 6.8-4.8s5.4 1.6 6.8 4.8" />
              </svg>
            </span>
            <span class="auth-guest-copy">
              <strong>{{ txt('navLogin') }}</strong>
              <small>{{ txt('navRegister') }}</small>
            </span>
          </button>
          <button class="auth-login" type="button" @click="openAuth('login')">{{ txt('navLogin') }}</button>
          <button class="auth-register" type="button" @click="openAuth('register')">{{ txt('navRegister') }}</button>
        </div>
        <div v-if="isSignedIn" class="icon-pop account-slot">
          <button
            class="avatar account-chip"
            type="button"
            :aria-label="userLabel"
            :aria-expanded="accountOpen"
            @click="toggleAccount"
          >
            <img
              v-if="avatarSrc && !avatarFailed"
              :src="avatarSrc"
              alt=""
              referrerpolicy="no-referrer"
              @error="avatarFailed = true"
            />
            <span v-else>{{ userInitial }}</span>
          </button>
          <div
            v-if="accountOpen"
            class="account-scrim"
            aria-hidden="true"
            @click="accountOpen = false"
          ></div>
          <div v-if="accountOpen" class="pop-panel account-pop" role="dialog" aria-modal="true" :aria-label="userLabel">
            <div class="account-pop-head">
              <span class="account-pop-avatar" aria-hidden="true">
                <img
                  v-if="avatarSrc && !avatarFailed"
                  :src="avatarSrc"
                  alt=""
                  referrerpolicy="no-referrer"
                  @error="avatarFailed = true"
                />
                <span v-else>{{ userInitial }}</span>
              </span>
              <div>
                <p class="account-name">{{ userLabel }}</p>
                <a
                  class="account-points-link"
                  :href="voteHref(siteLocale === 'en' ? '/vote/missions' : '/vote/misiones', siteLocale)"
                  @click="accountOpen = false"
                >
                  ◆ {{ Number(currentUser?.points || 0).toLocaleString() }} pts · {{ siteLocale === 'en' ? 'Missions' : 'Misiones' }}
                </a>
              </div>
            </div>
            <a :href="profileHref()" @click="accountOpen = false">{{ txt('navProfile') }}</a>
            <a :href="profileEditHref()" @click="accountOpen = false">{{ txt('navSettings') }}</a>
            <a v-if="isNewsStaff" :href="adminHref()" @click="accountOpen = false">{{ txt('navAdmin') }}</a>
            <button type="button" @click="handleLogout">{{ txt('navLogout') }}</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <div
    v-if="menuOpen"
    class="nav-scrim"
    aria-hidden="true"
    @click="closeMenu"
  ></div>

  <NewsArticle v-if="newsPage.name === 'article'" :slug="newsPage.slug" :locale="newsPage.locale" />
  <NewsAuthorPage v-else-if="newsPage.name === 'author'" :slug="newsPage.slug" :locale="newsPage.locale" />
  <NewsForumPage
    v-else-if="newsPage.name === 'forum'"
    :locale="newsPage.locale"
    :board="newsPage.board"
    :post="newsPage.post"
  />
  <NewsCategoriesPage v-else-if="newsPage.name === 'categories'" :locale="newsPage.locale" />
  <NewsCategoryPage v-else-if="newsPage.name === 'category'" :slug="newsPage.slug" :locale="newsPage.locale" />
  <NewsTagPage v-else-if="newsPage.name === 'tag'" :slug="newsPage.slug" :locale="newsPage.locale" />
  <NewsStaticPage v-else-if="newsPage.name === 'static'" :slug="newsPage.slug" :locale="newsPage.locale" />
  <NewsChartsPage
    v-else-if="newsPage.name === 'charts'"
    :locale="newsPage.locale"
    :board="newsPage.board || 'radio'"
  />
  <NewsProfilePage
    v-else-if="newsPage.name === 'profile'"
    :locale="newsPage.locale"
    :username="newsPage.username"
    :edit="newsPage.edit"
  />
  <main v-else-if="siteLocale === 'en' && enEmpty && homeReady" id="inicio" class="home">
    <div class="container article-wrap">
      <p class="article-status">
        English content is not loaded yet. The site is running in Spanish for now.
        <a href="/" @click.prevent="setLocale('es')">Ver en español</a>
      </p>
    </div>
  </main>
  <main v-else id="inicio" class="home">
    <div v-if="!homeReady && !slides.length && !homeCards.length && showHomeSkeleton" class="container home-grid" aria-live="polite">
      <article class="home-boot-spot">
        <div class="home-boot-copy">
          <div class="article-loader-eq" aria-hidden="true">
            <i v-for="n in 14" :key="n" :style="{ '--d': `${(n % 7) * 80}ms` }"></i>
          </div>
          <p class="article-loader-copy">{{ txt('loadingHome') }}</p>
          <span class="skel skel-chip"></span>
          <span class="skel skel-title"></span>
          <span class="skel skel-title two"></span>
          <span class="skel skel-meta"></span>
          <span class="skel home-boot-btn"></span>
        </div>
      </article>
      <section class="home-latest">
        <div class="home-latest-head">
          <span class="skel home-boot-head"></span>
          <span class="skel skel-meta"></span>
        </div>
        <div class="home-cards">
          <div v-for="n in 8" :key="'home-skel-' + n" class="mini-card">
            <div class="mini-card-photo skel"></div>
            <span class="skel skel-line home-boot-line"></span>
            <span class="skel skel-meta home-boot-meta"></span>
          </div>
        </div>
      </section>
      <aside class="home-rail">
        <section class="trend-card">
          <div class="trend-head">
            <span class="skel home-boot-head"></span>
            <span class="skel skel-meta"></span>
          </div>
          <div v-for="n in 5" :key="'trend-skel-' + n" class="trend-row home-boot-trend">
            <span class="skel"></span>
            <span class="skel"></span>
            <div>
              <span class="skel skel-line"></span>
              <span class="skel skel-meta"></span>
            </div>
          </div>
        </section>
        <section class="spotify-band home-boot-spotify skel"></section>
      </aside>
      <section class="entertain home-boot-ent">
        <div class="entertain-head">
          <span class="skel skel-title two"></span>
          <span class="skel skel-meta"></span>
        </div>
        <div class="entertain-grid">
          <div class="entertain-feature skel"></div>
          <div class="entertain-side">
            <div v-for="n in 3" :key="'ent-skel-' + n" class="home-boot-side">
              <span class="skel home-boot-thumb"></span>
              <div>
                <span class="skel skel-line"></span>
                <span class="skel skel-meta"></span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
    <div v-else-if="!homeReady && !slides.length && !homeCards.length" class="home-wait" aria-hidden="true"></div>
    <template v-else>
    <div class="container home-grid">
        <article v-if="currentSlide" class="spotlight" :class="{ sliding: slideMoved }" @mouseenter="stopSlides" @mouseleave="startSlides">
          <img :key="slide" :src="currentSlide.image" :srcset="uploadSrcSet(currentSlide.image) || undefined" sizes="(max-width: 900px) 100vw, 720px" :alt="currentSlide.alt" decoding="async" fetchpriority="high" @error="coverErrorFallback" />
          <div :key="slide" class="spotlight-copy">
            <span class="chip">{{ currentSlide.tag }}</span>
            <h1>{{ currentSlide.title }}</h1>
            <p>{{ currentSlide.text }}</p>
            <time>{{ currentSlide.date }}</time>
            <a class="read-btn" :href="postHref(currentSlide, '/kpop')">{{ txt('readStory') }}</a>
          </div>
          <div class="spotlight-nav">
            <button type="button" :aria-label="txt('prev')" @click="stepSlide(-1, true)">‹</button>
            <span v-for="(_, index) in slides" :key="index" :class="{ on: index === slide }"></span>
            <button type="button" :aria-label="txt('next')" @click="stepSlide(1, true)">›</button>
          </div>
        </article>

        <section class="home-latest">
          <div class="home-latest-head">
            <h2>{{ txt('latestNews') }}</h2>
            <a :href="categoryHref(siteLocale, 'noticias')">{{ txt('seeAllArrow') }}</a>
          </div>
          <div class="home-cards">
            <a v-for="(card, index) in homeCards" :key="card.title" class="mini-card" :href="postHref(card)">
              <div class="mini-card-photo">
                <img :src="card.image" :alt="card.alt" :loading="index < 2 ? 'eager' : 'lazy'" :fetchpriority="index === 0 ? 'high' : 'auto'" decoding="async" @error="coverErrorFallback" />
                <span class="tag-row">
                  <span v-for="tag in card.tags" :key="tag" class="pill">{{ tag }}</span>
                </span>
              </div>
              <h2>{{ card.title }}</h2>
              <time>{{ card.date }}</time>
            </a>
          </div>
        </section>

      <aside class="home-rail">
        <section class="trend-card">
          <div class="trend-head">
            <h2>
              <svg class="flame" viewBox="0 0 16 20" aria-hidden="true">
                <path d="M8.1.2c.5 3.4-1.8 5.2-2.9 7.4-.7-.8-1-2-1-2C2.5 7.4 1 9.7 1 12.4 1 16.2 4.1 19.2 8 19.2s7-3 7-6.8c0-3.5-2.3-6-3.7-8-.2 1.8-1.1 3-2.1 3.3.6-2.2 1-4.8-1.1-7.5z" />
              </svg>
              {{ txt('trends') }}
            </h2>
            <a :href="loc('/viral')">{{ txt('seeAllArrow') }}</a>
          </div>
          <a v-for="(item, index) in trends" :key="item.title" class="trend-row trend-row-clean" :href="postHref(item)">
            <span>{{ index + 1 }}</span>
            <img :src="item.image" :alt="item.alt" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <div>
              <h3>{{ item.title }}</h3>
              <time>{{ item.date }}</time>
            </div>
          </a>
        </section>
        <section class="spotify-band">
          <iframe
            data-testid="embed-iframe"
            :title="txt('spotifyTitle')"
            src="https://open.spotify.com/embed/playlist/37i9dQZEVXbMDoHDwVN2tF?utm_source=generator"
            width="100%"
            height="100%"
            frameborder="0"
            allowfullscreen
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
          ></iframe>
        </section>
      </aside>

        <section class="entertain rise" id="dramas">
          <div class="entertain-head cats-head">
            <div>
              <div class="cats-eyebrow">{{ txt('explore') }}</div>
              <h2><span>{{ txt('entertainment') }}</span></h2>
              <p>{{ txt('entertainmentBlurb') }}</p>
            </div>
            <a class="cats-link" :href="categoryHref(siteLocale, 'viral')">{{ txt('seeMoreArrow') }}</a>
          </div>
          <div v-if="entertainmentStories[0]" class="entertain-grid">
            <a class="entertain-feature" :href="postHref(entertainmentStories[0])">
              <img :src="entertainmentStories[0].image" :alt="entertainmentStories[0].alt" loading="lazy" decoding="async" @error="coverErrorFallback" />
              <span class="etag">{{ entertainmentStories[0].category }}</span>
              <div>
                <h3>{{ entertainmentStories[0].title }}</h3>
                <p>{{ entertainmentStories[0].lead }}</p>
                <time>{{ entertainmentStories[0].meta }}</time>
              </div>
            </a>
            <div class="entertain-side">
              <a v-for="story in entertainmentStories.slice(1, 4)" :key="story.title" :href="postHref(story)">
                <img :src="story.image" :alt="story.alt" width="96" height="96" loading="lazy" decoding="async" @error="coverErrorFallback" />
                <div>
                  <span class="etag" :class="story.category.toLowerCase()">{{ story.category }}</span>
                  <h3>{{ story.title }}</h3>
                  <time>{{ story.meta }}</time>
                </div>
              </a>
            </div>
          </div>
        </section>
    </div>

    <section class="dark-section rise" id="kpop">
      <div class="kpop-bg" aria-hidden="true">
        <span class="glow"></span>
        <span class="glow two"></span>
        <svg class="sound-waves" viewBox="0 0 1440 560" preserveAspectRatio="none">
          <path class="wave" d="M-100 190 C110 20 220 410 410 190 S680 20 840 200 S1120 400 1530 145" />
          <path class="wave" d="M-100 250 C160 450 230 30 440 250 S670 470 890 245 S1220 30 1540 275" />
          <path class="wave" d="M-100 330 C90 145 270 490 465 330 S725 180 900 340 S1240 520 1530 300" />
        </svg>
        <div class="equalizer">
          <i v-for="(bar, i) in eqBars" :key="i" :style="{ '--h': bar.h, '--d': bar.d, '--delay': bar.delay }"></i>
        </div>
      </div>
      <div class="container">
        <div class="cats-head kpop-head">
          <div>
            <div class="cats-eyebrow">{{ txt('explore') }}</div>
            <h2>{{ txt('kpopLead') }} <span>{{ txt('kpopAccent') }}</span></h2>
            <p>{{ txt('kpopBlurb') }}</p>
          </div>
          <a class="cats-link" :href="loc('/kpop')">{{ txt('allStories') }}</a>
        </div>
        <div class="dark-grid">
          <a v-for="(story, index) in kpopFeatureStories" :key="story.title" class="feature" :href="postHref(story)">
            <img :src="story.image" :alt="story.alt" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <span class="feature-num">{{ String(index + 1).padStart(2, '0') }}</span>
            <div class="info">
              <span class="tag-row">
                <span v-for="tag in storyTags(story)" :key="tag" class="pill">{{ tag }}</span>
              </span>
              <h3>{{ story.title }}</h3>
              <span class="meta">{{ story.meta }}</span>
            </div>
          </a>
        </div>
        <div class="kpop-more">
          <a v-for="(story, index) in kpopMoreStories" :key="story.title" class="kpop-mini" :href="postHref(story)">
            <img :src="story.image" :alt="story.alt" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <div>
              <h3>{{ story.title }}</h3>
              <time>{{ story.meta }}</time>
            </div>
            <span class="feature-num">{{ String(index + 4).padStart(2, '0') }}</span>
          </a>
        </div>
      </div>
    </section>

    <section v-if="FORUM_ENABLED" class="section container forum-home rise" id="foro">
      <div class="cats-head">
        <div>
          <div class="cats-eyebrow">{{ txt('navForum') }}</div>
          <h2>{{ txt('forumTitleA') }} <span>{{ txt('forumTitleB') }}</span></h2>
          <p>{{ txt('forumLead') }}</p>
        </div>
        <a class="cats-link" :href="loc('/forum')">{{ txt('forumExplore') }} →</a>
      </div>
      <div class="forum-home-grid">
        <CatsCard v-for="card in forumHomeCards" :key="card.href" :card="card" />
      </div>
      <div class="forum-home-empty">
        <div class="forum-home-mosaic" aria-hidden="true">
          <img v-for="card in forumHomeCards.slice(0, 4)" :key="card.href" :src="card.image" alt="" />
        </div>
        <div>
          <h3>{{ txt('forumHomeEmptyTitle') }}</h3>
          <p>{{ txt('forumEmpty') }}</p>
          <div class="forum-hero-actions">
            <a class="forum-btn solid" :href="loc('/forum/new')">{{ txt('forumStart') }}</a>
            <a class="forum-btn ghost" :href="loc('/forum')">{{ txt('forumExplore') }}</a>
          </div>
        </div>
      </div>
    </section>

    <section class="cats rise" id="categorias">
      <div class="cats-ambient" aria-hidden="true">
        <span class="cats-glow a"></span>
        <span class="cats-glow b"></span>
        <span class="cats-glow c"></span>
        <span class="cats-ribbon"></span>
        <span class="cats-wave"></span>
        <span class="cats-wave two"></span>
        <span class="cats-dots"></span>
        <picture>
          <source media="(max-width: 550px)" srcset="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
          <img class="cats-phones" src="/images/headphones.webp" alt="" width="560" height="560" decoding="async" loading="lazy" />
        </picture>
      </div>
      <div class="container">
        <div class="cats-head">
          <div>
            <div class="cats-eyebrow">{{ txt('explore') }}</div>
            <h2>{{ txt('discoverLead') }} <span>{{ txt('discoverAccent') }}</span></h2>
            <p>{{ txt('discoverBlurb') }}</p>
          </div>
          <a class="cats-link" :href="loc('/categorias')">{{ txt('allCategories') }}</a>
        </div>
        <div class="cats-carousel" @mouseenter="stopCats" @mouseleave="startCats">
          <div class="cats-viewport">
            <div class="cats-track" :style="{ transform: `translateX(-${catPage * 100}%)` }">
              <div v-for="(page, pageIndex) in catPages" :key="pageIndex" class="cats-page" :style="{ gridTemplateColumns: `repeat(${catSize}, minmax(0, 1fr))` }">
                <CatsCard v-for="card in page" :key="card.title" :card="card" />
              </div>
            </div>
          </div>
          <div class="cats-controls">
            <button class="cats-nav prev" type="button" :aria-label="txt('prev')" @click="stepCats(-1, true)">‹</button>
            <div class="cats-pager">
              <button v-for="(_, index) in catPages" :key="index" type="button" :class="{ on: index === catPage }" :aria-label="`Página ${index + 1}`" @click="catPage = index; startCats()"></button>
            </div>
            <button class="cats-nav next" type="button" :aria-label="txt('next')" @click="stepCats(1, true)">›</button>
          </div>
        </div>
      </div>
    </section>

    <section class="section container news rise" id="noticias">
      <div class="news-head cats-head">
        <div>
          <div class="cats-eyebrow">{{ txt('recommended') }}</div>
          <h2>{{ txt('moreNewsLead') }} <span>{{ txt('moreNewsAccent') }}</span></h2>
        </div>
        <a class="cats-link" :href="loc('/categorias')">{{ txt('exploreCategories') }}</a>
      </div>
      <div class="list-grid">
        <div class="news-list">
          <a
            v-for="story in moreStories"
            v-show="visible(story)"
            :key="story.title"
            class="list-story"
            :href="postHref(story)"
          >
            <div>
              <div class="tag-row">
                <span v-for="tag in storyTags(story).slice(0, 4)" :key="tag" class="category">{{ tag }}</span>
              </div>
              <h3>{{ story.title }}</h3>
              <p v-if="story.lead">{{ story.lead }}</p>
              <span class="news-meta">
                <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                {{ story.meta }}
              </span>
            </div>
            <div class="photo"><img loading="lazy" decoding="async" :src="story.image" :alt="story.alt" @error="coverErrorFallback" /></div>
          </a>
        </div>
        <aside>
          <section v-for="block in readBlocks" :key="block.title" class="trend-card">
            <div class="trend-head">
              <h2>
                <svg v-if="block.icon === 'social'" class="flame rail-ico" viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="5" cy="10" r="2.2" />
                  <circle cx="15" cy="5" r="2.2" />
                  <circle cx="15" cy="15" r="2.2" />
                  <path d="M7 9.2 12.8 6.2M7 10.8l5.8 3" fill="none" stroke="currentColor" stroke-width="1.6" />
                </svg>
                <svg v-else class="flame rail-ico" viewBox="0 0 20 20" aria-hidden="true">
                  <rect x="7" y="2" width="6" height="10" rx="3" />
                  <path d="M5 9.5a5 5 0 0 0 10 0M10 14.5V18M7 18h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                </svg>
                {{ block.title }}
              </h2>
              <a :href="categoryHref(siteLocale, 'entrevista')">{{ txt('seeAllArrow') }}</a>
            </div>
            <a
              v-for="(story, index) in block.items"
              v-show="visible(story)"
              :key="story.title"
              class="trend-row"
              :href="postHref(story)"
            >
              <span>{{ index + 1 }}</span>
              <img loading="lazy" decoding="async" :src="story.image" :alt="story.alt" @error="coverErrorFallback" />
              <div>
                <small :class="story.category.toLowerCase()">{{ story.category }}</small>
                <h3>{{ story.title }}</h3>
                <time>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  {{ story.meta }}
                </time>
              </div>
            </a>
          </section>
        </aside>
      </div>
    </section>

    <section class="dark-section rise" id="pantalla">
      <div class="film-bg" aria-hidden="true">
        <span class="glow"></span>
        <svg viewBox="0 0 1500 850" preserveAspectRatio="xMidYMid slice">
          <path class="film" d="M-210 760 C140 720 200 290 485 100 S950 -90 1550 190" />
          <path class="film" d="M1080 960 C900 710 1120 580 1370 490 S1700 340 1800 150" />
          <path class="film soft" d="M-100 170 C170 60 360 360 620 200 S1140 40 1600 290" />
        </svg>
      </div>
      <div class="container">
        <div class="cats-head kpop-head">
          <div>
            <div class="cats-eyebrow">{{ txt('explore') }}</div>
            <h2>{{ txt('screenLead') }} <span>{{ txt('screenAccent') }}</span></h2>
            <p>{{ txt('screenBlurb') }}</p>
          </div>
          <a class="cats-link" :href="loc('/series')">{{ txt('allStories') }}</a>
        </div>
        <div class="screen-layout">
          <a v-if="screenLeadStory.title" class="screen-feature" :href="postHref(screenLeadStory)">
            <img :src="screenLeadStory.image" :alt="screenLeadStory.alt" loading="lazy" decoding="async" @error="coverErrorFallback" />
            <div class="info">
              <span class="screen-tags">
                <span v-for="tag in storyTags(screenLeadStory).slice(0, 3)" :key="tag">{{ tag }}</span>
              </span>
              <h3>{{ screenLeadStory.title }}</h3>
              <time>{{ screenLeadStory.meta }}</time>
            </div>
          </a>
          <div class="screen-side">
            <a v-for="story in screenSideStories" :key="story.title" class="screen-item" :href="postHref(story)">
              <div>
                <h3>{{ story.title }}</h3>
                <time>{{ story.meta }}</time>
              </div>
              <img loading="lazy" decoding="async" :src="story.image" :alt="story.alt" @error="coverErrorFallback" />
            </a>
          </div>
        </div>
      </div>
    </section>

    <section class="section container pop-section" id="popular">
      <div class="cats-head">
        <div>
          <div class="cats-eyebrow">{{ txt('explore') }}</div>
          <h2>{{ txt('popLead') }} <span>{{ txt('popAccent') }}</span></h2>
          <p>{{ txt('popBlurb') }}</p>
        </div>
        <a class="cats-link" :href="loc('/pop')">{{ txt('seeAllArrow') }}</a>
      </div>
      <div class="pop-mag">
        <a
          v-for="(story, index) in popStories"
          v-show="visible(story)"
          :key="story.title"
          class="pop-card rise"
          :style="{ '--d': `${index * 80}ms` }"
          :href="postHref(story)"
        >
          <div class="photo">
            <img loading="lazy" decoding="async" :src="story.image" :alt="story.alt" @error="coverErrorFallback" />
            <div class="tag-row">
              <span v-for="tag in storyTags(story).slice(0, 3)" :key="tag" class="category">{{ tag }}</span>
            </div>
          </div>
          <h3>{{ story.title }}</h3>
          <time>{{ story.meta }}</time>
        </a>
      </div>
    </section>
    </template>
  </main>

  <footer v-if="newsPage.name !== 'home' || homeReady || slides.length || newsPage.name === 'static'" id="contacto" class="footer">
    <div class="container foot-inner">
      <div class="foot-brand">
        <a :href="loc('/')" class="brand">
          <img class="brand-logo-light" src="/images/logo.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
          <img class="brand-logo-dark" src="/images/logo-dark.webp" alt="Music Mundial" width="809" height="121" decoding="async" />
        </a>
        <p>{{ txt('footerBlurb') }}</p>
      </div>
      <nav class="foot-col" :aria-label="txt('navHome')">
        <strong>{{ txt('explore') }}</strong>
        <a :href="loc('/')">{{ txt('navHome') }}</a>
        <a :href="loc('/charts/radio/')">{{ txt('navCharts') }}</a>
        <a :href="loc('/kpop')">K-POP</a>
        <a :href="loc('/k-drama')">K-Dramas</a>
        <a :href="categoryHref(siteLocale, 'celebridades')">{{ txt('celebrities') }}</a>
        <a :href="siteLocale === 'es' ? '/vote/?lang=es' : '/vote/?lang=en'">{{ txt('navVote') }}</a>
        <a v-if="FORUM_ENABLED" :href="loc('/forum')">{{ txt('navForum') }}</a>
      </nav>
      <nav class="foot-col foot-sitemap" :aria-label="txt('footerSitemap')">
        <strong>{{ txt('footerSitemap') }}</strong>
        <a :href="loc(siteLocale === 'en' ? '/about-us' : '/sobre-nosotros')">{{ txt('footerAbout') }}</a>
        <a :href="loc(siteLocale === 'en' ? '/terms-and-conditions' : '/terminos-y-condiciones')">{{ txt('footerTerms') }}</a>
        <a :href="loc('/cookies')">{{ txt('footerCookies') }}</a>
        <a :href="loc(siteLocale === 'en' ? '/privacy-policy' : '/politica-de-privacidad')">{{ txt('footerPrivacy') }}</a>
        <a :href="loc('/dmca')">{{ txt('footerDmca') }}</a>
        <a :href="loc(siteLocale === 'en' ? '/contact-us' : '/contactanos')">{{ txt('footerContact') }}</a>
      </nav>
    </div>
    <div class="foot-bottom">
      <p class="foot-copy">{{ txt('footerCopy').replace('{year}', String(new Date().getFullYear())) }}</p>
    </div>
  </footer>

  <AuthDialog v-if="authMounted" :open="authOpen" :mode="authMode" :locale="siteLocale" @close="closeAuth" @mode="authMode = $event" />
  <CookieConsentBanner :locale="siteLocale" />
  </template>
</template>
