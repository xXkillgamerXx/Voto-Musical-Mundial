<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  bulkAdminNewsComments,
  deleteAdminNewsComment,
  getAdminNewsComments,
  getAdminNewsPost,
  hideAllAdminNewsPostComments,
  moderateAdminNewsComment,
  updateAdminNewsPostCommentsMode,
} from '../../../src/services/api/adminApi'

type CommentsMode = 'open' | 'moderated' | 'disabled'
type StatusTab = 'pending' | 'approved' | 'rejected' | 'all'
type CommentItem = {
  id: string
  authorName?: string
  authorUsername?: string
  authorPhotoUrl?: string
  body?: string
  gif?: { url?: string; title?: string } | null
  status?: 'pending' | 'approved' | 'rejected'
  createdAt?: string
}

const PAGE_SIZE = 20

const props = defineProps<{
  postId: string
  newsLocale: 'es' | 'en'
}>()

const modeOptions: Array<{ value: CommentsMode; label: string }> = [
  { value: 'open', label: 'Libres' },
  { value: 'moderated', label: 'Con aprobación' },
  { value: 'disabled', label: 'Desactivados' },
]

const postTitle = ref('')
const postStatus = ref('')
const commentsMode = ref<CommentsMode>('open')
const statusFilter = ref<StatusTab>('all')
const items = ref<CommentItem[]>([])
const counts = ref({ all: 0, pending: 0, approved: 0, rejected: 0 })
const page = ref(1)
const totalPages = ref(1)
const total = ref(0)
const selectedIds = ref<string[]>([])
const loading = ref(true)
const modeBusy = ref(false)
const hideBusy = ref(false)
const bulkBusy = ref(false)
const busyId = ref('')
const errorMessage = ref('')
const okMessage = ref('')
const initialized = ref(false)

const listHref = computed(() => '/es/admin/noticias')
const editHref = computed(() => `/es/admin/noticias/${props.newsLocale === 'en' ? 'en/' : ''}${props.postId}`)
const visibleTotal = computed(() => counts.value.approved + counts.value.pending)

const modeHint = computed(() => {
  if (commentsMode.value === 'moderated') return 'Con aprobación: los comentarios nuevos esperan tu OK antes de mostrarse.'
  if (commentsMode.value === 'disabled') return 'Desactivados: la caja de comentarios está oculta y nadie puede comentar.'
  return 'Libres: los comentarios se publican al instante.'
})

const allOnPageSelected = computed(
  () => items.value.length > 0 && items.value.every((item) => selectedIds.value.includes(item.id)),
)

const statusTabs = computed(() => {
  const tabs: Array<{ key: StatusTab; label: string; count: number; tone: string }> = [
    { key: 'pending', label: 'Pendientes', count: counts.value.pending, tone: 'amber' },
    { key: 'approved', label: 'Visibles', count: counts.value.approved, tone: 'emerald' },
    { key: 'rejected', label: 'Ocultos', count: counts.value.rejected, tone: 'red' },
    { key: 'all', label: 'Todos', count: counts.value.all, tone: 'slate' },
  ]
  if (commentsMode.value !== 'moderated' && !counts.value.pending) {
    return tabs.filter((tab) => tab.key !== 'pending')
  }
  return tabs
})

const flashOk = (msg: string) => {
  okMessage.value = msg
  window.setTimeout(() => {
    if (okMessage.value === msg) okMessage.value = ''
  }, 3000)
}

const formatDate = (value?: string) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(props.newsLocale === 'en' ? 'en' : 'es', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const initialOf = (name?: string) => String(name || 'U').trim().charAt(0).toUpperCase() || 'U'

const loadPostTitle = async () => {
  try {
    const post = await getAdminNewsPost(props.postId, props.newsLocale)
    postTitle.value = String(post?.title || '')
    postStatus.value = String(post?.status || '')
  } catch {
    postTitle.value = `Nota #${props.postId}`
  }
}

const loadComments = async () => {
  if (!props.postId) return
  loading.value = true
  errorMessage.value = ''
  try {
    const payload = await getAdminNewsComments(
      props.postId,
      props.newsLocale,
      statusFilter.value,
      page.value,
      PAGE_SIZE,
    )
    items.value = Array.isArray(payload?.items) ? payload.items : []
    if (payload?.commentsMode && ['open', 'moderated', 'disabled'].includes(payload.commentsMode)) {
      commentsMode.value = payload.commentsMode
    }
    counts.value = {
      all: Number(payload?.counts?.all || 0),
      pending: Number(payload?.counts?.pending || 0),
      approved: Number(payload?.counts?.approved || 0),
      rejected: Number(payload?.counts?.rejected || 0),
    }
    total.value = Number(payload?.total || 0)
    totalPages.value = Math.max(1, Number(payload?.totalPages || 1))
    // Si se borró la última página, volver a la anterior.
    if (!items.value.length && page.value > totalPages.value) {
      page.value = totalPages.value
      await loadComments()
      return
    }
    selectedIds.value = selectedIds.value.filter((id) => items.value.some((item) => item.id === id))
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudieron cargar los comentarios.'
  } finally {
    loading.value = false
  }
}

const setTab = (key: StatusTab) => {
  if (statusFilter.value === key) return
  statusFilter.value = key
  page.value = 1
  selectedIds.value = []
  void loadComments()
}

const goPage = (next: number) => {
  const clamped = Math.min(Math.max(1, next), totalPages.value)
  if (clamped === page.value) return
  page.value = clamped
  selectedIds.value = []
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  void loadComments()
}

const changeMode = async (nextMode: CommentsMode) => {
  if (nextMode === commentsMode.value || modeBusy.value) return
  modeBusy.value = true
  errorMessage.value = ''
  try {
    await updateAdminNewsPostCommentsMode(props.postId, nextMode, props.newsLocale)
    commentsMode.value = nextMode
    flashOk('Modo de comentarios actualizado.')
    if (nextMode !== 'moderated' && statusFilter.value === 'pending' && !counts.value.pending) {
      statusFilter.value = 'all'
      page.value = 1
    }
    await loadComments()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo cambiar el modo de comentarios.'
  } finally {
    modeBusy.value = false
  }
}

const hideAll = async () => {
  if (!visibleTotal.value || hideBusy.value) return
  const ok = window.confirm(
    `Se ocultarán ${visibleTotal.value} comentarios de "${postTitle.value}". Dejarán de verse al público. ¿Continuar?`,
  )
  if (!ok) return
  hideBusy.value = true
  errorMessage.value = ''
  try {
    const result = await hideAllAdminNewsPostComments(props.postId, props.newsLocale)
    flashOk(`${result?.hidden ?? 0} comentarios ocultados.`)
    selectedIds.value = []
    await loadComments()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudieron ocultar los comentarios.'
  } finally {
    hideBusy.value = false
  }
}

const setStatus = async (item: CommentItem, status: 'approved' | 'rejected') => {
  busyId.value = item.id
  errorMessage.value = ''
  try {
    await moderateAdminNewsComment(item.id, status, props.newsLocale)
    flashOk(status === 'approved' ? 'Comentario aprobado y visible.' : 'Comentario ocultado.')
    await loadComments()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo actualizar el comentario.'
  } finally {
    busyId.value = ''
  }
}

const removeItem = async (item: CommentItem) => {
  if (!window.confirm('¿Eliminar este comentario de forma permanente?')) return
  busyId.value = item.id
  errorMessage.value = ''
  try {
    await deleteAdminNewsComment(item.id, props.newsLocale)
    flashOk('Comentario eliminado.')
    await loadComments()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo eliminar el comentario.'
  } finally {
    busyId.value = ''
  }
}

const toggleSelected = (id: string) => {
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((v) => v !== id)
    : [...selectedIds.value, id]
}

const toggleSelectAll = () => {
  selectedIds.value = allOnPageSelected.value ? [] : items.value.map((item) => item.id)
}

const runBulk = async (action: 'approve' | 'reject' | 'delete') => {
  if (!selectedIds.value.length || bulkBusy.value) return
  if (action === 'delete' && !window.confirm(`¿Eliminar ${selectedIds.value.length} comentarios de forma permanente?`)) {
    return
  }
  bulkBusy.value = true
  errorMessage.value = ''
  try {
    const count = selectedIds.value.length
    await bulkAdminNewsComments([...selectedIds.value], action, props.newsLocale)
    selectedIds.value = []
    const labels = { approve: 'aprobados', reject: 'ocultados', delete: 'eliminados' }
    flashOk(`${count} comentarios ${labels[action]}.`)
    await loadComments()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo completar la acción masiva.'
  } finally {
    bulkBusy.value = false
  }
}

watch(
  () => [props.postId, props.newsLocale] as const,
  async () => {
    if (!initialized.value) return
    statusFilter.value = 'all'
    page.value = 1
    selectedIds.value = []
    await Promise.all([loadPostTitle(), loadComments()])
    if ((commentsMode.value === 'moderated' || counts.value.pending > 0) && statusFilter.value !== 'pending') {
      statusFilter.value = 'pending'
      page.value = 1
      await loadComments()
    }
  },
)

onMounted(async () => {
  initialized.value = true
  await Promise.all([loadPostTitle(), loadComments()])
  // Con aprobación o con pendientes, abrir directamente en Pendientes.
  if ((commentsMode.value === 'moderated' || counts.value.pending > 0) && statusFilter.value !== 'pending') {
    statusFilter.value = 'pending'
    page.value = 1
    await loadComments()
  }
})
</script>

<template>
  <section class="na-cm-page">
    <div class="na-cm-topbar">
      <a class="na-btn" :href="listHref">← Volver a noticias</a>
      <a class="na-btn" :href="editHref">Editar nota</a>
    </div>

    <div class="na-card na-cm-card">
      <div class="na-cm-head">
        <span class="na-cm-kicker">Comentarios de esta nota</span>
        <h2>{{ postTitle || `Nota #${postId}` }}</h2>
        <span v-if="postStatus === 'trash'" class="na-cm-pill red">Nota en papelera</span>
      </div>

      <div class="na-cm-bar">
        <div class="na-cm-counts">
          <span class="na-cm-pill amber">{{ counts.pending }} pendientes</span>
          <span class="na-cm-pill emerald">{{ counts.approved }} visibles</span>
          <span class="na-cm-pill red">{{ counts.rejected }} ocultos</span>
        </div>
        <div class="na-cm-controls">
          <label class="na-cm-mode">
            <span>Modo:</span>
            <select
              :value="commentsMode"
              :disabled="modeBusy"
              aria-label="Modo de comentarios de la nota"
              @change="changeMode(($event.target as HTMLSelectElement).value as CommentsMode)"
            >
              <option v-for="opt in modeOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </label>
          <button
            type="button"
            class="na-btn na-cm-danger"
            :disabled="hideBusy || !visibleTotal"
            @click="hideAll"
          >
            {{ hideBusy ? 'Ocultando…' : 'Ocultar todos' }}
          </button>
        </div>
      </div>
      <p class="na-cm-hint">{{ modeHint }}</p>

      <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
      <p v-if="okMessage" class="na-ok">{{ okMessage }}</p>

      <div class="na-cm-tabs" role="tablist">
        <button
          v-for="tab in statusTabs"
          :key="tab.key"
          type="button"
          class="na-cm-tab"
          :class="[tab.tone, { on: statusFilter === tab.key }]"
          @click="setTab(tab.key)"
        >
          {{ tab.label }}
          <small>{{ tab.count }}</small>
        </button>
        <button type="button" class="na-btn na-cm-refresh" :disabled="loading" @click="loadComments()">
          {{ loading ? 'Cargando…' : 'Actualizar' }}
        </button>
      </div>

      <div v-if="!loading && items.length" class="na-cm-bulk">
        <label class="na-cm-check">
          <input type="checkbox" :checked="allOnPageSelected" @change="toggleSelectAll" />
          Seleccionar página
        </label>
        <span class="na-cm-sel-count">
          {{ selectedIds.length ? `${selectedIds.length} seleccionados` : 'Ninguno seleccionado' }}
        </span>
        <div class="na-cm-bulk-btns">
          <button type="button" class="na-btn na-cm-ok" :disabled="!selectedIds.length || bulkBusy" @click="runBulk('approve')">
            Aprobar
          </button>
          <button type="button" class="na-btn na-cm-warn" :disabled="!selectedIds.length || bulkBusy" @click="runBulk('reject')">
            Ocultar
          </button>
          <button type="button" class="na-btn na-cm-danger" :disabled="!selectedIds.length || bulkBusy" @click="runBulk('delete')">
            Eliminar
          </button>
        </div>
      </div>

      <p v-if="loading && !items.length" class="na-empty">Cargando comentarios…</p>
      <p v-else-if="!items.length" class="na-empty">
        {{
          statusFilter === 'pending'
            ? 'No hay comentarios pendientes de aprobación en esta nota.'
            : 'No hay comentarios en este estado.'
        }}
      </p>

      <ul v-else class="na-cm-list" :class="{ busy: loading }">
        <li
          v-for="item in items"
          :key="item.id"
          class="na-cm-item"
          :class="{ picked: selectedIds.includes(item.id) }"
        >
          <input
            type="checkbox"
            class="na-cm-item-check"
            :checked="selectedIds.includes(item.id)"
            :aria-label="`Seleccionar comentario de ${item.authorName || 'Usuario'}`"
            @change="toggleSelected(item.id)"
          />
          <span class="na-cm-avatar">
            <img v-if="item.authorPhotoUrl" :src="item.authorPhotoUrl" alt="" referrerpolicy="no-referrer" />
            <span v-else>{{ initialOf(item.authorName) }}</span>
          </span>
          <div class="na-cm-main">
            <div class="na-cm-meta">
              <b>{{ item.authorName || 'Usuario' }}</b>
              <span v-if="item.authorUsername" class="na-cm-user">@{{ item.authorUsername }}</span>
              <span
                class="na-cm-pill"
                :class="item.status === 'pending' ? 'amber' : item.status === 'rejected' ? 'red' : 'emerald'"
              >
                {{ item.status === 'pending' ? 'Pendiente' : item.status === 'rejected' ? 'Oculto' : 'Visible' }}
              </span>
              <span class="na-cm-date">{{ formatDate(item.createdAt) }}</span>
            </div>
            <p v-if="item.body" class="na-cm-body">{{ item.body }}</p>
            <div v-if="item.gif?.url" class="na-cm-gif">
              <img :src="item.gif.url" :alt="item.gif.title || 'GIF'" />
            </div>
            <div class="na-cm-actions">
              <button
                v-if="item.status !== 'approved'"
                type="button"
                class="na-btn na-cm-ok"
                :disabled="busyId === item.id || bulkBusy"
                @click="setStatus(item, 'approved')"
              >
                Aprobar
              </button>
              <button
                v-if="item.status !== 'rejected'"
                type="button"
                class="na-btn na-cm-warn"
                :disabled="busyId === item.id || bulkBusy"
                @click="setStatus(item, 'rejected')"
              >
                {{ item.status === 'approved' ? 'Ocultar' : 'Rechazar' }}
              </button>
              <button
                type="button"
                class="na-btn na-cm-danger"
                :disabled="busyId === item.id || bulkBusy"
                @click="removeItem(item)"
              >
                Eliminar
              </button>
            </div>
          </div>
        </li>
      </ul>

      <div v-if="totalPages > 1" class="na-pager">
        <button type="button" :disabled="loading || page <= 1" @click="goPage(page - 1)">Anterior</button>
        <span>{{ page }} / {{ totalPages }} · {{ total }} comentarios</span>
        <button type="button" :disabled="loading || page >= totalPages" @click="goPage(page + 1)">Siguiente</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.na-cm-page {
  display: grid;
  gap: 12px;
}
.na-cm-topbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.na-cm-card {
  display: grid;
  gap: 12px;
}
.na-cm-head {
  display: grid;
  gap: 4px;
}
.na-cm-kicker {
  font: 800 11px/1 Manrope, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--blue);
}
.na-cm-head h2 {
  margin: 0;
  font-size: 20px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.na-cm-bar,
.na-cm-counts,
.na-cm-controls,
.na-cm-tabs,
.na-cm-bulk,
.na-cm-bulk-btns,
.na-cm-meta,
.na-cm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.na-cm-bar {
  justify-content: space-between;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--input);
}
.na-cm-mode {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--sub);
}
.na-cm-mode select {
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--card);
  color: var(--ink);
  font-weight: 700;
}
.na-cm-hint {
  margin: 0;
  font-size: 13px;
  color: var(--sub);
}
.na-cm-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font: 800 11px/1.2 Manrope, sans-serif;
  border: 1px solid var(--line);
  color: var(--sub);
}
.na-cm-pill.amber {
  color: #d97706;
  border-color: color-mix(in srgb, #d97706 40%, var(--line));
}
.na-cm-pill.emerald {
  color: #10b981;
  border-color: color-mix(in srgb, #10b981 40%, var(--line));
}
.na-cm-pill.red {
  color: #ef4444;
  border-color: color-mix(in srgb, #ef4444 40%, var(--line));
}
.na-cm-tab {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.na-cm-tab small {
  margin-left: 5px;
  opacity: 0.75;
}
.na-cm-tab.on {
  border-color: var(--blue);
  background: color-mix(in srgb, var(--blue) 16%, var(--card));
  color: var(--blue);
}
.na-cm-refresh {
  margin-left: auto;
}
.na-cm-bulk {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.na-cm-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.na-cm-sel-count,
.na-cm-user,
.na-cm-date {
  font-size: 12px;
  color: var(--sub);
}
.na-cm-bulk-btns {
  margin-left: auto;
}
.na-cm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}
.na-cm-list.busy {
  opacity: 0.6;
}
.na-cm-item {
  display: flex;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
}
.na-cm-item.picked {
  border-color: var(--blue);
}
.na-cm-item-check {
  margin-top: 8px;
}
.na-cm-avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  background: var(--input);
  border: 1px solid var(--line);
  font-weight: 800;
  font-size: 13px;
}
.na-cm-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.na-cm-main {
  min-width: 0;
  flex: 1;
  display: grid;
  gap: 6px;
}
.na-cm-body {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.na-cm-gif img {
  max-width: 200px;
  max-height: 150px;
  border-radius: 10px;
  border: 1px solid var(--line);
}
.na-cm-ok {
  color: #10b981 !important;
  border-color: color-mix(in srgb, #10b981 40%, var(--line)) !important;
}
.na-cm-warn {
  color: #d97706 !important;
  border-color: color-mix(in srgb, #d97706 40%, var(--line)) !important;
}
.na-cm-danger {
  color: #ef4444 !important;
  border-color: color-mix(in srgb, #ef4444 40%, var(--line)) !important;
}
.na-cm-page button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
