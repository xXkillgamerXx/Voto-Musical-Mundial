<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import type { AuthorPreview } from '../lib/authorPreview'
import {
  createAdminNewsPost,
  deleteAdminNewsComment,
  getAdminNewsAuthors,
  getAdminNewsCategories,
  getAdminNewsComments,
  getAdminNewsPost,
  getAdminNewsTags,
  moderateAdminNewsComment,
  updateAdminNewsPost,
  updateAdminNewsPostCommentsMode,
  uploadAdminImage,
} from '../../../src/services/api/adminApi'
import { getMe } from '../../../src/services/api/authApi'
import { compressImageFile, slugifyImageBase } from '../lib/compressImage'
import { compressVideoFile, NEWS_VIDEO_MAX_BYTES, NEWS_VIDEO_SOFT_BYTES } from '../lib/compressVideo'
import { articleHref } from '../lib/locale'
import NewsRichEditor from './NewsRichEditor.vue'

type Category = { id: string; name: string; slug: string }
type WpAuthor = {
  id: string
  name: string
  email: string
  postCount: number
  photoUrl?: string
  bio?: string
  slug?: string
  linkedUserId?: string
}
type Account = {
  id: string
  displayName?: string
  username?: string
  email?: string
  photoUrl?: string
  role?: string
}
type Attachment = { url: string; type: string; name: string }
type CommentItem = {
  id: string
  authorName: string
  authorUsername?: string
  body: string
  createdAt?: string
}

const props = defineProps<{ postId?: string; newsLocale?: 'es' | 'en' }>()
const isEditing = computed(() => Boolean(props.postId))

const toLocalInput = (value?: string | Date | null) => {
  const d = value ? new Date(value) : new Date()
  if (Number.isNaN(d.getTime())) return nowLocalInput()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const nowLocalInput = () => toLocalInput(new Date())

const slugify = (value: string) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180)

const form = ref({
  locale: (props.newsLocale === 'en' ? 'en' : 'es') as 'es' | 'en',
  title: '',
  slug: '',
  esSlug: '',
  enSlug: '',
  excerpt: '',
  content: '',
  coverUrl: '',
  coverCaption: '',
  coverAlt: '',
  status: 'draft',
  commentsMode: 'open' as 'open' | 'moderated' | 'disabled',
  featured: false,
  publishedAt: nowLocalInput(),
  categoryIds: [] as string[],
  wpAuthorId: '',
  tags: [] as string[],
  attachments: [] as Attachment[],
  sources: [] as Array<{ label: string; url: string }>,
})
const categories = ref<Category[]>([])
const tagOptions = ref<Array<{ slug: string; name: string }>>([])
const wpAuthors = ref<WpAuthor[]>([])
const me = ref<Account | null>(null)
const tagDraft = ref('')
const tagHits = ref<Array<{ name: string; postCount?: number }>>([])
const comments = ref<Array<CommentItem & { status?: 'approved' | 'pending' | 'rejected' }>>([])
const commentFilter = ref<'all' | 'pending' | 'approved' | 'rejected'>('all')
const commentCounts = ref({ all: 0, pending: 0, approved: 0, rejected: 0 })
const savingCommentsMode = ref(false)
const moderatingCommentId = ref('')
const loading = ref(true)
const saving = ref(false)
const uploading = ref(false)
const uploadingFile = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const slugManual = ref(false)
const coverPreview = ref('')
const coverDragging = ref(false)
let coverObjectUrl = ''
let pendingCoverFile: File | null = null
let tagTimer: ReturnType<typeof setTimeout> | null = null
const draftKey = () => `nmm-news-new-draft-${props.newsLocale === 'en' ? 'en' : 'es'}`

const isDirty = ref(false)
const leaveOpen = ref(false)
const pendingLeaveHref = ref('')
let baselineJson = ''
let allowLeaveOnce = false

const formFingerprint = () =>
  JSON.stringify({
    title: form.value.title,
    excerpt: form.value.excerpt,
    content: form.value.content,
    slug: form.value.slug,
    esSlug: form.value.esSlug,
    enSlug: form.value.enSlug,
    coverUrl: form.value.coverUrl,
    coverCaption: form.value.coverCaption,
    coverAlt: form.value.coverAlt,
    status: form.value.status,
    commentsMode: form.value.commentsMode,
    featured: form.value.featured,
    publishedAt: form.value.publishedAt,
    categoryIds: form.value.categoryIds,
    tags: form.value.tags,
    attachments: form.value.attachments,
    sources: form.value.sources,
    wpAuthorId: form.value.wpAuthorId,
  })

const markClean = () => {
  baselineJson = formFingerprint()
  isDirty.value = false
}

const refreshDirty = () => {
  if (loading.value || allowLeaveOnce) {
    isDirty.value = false
    return
  }
  isDirty.value = formFingerprint() !== baselineJson
}

const closeLeaveModal = () => {
  leaveOpen.value = false
  pendingLeaveHref.value = ''
}

const navigateTo = (href: string) => {
  allowLeaveOnce = true
  isDirty.value = false
  closeLeaveModal()
  const url = new URL(href, window.location.origin)
  const path = `${url.pathname}${url.search}${url.hash}`
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

const requestLeave = (href: string) => {
  if (allowLeaveOnce || !isDirty.value) {
    navigateTo(href)
    return
  }
  pendingLeaveHref.value = href
  leaveOpen.value = true
}

const confirmLeave = () => {
  const href = pendingLeaveHref.value || '/es/admin/noticias'
  navigateTo(href)
}

const onBeforeUnload = (event: BeforeUnloadEvent) => {
  if (!isDirty.value || allowLeaveOnce) return
  event.preventDefault()
  event.returnValue = ''
}

const onCaptureNavClick = (event: MouseEvent) => {
  if (!isDirty.value || allowLeaveOnce || leaveOpen.value) return
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return
  }
  const link = (event.target as HTMLElement | null)?.closest?.('a')
  if (!link) return
  const href = link.getAttribute('href') || ''
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return
  if (href.startsWith('http') && !href.startsWith(window.location.origin)) return
  const url = new URL(href, window.location.origin)
  if (url.origin !== window.location.origin) return
  if (url.pathname === window.location.pathname && url.search === window.location.search) return
  // Stay inside the same post editor (e.g. hash-only) is fine; leaving admin form needs confirm.
  event.preventDefault()
  event.stopImmediatePropagation()
  requestLeave(`${url.pathname}${url.search}${url.hash}`)
}
const authorPreview = inject<Ref<AuthorPreview | null>>('authorPreview', ref(null))
const canChangeAuthor = computed(() => {
  // La vista previa de un admin sigue fija en ese autor. Un autor real sí puede cambiarlo.
  if (authorPreview.value) return false
  return ['admin', 'superadmin', 'owner', 'author'].includes(String(me.value?.role || '').toLowerCase())
})
const authorPickerOpen = ref(false)
const authorQuery = ref('')
const filteredAuthors = computed(() => {
  const term = authorQuery.value.trim().toLowerCase()
  if (!term) return wpAuthors.value
  return wpAuthors.value.filter((item) =>
    `${item.name} ${item.email || ''} ${item.bio || ''} ${item.slug || ''}`.toLowerCase().includes(term),
  )
})
const openAuthorPicker = () => {
  if (!canChangeAuthor.value || lookupsLoading.value) return
  authorQuery.value = ''
  authorPickerOpen.value = true
}
const pickAuthor = (author: WpAuthor) => {
  form.value.wpAuthorId = String(author.id)
  authorPickerOpen.value = false
}
const selectedAuthor = computed(
  () => wpAuthors.value.find((item) => String(item.id) === String(form.value.wpAuthorId)) || null,
)
const coverSrc = computed(() => coverPreview.value || form.value.coverUrl || '')

const clearCoverPreview = () => {
  if (coverObjectUrl) {
    URL.revokeObjectURL(coverObjectUrl)
    coverObjectUrl = ''
  }
  coverPreview.value = ''
  pendingCoverFile = null
}
const primarySlug = computed({
  get: () => (form.value.locale === 'en' ? form.value.enSlug : form.value.esSlug) || form.value.slug,
  set: (value: string) => {
    const next = String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 180)
    form.value.slug = next
    if (form.value.locale === 'en') form.value.enSlug = next
    else form.value.esSlug = next
  },
})
const primaryHref = computed(() => articleHref(form.value.locale, primarySlug.value))
const localeLabel = computed(() => (form.value.locale === 'en' ? 'English' : 'Español'))
const visibleCategories = computed(() =>
  categories.value.filter((cat) => !['uncategorized', 'sin-categoria', 'sin-categoría'].includes(cat.slug)),
)
const categoryPickerOpen = ref(false)
const categoryQuery = ref('')
const categoryDraftIds = ref<string[]>([])
const selectedCategories = computed(() => {
  const ids = new Set(form.value.categoryIds.map(String))
  return visibleCategories.value.filter((cat) => ids.has(String(cat.id)))
})
const filteredPickerCategories = computed(() => {
  const term = categoryQuery.value.trim().toLowerCase()
  if (!term) return visibleCategories.value
  return visibleCategories.value.filter((cat) =>
    `${cat.name} ${cat.slug || ''}`.toLowerCase().includes(term),
  )
})
const openCategoryPicker = () => {
  if (lookupsLoading.value || !visibleCategories.value.length) return
  categoryQuery.value = ''
  categoryDraftIds.value = [...form.value.categoryIds.map(String)]
  categoryPickerOpen.value = true
}
const closeCategoryPicker = () => {
  categoryPickerOpen.value = false
}
const isCategoryDrafted = (id: string | number) =>
  categoryDraftIds.value.map(String).includes(String(id))
const toggleCategoryDraft = (id: string | number) => {
  const key = String(id)
  const next = new Set(categoryDraftIds.value.map(String))
  if (next.has(key)) next.delete(key)
  else next.add(key)
  categoryDraftIds.value = Array.from(next)
}
const applyCategoryPicker = () => {
  form.value.categoryIds = [...categoryDraftIds.value.map(String)]
  categoryPickerOpen.value = false
}
const removeCategory = (id: string) => {
  const key = String(id)
  form.value.categoryIds = form.value.categoryIds.map(String).filter((item) => item !== key)
}

const toAccount = (user: Record<string, any>): Account => ({
  id: String(user.id),
  displayName: user.displayName || '',
  username: user.username || '',
  email: user.email || '',
  photoUrl: user.photoUrl || user.photoURL || '',
  role: user.role || '',
})

const ensureDefaultAuthor = () => {
  if (authorPreview.value?.authorId) {
    form.value.wpAuthorId = String(authorPreview.value.authorId)
    return
  }
  if (form.value.wpAuthorId) return
  const linkedToMe = me.value
    ? wpAuthors.value.find((item) => String(item.linkedUserId || '') === String(me.value?.id || ''))
    : null
  form.value.wpAuthorId = String((linkedToMe || wpAuthors.value[0])?.id || '')
}

const fileKind = (file: { type?: string; name?: string; url?: string }) => {
  const hint = `${file.type || ''} ${file.name || ''} ${file.url || ''}`.toLowerCase()
  if (hint.includes('gif') || hint.endsWith('.gif')) return 'gif'
  if (hint.includes('video') || /\.(mp4|webm|mov)(\?|$)/.test(hint)) return 'video'
  return 'image'
}

const withTimeout = <T,>(promise: Promise<T>, ms = 8000): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })

const lookupsLoading = ref(false)

const loadLookups = async (locale: 'es' | 'en') => {
  lookupsLoading.value = true
  try {
    const cats = await withTimeout(getAdminNewsCategories(locale), 15000).catch(() => [])
    categories.value = Array.isArray(cats) ? cats : []
  } catch {
    categories.value = []
  }
  try {
    const tags = await withTimeout(getAdminNewsTags(locale), 15000).catch(() => [])
    tagOptions.value = (Array.isArray(tags) ? tags : [])
      .map((item: { slug?: string; name?: string }) => ({
        slug: String(item.slug || '').trim().toLowerCase(),
        name: String(item.name || item.slug || '').trim(),
      }))
      .filter((item) => item.slug)
  } catch {
    tagOptions.value = []
  }
  try {
    const authors = await withTimeout(getAdminNewsAuthors(locale), 15000).catch(() => [])
    wpAuthors.value = Array.isArray(authors) ? authors : []
    if (!isEditing.value) ensureDefaultAuthor()
  } catch {
    wpAuthors.value = []
  } finally {
    lookupsLoading.value = false
  }
}

const filteredComments = computed(() => {
  if (commentFilter.value === 'all') return comments.value
  return comments.value.filter((item) => (item.status || 'approved') === commentFilter.value)
})

const loadComments = async () => {
  if (!props.postId) {
    comments.value = []
    commentCounts.value = { all: 0, pending: 0, approved: 0, rejected: 0 }
    return
  }
  try {
    const payload = await withTimeout(getAdminNewsComments(props.postId, form.value.locale), 8000)
    comments.value = payload.items || []
    if (payload.counts) {
      commentCounts.value = payload.counts
    } else {
      commentCounts.value = {
        all: comments.value.length,
        pending: comments.value.filter((c) => c.status === 'pending').length,
        approved: comments.value.filter((c) => !c.status || c.status === 'approved').length,
        rejected: comments.value.filter((c) => c.status === 'rejected').length,
      }
    }
    if (payload.commentsMode && ['open', 'moderated', 'disabled'].includes(payload.commentsMode)) {
      form.value.commentsMode = payload.commentsMode
    }
    if (commentCounts.value.pending > 0 && commentFilter.value === 'all') {
      commentFilter.value = 'pending'
    }
  } catch {
    comments.value = []
  }
}

const onCommentsModeChange = async () => {
  if (!isEditing.value || !props.postId) return
  savingCommentsMode.value = true
  errorMessage.value = ''
  try {
    await updateAdminNewsPostCommentsMode(props.postId, form.value.commentsMode, form.value.locale)
    successMessage.value =
      form.value.commentsMode === 'disabled'
        ? 'Comentarios ocultos en esta nota.'
        : form.value.commentsMode === 'moderated'
          ? 'Comentarios en moderación manual para esta nota.'
          : 'Comentarios abiertos en esta nota.'
    markClean()
  } catch {
    errorMessage.value = 'No se pudo actualizar el modo de comentarios.'
  } finally {
    savingCommentsMode.value = false
  }
}

const setCommentStatus = async (id: string, status: 'approved' | 'rejected') => {
  moderatingCommentId.value = id
  errorMessage.value = ''
  try {
    await moderateAdminNewsComment(id, status, form.value.locale)
    await loadComments()
  } catch {
    errorMessage.value = 'No se pudo actualizar el estado del comentario.'
  } finally {
    moderatingCommentId.value = ''
  }
}

const hydrateAuthor = async () => {
  try {
    const account = await withTimeout(getMe().catch(() => null), 6000).catch(() => null)
    me.value = account ? toAccount(account) : null
    if (!isEditing.value) ensureDefaultAuthor()
  } catch {
    /* form stays usable */
  }
}

const load = async () => {
  loading.value = true
  isDirty.value = false
  allowLeaveOnce = false
  closeLeaveModal()
  errorMessage.value = ''
  try {
    if (props.postId) {
      form.value.locale = props.newsLocale === 'en' ? 'en' : 'es'
      const post = await withTimeout(getAdminNewsPost(props.postId, form.value.locale), 10000)
      slugManual.value = true
      form.value = {
        locale: post.locale === 'en' ? 'en' : 'es',
        title: post.title || '',
        slug: post.slug || '',
        esSlug: post.locale === 'en' ? post.altSlug || '' : post.slug || '',
        enSlug: post.locale === 'en' ? post.slug || '' : post.altSlug || '',
        excerpt: post.excerpt || '',
        content: post.content || '',
        coverUrl: post.coverUrl || '',
        coverCaption: post.coverCaption || '',
        coverAlt: post.coverAlt || '',
        status:
          post.status === 'scheduled'
            ? 'scheduled'
            : post.status === 'publish'
              ? 'publish'
              : post.status === 'hidden'
                ? 'hidden'
                : 'draft',
        commentsMode:
          post.commentsMode === 'disabled' || post.commentsMode === 'moderated'
            ? post.commentsMode
            : 'open',
        featured: Boolean(post.featured),
        publishedAt: post.publishedAt ? toLocalInput(post.publishedAt) : nowLocalInput(),
        categoryIds: (post.categoryIds || []).map((id: string | number) => String(id)),
        wpAuthorId: post.wpAuthorId ? String(post.wpAuthorId) : '',
        tags: Array.isArray(post.tags) ? post.tags.map((item: string) => String(item)) : [],
        attachments: Array.isArray(post.attachments) ? post.attachments : [],
        sources: Array.isArray(post.sources)
          ? post.sources.map((item: { label?: string; url?: string }) => ({
              label: String(item?.label || ''),
              url: String(item?.url || ''),
            }))
          : [],
      }
      loading.value = false
      await nextTick()
      markClean()
      void hydrateAuthor()
      void Promise.all([loadLookups(form.value.locale), loadComments()])
    } else {
      form.value.locale = props.newsLocale === 'en' ? 'en' : 'es'
      slugManual.value = false
      comments.value = []
      try {
        const raw = sessionStorage.getItem(draftKey())
        if (raw) {
          const draft = JSON.parse(raw)
          form.value = {
            ...form.value,
            ...draft,
            locale: form.value.locale,
            publishedAt: draft.publishedAt || nowLocalInput(),
          }
          if (draft.esSlug || draft.enSlug || draft.slug) slugManual.value = true
        } else if (!form.value.publishedAt) {
          form.value.publishedAt = nowLocalInput()
        }
      } catch {
        if (!form.value.publishedAt) form.value.publishedAt = nowLocalInput()
      }
      loading.value = false
      await Promise.all([hydrateAuthor(), loadLookups(form.value.locale)])
      await nextTick()
      markClean()
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo cargar el formulario.'
    loading.value = false
    await nextTick()
    markClean()
  }
}

watch(
  () => form.value.title,
  (title) => {
    if (isEditing.value || slugManual.value) return
    const next = slugify(title)
    form.value.slug = next
    if (form.value.locale === 'en') form.value.enSlug = next
    else form.value.esSlug = next
  },
)

const onPrimarySlugInput = (event: Event) => {
  slugManual.value = true
  primarySlug.value = (event.target as HTMLInputElement).value
}

watch(
  () => form.value.locale,
  async (locale, previous) => {
    if (locale === previous || isEditing.value) return
    await loadLookups(locale)
    form.value.categoryIds = []
    form.value.wpAuthorId = ''
    ensureDefaultAuthor()
  },
)

const addTag = (name?: string) => {
  const value = String(name || tagDraft.value).trim()
  if (!value) return
  if (!form.value.tags.some((item) => item.toLowerCase() === value.toLowerCase())) {
    form.value.tags = [...form.value.tags, value]
  }
  tagDraft.value = ''
  tagHits.value = []
}

const removeTag = (name: string) => {
  form.value.tags = form.value.tags.filter((item) => item !== name)
}

const searchTags = async (query: string) => {
  const q = query.trim()
  if (!q) {
    tagHits.value = []
    return
  }
  try {
    const rows = await getAdminNewsTags(form.value.locale, q)
    tagHits.value = (Array.isArray(rows) ? rows : []).filter(
      (item: { name: string }) => !form.value.tags.includes(item.name),
    )
  } catch {
    tagHits.value = []
  }
}

watch(tagDraft, (value) => {
  if (tagTimer) clearTimeout(tagTimer)
  tagTimer = setTimeout(() => searchTags(value), 220)
})

const uploadCoverWithRetry = async (file: File) => {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withTimeout(uploadAdminImage('news-cover', file), 45000)
    } catch (error) {
      lastError = error
      if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)))
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No se pudo subir la portada.')
}

const coverNameFromTitle = () =>
  slugifyImageBase(form.value.title || primarySlug.value || form.value.slug, 'portada-noticia')

const applyCoverFile = async (file?: File | null) => {
  if (!file || !file.type.startsWith('image/')) return
  uploading.value = true
  errorMessage.value = ''
  const bodyBefore = form.value.content
  try {
    const titleName = coverNameFromTitle()
    const optimized = await compressImageFile(file, {
      maxEdge: 1600,
      targetBytes: 220_000,
      fileNameBase: titleName,
    })
    // Keep previous remote cover until the new one succeeds; only swap local preview.
    if (coverObjectUrl) {
      URL.revokeObjectURL(coverObjectUrl)
      coverObjectUrl = ''
    }
    pendingCoverFile = optimized
    coverObjectUrl = URL.createObjectURL(optimized)
    coverPreview.value = coverObjectUrl
    // Portada SEO: el alt toma el título de la noticia.
    if (form.value.title.trim()) {
      form.value.coverAlt = form.value.title.trim()
    } else if (!form.value.coverAlt.trim()) {
      form.value.coverAlt = titleName
    }
    const uploaded = await uploadCoverWithRetry(optimized)
    const remote = uploaded.path || uploaded.url || ''
    if (!remote) throw new Error('La subida no devolvió URL.')
    form.value.coverUrl = remote
    // Drop local blob preview only after remote URL is assigned; keep pending as save fallback
    // until the next successful remote assignment is confirmed by keeping pending until clear.
    if (coverObjectUrl) {
      URL.revokeObjectURL(coverObjectUrl)
      coverObjectUrl = ''
    }
    coverPreview.value = ''
    pendingCoverFile = null
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? `Portada: ${error.message}. Se mantiene la vista previa local y se reintentará al guardar.`
        : 'No se pudo subir la portada. Se reintentará al guardar.'
  } finally {
    // Cover upload must never wipe the article body (prompt/form races).
    if (!form.value.content?.trim() && bodyBefore?.trim()) {
      form.value.content = bodyBefore
    }
    uploading.value = false
  }
}

const uploadCover = async (event: Event) => {
  const input = event.target as HTMLInputElement
  await applyCoverFile(input.files?.[0])
  input.value = ''
}

const onCoverDrag = (event: DragEvent, active: boolean) => {
  event.preventDefault()
  event.stopPropagation()
  coverDragging.value = active
}

const onCoverDrop = async (event: DragEvent) => {
  event.preventDefault()
  event.stopPropagation()
  coverDragging.value = false
  const file = Array.from(event.dataTransfer?.files || []).find((item) => item.type.startsWith('image/'))
  await applyCoverFile(file)
}

const uploadAttachment = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (!files.length) return
  uploadingFile.value = true
  errorMessage.value = ''
  const bodyBefore = form.value.content
  try {
    for (const file of files) {
      if (file.type.startsWith('video/') && file.size > NEWS_VIDEO_MAX_BYTES) {
        throw new Error(
          `El video pesa ${(file.size / (1024 * 1024)).toFixed(1)} MB. El máximo es ${Math.round(NEWS_VIDEO_MAX_BYTES / (1024 * 1024))} MB.`,
        )
      }
      let prepared = file
      if (file.type.startsWith('image/') && !file.type.includes('gif')) {
        prepared = await compressImageFile(file, {
          maxEdge: 1600,
          targetBytes: 220_000,
          fileNameBase: `${coverNameFromTitle()}-${form.value.attachments.length + 1}`,
        })
      } else if (file.type.startsWith('video/') && file.size > NEWS_VIDEO_SOFT_BYTES) {
        prepared = await compressVideoFile(file, {
          targetBytes: NEWS_VIDEO_SOFT_BYTES,
          maxWidth: 1280,
        })
      }
      let uploaded: { path?: string; url?: string } | null = null
      let lastError: unknown
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          uploaded = await withTimeout(uploadAdminImage('news-file', prepared), 120000)
          break
        } catch (error) {
          lastError = error
          if (attempt === 0) await new Promise((r) => setTimeout(r, 400))
        }
      }
      if (!uploaded) throw lastError instanceof Error ? lastError : new Error('No se pudo subir el adjunto.')
      const url = uploaded.path || uploaded.url || ''
      if (!url) continue
      form.value.attachments = [
        ...form.value.attachments,
        {
          url,
          name: prepared.name || file.name,
          type: fileKind({ type: prepared.type || file.type, name: prepared.name || file.name, url }),
        },
      ]
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo subir el adjunto.'
  } finally {
    if (!form.value.content?.trim() && bodyBefore?.trim()) {
      form.value.content = bodyBefore
    }
    uploadingFile.value = false
    input.value = ''
  }
}

const removeAttachment = (url: string) => {
  form.value.attachments = form.value.attachments.filter((item) => item.url !== url)
}

const removeComment = async (id: string) => {
  try {
    await deleteAdminNewsComment(id, form.value.locale)
    await loadComments()
  } catch {
    errorMessage.value = 'No se pudo borrar el comentario.'
  }
}

const save = async () => {
  saving.value = true
  errorMessage.value = ''
  successMessage.value = ''
  if (pendingCoverFile && !form.value.coverUrl) {
    try {
      const optimized = await compressImageFile(pendingCoverFile, {
        maxEdge: 1600,
        targetBytes: 220_000,
        fileNameBase: coverNameFromTitle(),
      })
      const uploaded = await uploadAdminImage('news-cover', optimized)
      const remote = uploaded.path || uploaded.url || ''
      if (remote) {
        form.value.coverUrl = remote
        clearCoverPreview()
      }
    } catch {
      errorMessage.value = 'No se pudo subir la portada. Revisa la conexión e inténtalo otra vez.'
      saving.value = false
      return
    }
  }
  const body = {
    locale: form.value.locale,
    title: form.value.title,
    slug: (form.value.locale === 'en' ? form.value.enSlug : form.value.esSlug) || form.value.slug || undefined,
    altSlug: form.value.locale === 'en' ? form.value.esSlug : form.value.enSlug,
    excerpt: form.value.excerpt || '',
    content: form.value.content || '',
    coverUrl: form.value.coverUrl || undefined,
    coverCaption: form.value.coverCaption.trim(),
    coverAlt: form.value.coverAlt.trim() || form.value.title || '',
    status: form.value.status,
    commentsMode: form.value.commentsMode,
    featured: Boolean(form.value.featured),
    publishedAt: form.value.publishedAt ? new Date(form.value.publishedAt).toISOString() : undefined,
    categoryIds: form.value.categoryIds || [],
    tags: form.value.tags || [],
    attachments: form.value.attachments || [],
    sources: (form.value.sources || [])
      .map((item) => ({ label: String(item.label || '').trim(), url: String(item.url || '').trim() }))
      .filter((item) => item.url),
    authorUserId: selectedAuthor.value?.linkedUserId || undefined,
    wpAuthorId: form.value.wpAuthorId ? Number(form.value.wpAuthorId) : undefined,
  }
  try {
    if (isEditing.value && props.postId) {
      await updateAdminNewsPost(props.postId, body)
      successMessage.value = 'Noticia actualizada.'
      markClean()
      window.dispatchEvent(new Event('nmm:news-home-stale'))
    } else {
      const created = await createAdminNewsPost(body)
      successMessage.value = 'Noticia creada.'
      try {
        sessionStorage.removeItem(draftKey())
      } catch {
        /* ignore */
      }
      markClean()
      allowLeaveOnce = true
      window.dispatchEvent(new Event('nmm:news-home-stale'))
      const db = form.value.locale === 'en' ? 'en/' : ''
      window.history.pushState({}, '', `/es/admin/noticias/${db}${created.id}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo guardar la noticia.'
  } finally {
    saving.value = false
  }
}

watch(() => [props.postId, props.newsLocale] as const, load, { immediate: true })
watch(
  form,
  (value) => {
    refreshDirty()
    if (isEditing.value || loading.value) return
    try {
      sessionStorage.setItem(draftKey(), JSON.stringify(value))
    } catch {
      /* ignore quota */
    }
  },
  { deep: true },
)
onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('click', onCaptureNavClick, true)
})
onUnmounted(() => {
  if (tagTimer) clearTimeout(tagTimer)
  clearCoverPreview()
  window.removeEventListener('beforeunload', onBeforeUnload)
  document.removeEventListener('click', onCaptureNavClick, true)
})
</script>

<template>
  <section class="na-form">
    <p v-if="successMessage" class="na-ok">{{ successMessage }}</p>
    <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
    <div v-if="loading" class="na-form-loading" role="status" aria-live="polite">
      <span class="na-load-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span class="na-form-loading-copy">Cargando formulario…</span>
    </div>
    <form v-show="!loading" class="na-form-grid" @submit.prevent>
      <article class="na-card na-form-main">
        <label class="na-title-field">
          <span>{{ form.locale === 'en' ? 'Title (English)' : 'Título (Español)' }}</span>
          <input
            v-model="form.title"
            class="na-title-input"
            required
            maxlength="220"
            :placeholder="form.locale === 'en' ? 'Add English title' : 'Añadir título en español'"
          />
        </label>
        <label class="na-dek-field">
          <span>Subtítulo (h2) · opcional</span>
          <textarea
            v-model="form.excerpt"
            rows="2"
            maxlength="320"
            :placeholder="
              form.locale === 'en'
                ? 'Optional subtitle under the title. Leave empty to hide.'
                : 'Opcional. Solo aparece debajo del título si lo escribes aquí.'
            "
          />
          <small>Solo se muestra en la nota si lo agregas. No se genera solo.</small>
        </label>
        <label class="na-slug-field">
          URL {{ form.locale === 'en' ? '(English)' : '(Español)' }}
          <div class="na-url-line">
            <input
              :value="primarySlug"
              maxlength="180"
              :placeholder="form.locale === 'en' ? 'from-the-title' : 'desde-el-titulo'"
              @input="onPrimarySlugInput"
            />
          </div>
          <small>{{ primaryHref }}</small>
        </label>
        <NewsRichEditor
          v-model="form.content"
          :default-alt="form.title"
          :categories="visibleCategories"
          :tags="tagOptions"
        />
      </article>

      <aside class="na-form-side">
        <article class="na-card">
          <span class="kicker">Publicación</span>
          <p class="na-locale-badge">
            Solo {{ localeLabel }} ·
            <b>{{ form.locale === 'en' ? 'musicmundial_en' : 'musicmundial_es' }}</b>
          </p>
          <p class="na-help">
            Español e inglés son bases distintas. Esta nota no afecta al otro idioma.
          </p>
          <label>
            Estado
            <select v-model="form.status">
              <option value="draft">Borrador</option>
              <option value="publish">Publicada</option>
              <option value="scheduled">Programada</option>
              <option value="hidden">Oculta (404 para el público)</option>
            </select>
          </label>
          <label>
            Fecha
            <input v-model="form.publishedAt" type="datetime-local" />
          </label>
          <label class="na-check">
            <input v-model="form.featured" type="checkbox" />
            Destacada en portada
          </label>
        </article>

        <article class="na-card na-cover-card">
          <span class="kicker">Portada</span>
          <div
            class="na-cover-drop"
            :class="{ 'is-dragging': coverDragging, 'has-cover': Boolean(coverSrc) }"
            @dragenter="onCoverDrag($event, true)"
            @dragover="onCoverDrag($event, true)"
            @dragleave="onCoverDrag($event, false)"
            @drop="onCoverDrop"
          >
            <label class="na-file na-cover-upload">
              {{
                uploading
                  ? 'Subiendo…'
                  : coverDragging
                    ? 'Suelta la imagen aquí'
                    : coverSrc
                      ? 'Cambiar imagen'
                      : 'Arrastra una imagen o haz clic'
              }}
              <input type="file" accept="image/jpeg,image/png,image/webp" @change="uploadCover" />
            </label>
            <div v-if="coverSrc" class="na-cover-box">
              <img class="na-cover-preview" :src="coverSrc" :alt="form.coverAlt || form.title || ''" />
            </div>
            <p v-else class="na-help">
              Sube la foto original (JPG, PNG o WebP). Se reduce sola a peso web (~220 KB) y toma el nombre del título.
            </p>
          </div>
          <p v-if="coverPreview && !form.coverUrl" class="na-help">Vista previa local · se sube al servidor al guardar.</p>
          <label class="na-cover-seo">
            Banner en portada (opcional)
            <input
              v-model="form.coverCaption"
              maxlength="180"
              placeholder="Solo si quieres el texto sobre la foto. Déjalo vacío para no mostrarlo."
            />
            <small class="na-help">Si no escribes nada, la portada sale sin banner.</small>
          </label>
          <label>
            Texto alternativo (SEO)
            <input v-model="form.coverAlt" :placeholder="form.title || 'Título de la noticia'" />
          </label>
        </article>

        <article class="na-card">
          <span class="kicker">Autor</span>
          <p class="na-help">Pulsa el autor para cambiar quién firma esta noticia.</p>
          <button
            type="button"
            class="na-author-chip na-author-open"
            :disabled="!canChangeAuthor || lookupsLoading"
            @click="openAuthorPicker"
          >
            <img v-if="selectedAuthor?.photoUrl" :src="selectedAuthor.photoUrl" alt="" />
            <span v-else class="ph">{{ (selectedAuthor?.name || 'A').slice(0, 1) }}</span>
            <div>
              <b>{{ lookupsLoading ? 'Cargando autores…' : selectedAuthor?.name || 'Elegir autor' }}</b>
              <small v-if="selectedAuthor">
                {{ selectedAuthor.email || 'Autor de noticias' }}
                ·
                {{ selectedAuthor.linkedUserId ? 'Cuenta VMM vinculada' : 'Sin cuenta VMM' }}
                · {{ selectedAuthor.postCount }} notas
              </small>
              <small v-else>Se abre la lista de autores</small>
            </div>
            <span v-if="canChangeAuthor" class="na-author-change">Cambiar</span>
          </button>
        </article>

        <article class="na-card">
          <span class="kicker">Secciones · {{ localeLabel }}</span>
          <p v-if="lookupsLoading && !visibleCategories.length" class="na-help">Cargando secciones…</p>
          <p v-else-if="!visibleCategories.length" class="na-help">
            No hay secciones en {{ localeLabel }} ({{ form.locale === 'en' ? 'musicmundial_en' : 'musicmundial_es' }}).
            Créalas en Categorías del menú.
          </p>
          <template v-else>
            <p class="na-help">Solo se muestran las secciones de esta nota. Abre el selector para añadir o quitar.</p>
            <div v-if="selectedCategories.length" class="na-cat-selected">
              <button
                v-for="cat in selectedCategories"
                :key="cat.id"
                type="button"
                class="na-tag na-cat-chip"
                :title="`Quitar ${cat.name}`"
                @click="removeCategory(cat.id)"
              >
                {{ cat.name }} ×
              </button>
            </div>
            <p v-else class="na-help">Todavía no hay secciones en esta nota.</p>
            <button
              type="button"
              class="na-btn na-cat-open"
              :disabled="lookupsLoading"
              @click="openCategoryPicker"
            >
              Agregar secciones
            </button>
          </template>
        </article>

        <article class="na-card">
          <span class="kicker">Tags</span>
          <div class="na-tag-list">
            <button v-for="tag in form.tags" :key="tag" type="button" class="na-tag" @click="removeTag(tag)">
              {{ tag }} ×
            </button>
          </div>
          <label>
            Añadir tag
            <input
              v-model="tagDraft"
              maxlength="80"
              placeholder="Taylor Swift, BLACKPINK…"
              @keydown.enter.prevent="addTag()"
            />
          </label>
          <div v-if="tagHits.length" class="na-user-hits">
            <button v-for="hit in tagHits" :key="hit.name" type="button" @click="addTag(hit.name)">
              <span>
                <b>{{ hit.name }}</b>
                <small v-if="hit.postCount">{{ hit.postCount }} notas</small>
              </span>
            </button>
          </div>
        </article>

        <article class="na-card">
          <span class="kicker">Adjuntos</span>
          <p class="na-help">Imágenes, GIF y videos. También puedes insertarlos en el contenido.</p>
          <div v-if="form.attachments.length" class="na-attach-grid">
            <figure v-for="file in form.attachments" :key="file.url">
              <video v-if="file.type === 'video'" :src="file.url" controls playsinline />
              <img v-else :src="file.url" :alt="file.name" />
              <button type="button" @click="removeAttachment(file.url)">Quitar</button>
            </figure>
          </div>
          <label class="na-file">
            {{ uploadingFile ? 'Subiendo…' : 'Subir imagen, GIF o video' }}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
              multiple
              @change="uploadAttachment"
            />
          </label>
        </article>

        <article class="na-card">
          <span class="kicker">Fuentes (Sources)</span>
          <p class="na-help">
            Enlaces editoriales al final de la nota y como <code>citation</code> en el JSON-LD. Misma pestaña, sin nofollow.
          </p>
          <div class="na-sources-list">
            <div v-for="(source, index) in form.sources" :key="index" class="na-sources-row">
              <input v-model="source.label" type="text" maxlength="160" placeholder="Etiqueta (ej. Billboard)" />
              <input v-model="source.url" type="url" maxlength="300" placeholder="https://" />
              <button class="na-btn danger" type="button" @click="form.sources.splice(index, 1)">Quitar</button>
            </div>
          </div>
          <button
            class="na-btn"
            type="button"
            @click="form.sources.push({ label: '', url: '' })"
          >
            + Agregar fuente
          </button>
        </article>

        <article class="na-card">
          <span class="kicker">Comentarios de esta nota</span>
          <label class="na-field">
            <span>Visibilidad y moderación</span>
            <select
              v-model="form.commentsMode"
              :disabled="savingCommentsMode"
              @change="onCommentsModeChange"
            >
              <option value="open">Abiertos (se publican al instante)</option>
              <option value="moderated">Moderados (revisar manualmente aquí)</option>
              <option value="disabled">Ocultos (no se muestran en la nota)</option>
            </select>
          </label>
          <p class="na-help" style="margin-top: 4px">
            <template v-if="form.commentsMode === 'disabled'">
              La caja de comentarios está oculta en esta noticia y nadie puede comentar.
            </template>
            <template v-else-if="form.commentsMode === 'moderated'">
              Los comentarios nuevos quedan pendientes y solo aparecen aquí para que los apruebes.
            </template>
            <template v-else>
              Los usuarios pueden comentar y se publican al instante.
            </template>
          </p>

          <template v-if="isEditing">
            <div class="na-comment-tabs">
              <button
                type="button"
                class="na-comment-tab"
                :class="{ on: commentFilter === 'pending' }"
                @click="commentFilter = 'pending'"
              >
                Pendientes ({{ commentCounts.pending }})
              </button>
              <button
                type="button"
                class="na-comment-tab"
                :class="{ on: commentFilter === 'approved' }"
                @click="commentFilter = 'approved'"
              >
                Aprobados ({{ commentCounts.approved }})
              </button>
              <button
                type="button"
                class="na-comment-tab"
                :class="{ on: commentFilter === 'all' }"
                @click="commentFilter = 'all'"
              >
                Todos ({{ commentCounts.all }})
              </button>
            </div>
            <p v-if="!filteredComments.length" class="na-help">
              {{
                commentFilter === 'pending'
                  ? 'No hay comentarios pendientes en esta nota.'
                  : 'Todavía no hay comentarios en esta vista.'
              }}
            </p>
            <ul v-else class="na-comment-list">
              <li v-for="item in filteredComments" :key="item.id">
                <div class="na-comment-body">
                  <div class="na-comment-meta">
                    <b>{{ item.authorName }}</b>
                    <span class="na-comment-pill" :data-status="item.status || 'approved'">
                      {{
                        item.status === 'pending'
                          ? 'Pendiente'
                          : item.status === 'rejected'
                            ? 'Rechazado'
                            : 'Aprobado'
                      }}
                    </span>
                  </div>
                  <p>{{ item.body }}</p>
                  <div class="na-comment-actions">
                    <button
                      v-if="item.status !== 'approved'"
                      type="button"
                      class="na-btn-mini ok"
                      :disabled="moderatingCommentId === item.id"
                      @click="setCommentStatus(item.id, 'approved')"
                    >
                      Aprobar
                    </button>
                    <button
                      v-if="item.status !== 'rejected'"
                      type="button"
                      class="na-btn-mini warn"
                      :disabled="moderatingCommentId === item.id"
                      @click="setCommentStatus(item.id, 'rejected')"
                    >
                      Rechazar
                    </button>
                    <button
                      type="button"
                      class="na-btn-mini"
                      :disabled="moderatingCommentId === item.id"
                      @click="removeComment(item.id)"
                    >
                      Borrar
                    </button>
                  </div>
                </div>
              </li>
            </ul>
          </template>
        </article>

      </aside>
    </form>
    <div v-if="!loading" class="na-form-savebar">
      <button class="na-btn solid" type="button" :disabled="saving" @click="save">
        {{ saving ? 'Guardando…' : isEditing ? 'Guardar cambios' : 'Crear noticia' }}
      </button>
      <button type="button" class="na-btn" @click="requestLeave('/es/admin/noticias')">Volver</button>
    </div>

    <div v-if="leaveOpen" class="na-modal" @click.self="closeLeaveModal">
      <div class="na-modal-card" role="dialog" aria-modal="true" aria-labelledby="na-leave-title">
        <h3 id="na-leave-title">¿Salir sin guardar?</h3>
        <p>
          Hay cambios sin guardar (incluye el texto del artículo). Si sales ahora,
          <b>se puede perder lo que escribiste</b>.
        </p>
        <div class="na-form-actions" style="margin-top: 8px">
          <button type="button" class="na-btn solid" @click="closeLeaveModal">Seguir editando</button>
          <button type="button" class="na-btn danger" @click="confirmLeave">Salir sin guardar</button>
        </div>
      </div>
    </div>
    <div v-if="authorPickerOpen" class="na-modal" @click.self="authorPickerOpen = false" @keydown.esc="authorPickerOpen = false">
      <div class="na-modal-card na-author-picker" role="dialog" aria-modal="true" aria-labelledby="na-author-pick-title">
        <div class="na-modal-head">
          <h2 id="na-author-pick-title">Elegir autor</h2>
          <button type="button" class="na-modal-close" aria-label="Cerrar" @click="authorPickerOpen = false">×</button>
        </div>
        <input
          v-model="authorQuery"
          class="na-author-search"
          type="search"
          placeholder="Buscar por nombre, correo o bio…"
        />
        <p v-if="!filteredAuthors.length" class="na-help">No hay autores que coincidan.</p>
        <div v-else class="na-author-grid">
          <button
            v-for="item in filteredAuthors"
            :key="item.id"
            type="button"
            class="na-author-card"
            :class="{ on: String(item.id) === String(form.wpAuthorId) }"
            @click="pickAuthor(item)"
          >
            <img v-if="item.photoUrl" class="na-author-card-photo" :src="item.photoUrl" alt="" />
            <span v-else class="na-author-card-photo ph">{{ (item.name || 'A').slice(0, 1) }}</span>
            <div class="na-author-card-body">
              <h3>{{ item.name }}</h3>
              <small>{{ item.email || 'Sin correo' }}</small>
              <p v-if="item.bio" class="na-author-bio">{{ item.bio }}</p>
              <div class="na-author-card-meta">
                <span class="na-chip">{{ Number(item.postCount || 0).toLocaleString('es') }} notas</span>
                <span class="na-chip" :class="{ on: Boolean(item.linkedUserId) }">
                  {{ item.linkedUserId ? 'Cuenta VMM' : 'Sin cuenta VMM' }}
                </span>
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
    <div
      v-if="categoryPickerOpen"
      class="na-modal"
      @click.self="closeCategoryPicker"
      @keydown.esc="closeCategoryPicker"
    >
      <div class="na-modal-card na-category-picker" role="dialog" aria-modal="true" aria-labelledby="na-cat-pick-title">
        <div class="na-modal-head">
          <h2 id="na-cat-pick-title">Elegir secciones</h2>
          <button type="button" class="na-modal-close" aria-label="Cerrar" @click="closeCategoryPicker">×</button>
        </div>
        <p class="na-help">Marca solo las secciones que necesita esta nota. El resto no aparece en el panel.</p>
        <input
          v-model="categoryQuery"
          class="na-author-search"
          type="search"
          placeholder="Buscar sección…"
        />
        <p v-if="!filteredPickerCategories.length" class="na-help">No hay secciones que coincidan.</p>
        <div v-else class="na-cat-picker-list">
          <label
            v-for="cat in filteredPickerCategories"
            :key="cat.id"
            class="na-check na-cat-picker-item"
            :class="{ on: isCategoryDrafted(cat.id) }"
          >
            <input
              type="checkbox"
              :checked="isCategoryDrafted(cat.id)"
              @change="toggleCategoryDraft(cat.id)"
            />
            <span>
              <b>{{ cat.name }}</b>
              <small>{{ cat.slug }}</small>
            </span>
          </label>
        </div>
        <div class="na-form-actions na-cat-picker-actions">
          <button type="button" class="na-btn" @click="closeCategoryPicker">Cancelar</button>
          <button type="button" class="na-btn solid" @click="applyCategoryPicker">
            Usar {{ categoryDraftIds.length }} sección{{ categoryDraftIds.length === 1 ? '' : 'es' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
