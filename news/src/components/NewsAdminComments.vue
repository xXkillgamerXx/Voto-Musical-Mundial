<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  bulkAdminNewsComments,
  deleteAdminNewsComment,
  getAdminNewsAllComments,
  getAdminNewsSiteSettings,
  moderateAdminNewsComment,
  saveAdminNewsSiteSettings,
} from '../../../src/services/api/adminApi'

type StatusTab = 'all' | 'pending' | 'approved' | 'rejected'
type CommentRow = {
  id: string
  postId: string
  authorName?: string
  authorUsername?: string
  authorPhotoUrl?: string
  body?: string
  status?: 'pending' | 'approved' | 'rejected'
  createdAt?: string
  postTitle?: string
  postSlug?: string
  postHref?: string
  adminCommentsHref?: string
}

const PAGE_SIZE = 30
const locale = ref<'es' | 'en'>('es')
const statusFilter = ref<StatusTab>('pending')
const q = ref('')
const page = ref(1)
const totalPages = ref(1)
const total = ref(0)
const items = ref<CommentRow[]>([])
const counts = ref({ all: 0, pending: 0, approved: 0, rejected: 0 })
const selected = ref<CommentRow | null>(null)
const selectedIds = ref<string[]>([])
const loading = ref(true)
const busyId = ref('')
const bulkBusy = ref(false)
const settingsBusy = ref(false)
const commentsEnabled = ref(true)
const errorMessage = ref('')
const okMessage = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null

const statusTabs = computed(() => [
  { key: 'all' as const, label: 'Todos', count: counts.value.all, tone: 'slate' },
  { key: 'pending' as const, label: 'Pendientes', count: counts.value.pending, tone: 'amber' },
  { key: 'approved' as const, label: 'Aprobados', count: counts.value.approved, tone: 'emerald' },
  { key: 'rejected' as const, label: 'Ocultos', count: counts.value.rejected, tone: 'red' },
])

const allOnPageSelected = computed(
  () => items.value.length > 0 && items.value.every((item) => selectedIds.value.includes(item.id)),
)

const flashOk = (msg: string) => {
  okMessage.value = msg
  window.setTimeout(() => {
    if (okMessage.value === msg) okMessage.value = ''
  }, 3200)
}

const formatDate = (value?: string) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  const time = d.toLocaleTimeString(locale.value === 'en' ? 'en' : 'es', {
    hour: '2-digit',
    minute: '2-digit',
  })
  if (sameDay) return locale.value === 'en' ? `Today, ${time}` : `Hoy, ${time}`
  return d.toLocaleString(locale.value === 'en' ? 'en' : 'es', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const initialOf = (name?: string) => String(name || 'U').trim().charAt(0).toUpperCase() || 'U'

const statusLabel = (status?: string) => {
  if (status === 'pending') return 'Pendiente'
  if (status === 'rejected') return 'Oculto'
  return 'Aprobado'
}

const loadSettings = async () => {
  try {
    const settings = await getAdminNewsSiteSettings(locale.value)
    commentsEnabled.value = settings?.commentsEnabled !== false
  } catch {
    commentsEnabled.value = true
  }
}

const load = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    const payload = await getAdminNewsAllComments({
      locale: locale.value,
      status: statusFilter.value,
      q: q.value,
      page: page.value,
      limit: PAGE_SIZE,
    })
    items.value = Array.isArray(payload?.items) ? payload.items : []
    counts.value = {
      all: Number(payload?.counts?.all || 0),
      pending: Number(payload?.counts?.pending || 0),
      approved: Number(payload?.counts?.approved || 0),
      rejected: Number(payload?.counts?.rejected || 0),
    }
    total.value = Number(payload?.total || 0)
    totalPages.value = Math.max(1, Number(payload?.totalPages || 1))
    if (payload?.commentsEnabled !== undefined) commentsEnabled.value = payload.commentsEnabled !== false
    if (selected.value) {
      selected.value = items.value.find((item) => item.id === selected.value?.id) || null
    }
    selectedIds.value = selectedIds.value.filter((id) => items.value.some((item) => item.id === id))
    if (!items.value.length && page.value > totalPages.value) {
      page.value = totalPages.value
      await load()
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudieron cargar los comentarios.'
    items.value = []
  } finally {
    loading.value = false
  }
}

const setLocale = (next: 'es' | 'en') => {
  if (locale.value === next) return
  locale.value = next
  page.value = 1
  selected.value = null
  selectedIds.value = []
  void loadSettings()
  void load()
}

const setTab = (key: StatusTab) => {
  if (statusFilter.value === key) return
  statusFilter.value = key
  page.value = 1
  selectedIds.value = []
  void load()
}

const goPage = (next: number) => {
  const clamped = Math.min(Math.max(1, next), totalPages.value)
  if (clamped === page.value) return
  page.value = clamped
  selectedIds.value = []
  void load()
}

const toggleGlobalComments = async () => {
  if (settingsBusy.value) return
  const next = !commentsEnabled.value
  const ok = window.confirm(
    next
      ? '¿Activar comentarios en todo el sitio? Las notas seguirán respetando su propio modo (libres / moderados / desactivados).'
      : '¿Desactivar comentarios en TODO el sitio? Nadie podrá comentar en ninguna nota hasta que lo vuelvas a activar.',
  )
  if (!ok) return
  settingsBusy.value = true
  errorMessage.value = ''
  try {
    const saved = await saveAdminNewsSiteSettings({ commentsEnabled: next }, locale.value)
    commentsEnabled.value = saved?.commentsEnabled !== false
    flashOk(commentsEnabled.value ? 'Comentarios globales activados.' : 'Comentarios globales desactivados.')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo guardar la configuración global.'
  } finally {
    settingsBusy.value = false
  }
}

const pick = (item: CommentRow) => {
  selected.value = item
}

const setStatus = async (item: CommentRow, status: 'approved' | 'rejected') => {
  busyId.value = item.id
  errorMessage.value = ''
  try {
    await moderateAdminNewsComment(item.id, status, locale.value)
    flashOk(status === 'approved' ? 'Comentario aprobado.' : 'Comentario ocultado.')
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo actualizar el comentario.'
  } finally {
    busyId.value = ''
  }
}

const removeItem = async (item: CommentRow) => {
  if (!window.confirm('¿Eliminar este comentario de forma permanente?')) return
  busyId.value = item.id
  errorMessage.value = ''
  try {
    await deleteAdminNewsComment(item.id, locale.value)
    if (selected.value?.id === item.id) selected.value = null
    flashOk('Comentario eliminado.')
    await load()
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
  if (action === 'delete' && !window.confirm(`¿Eliminar ${selectedIds.value.length} comentarios?`)) return
  bulkBusy.value = true
  errorMessage.value = ''
  try {
    const count = selectedIds.value.length
    await bulkAdminNewsComments([...selectedIds.value], action, locale.value)
    selectedIds.value = []
    const labels = { approve: 'aprobados', reject: 'ocultados', delete: 'eliminados' }
    flashOk(`${count} comentarios ${labels[action]}.`)
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo completar la acción masiva.'
  } finally {
    bulkBusy.value = false
  }
}

watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    void load()
  }, 280)
})

onMounted(async () => {
  await Promise.all([loadSettings(), load()])
  if (!counts.value.pending && statusFilter.value === 'pending') {
    statusFilter.value = 'all'
    await load()
  }
})
</script>

<template>
  <section class="na-mod">
    <div class="na-mod-top">
      <div class="na-lang-tabs" role="tablist" aria-label="Idioma de comentarios">
        <button type="button" role="tab" :aria-selected="locale === 'es'" :class="{ on: locale === 'es' }" @click="setLocale('es')">
          <strong>Español</strong>
          <span>musicmundial_es</span>
        </button>
        <button type="button" role="tab" :aria-selected="locale === 'en'" :class="{ on: locale === 'en' }" @click="setLocale('en')">
          <strong>English</strong>
          <span>musicmundial_en</span>
        </button>
      </div>

      <div class="na-mod-stats">
        <article class="na-card na-mod-stat">
          <span class="kicker">Pendientes</span>
          <p class="value">{{ counts.pending.toLocaleString('es') }}</p>
          <p class="foot">Esperan revisión</p>
        </article>
        <article class="na-card na-mod-stat">
          <span class="kicker">Visibles</span>
          <p class="value">{{ counts.approved.toLocaleString('es') }}</p>
          <p class="foot">Aprobados en {{ locale === 'en' ? 'English' : 'Español' }}</p>
        </article>
        <article class="na-card na-mod-stat na-mod-stat-toggle" :data-on="commentsEnabled ? '1' : '0'">
          <div class="na-mod-toggle-copy">
            <span class="kicker">Configuración global</span>
            <strong>{{ commentsEnabled ? 'Comentarios activos' : 'Comentarios apagados' }}</strong>
            <p>
              {{
                commentsEnabled
                  ? 'El sitio permite comentar. Cada nota puede seguir en libres, moderados o desactivados.'
                  : 'Nadie puede comentar en ninguna nota hasta que lo actives de nuevo.'
              }}
            </p>
          </div>
          <button
            class="na-mod-switch"
            type="button"
            role="switch"
            :aria-checked="commentsEnabled"
            :disabled="settingsBusy"
            :aria-label="commentsEnabled ? 'Desactivar comentarios globales' : 'Activar comentarios globales'"
            @click="toggleGlobalComments"
          >
            <span class="na-mod-switch-track">
              <span class="na-mod-switch-knob"></span>
            </span>
            <span class="na-mod-switch-label">{{ settingsBusy ? '…' : commentsEnabled ? 'ON' : 'OFF' }}</span>
          </button>
        </article>
      </div>
    </div>

    <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
    <p v-if="okMessage" class="na-ok">{{ okMessage }}</p>

    <div class="na-mod-layout" :class="{ 'has-detail': Boolean(selected) }">
      <div class="na-card na-mod-main">
        <div class="na-mod-tabs" role="tablist">
          <button
            v-for="tab in statusTabs"
            :key="tab.key"
            type="button"
            class="na-mod-tab"
            :data-tone="tab.tone"
            :class="{ on: statusFilter === tab.key }"
            @click="setTab(tab.key)"
          >
            {{ tab.label }}
            <span>{{ tab.count.toLocaleString('es') }}</span>
          </button>
        </div>

        <div class="na-mod-toolbar">
          <input v-model="q" class="na-search" type="search" placeholder="Buscar autor, texto o nota…" />
          <div class="na-mod-bulk" v-if="selectedIds.length">
            <span>{{ selectedIds.length }} seleccionados</span>
            <button class="na-btn" type="button" :disabled="bulkBusy" @click="runBulk('approve')">Aprobar</button>
            <button class="na-btn" type="button" :disabled="bulkBusy" @click="runBulk('reject')">Ocultar</button>
            <button class="na-btn danger" type="button" :disabled="bulkBusy" @click="runBulk('delete')">Eliminar</button>
          </div>
          <label class="na-mod-checkall">
            <input type="checkbox" :checked="allOnPageSelected" @change="toggleSelectAll" />
            Página
          </label>
        </div>

        <div v-if="loading" class="na-mod-empty">
          <span class="na-mod-empty-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 4a8 8 0 1 0 8 8h-2a6 6 0 1 1-6-6V4z"/></svg>
          </span>
          <strong>Cargando comentarios…</strong>
        </div>
        <div v-else-if="!items.length" class="na-mod-empty">
          <span class="na-mod-empty-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 5h16v10H8l-4 4V5zm3 3h10v2H7V8zm0 4h7v2H7v-2z"/></svg>
          </span>
          <strong>{{ statusFilter === 'pending' ? 'No hay pendientes' : 'Sin comentarios aquí' }}</strong>
          <p>
            {{
              statusFilter === 'pending'
                ? 'Cuando lleguen comentarios para revisar, aparecerán en esta lista.'
                : q.trim()
                  ? 'Prueba otra búsqueda o cambia el filtro de estado.'
                  : 'Cuando la gente comente en las notas, los verás aquí para moderarlos.'
            }}
          </p>
        </div>

        <div v-else class="na-mod-table">
          <article
            v-for="item in items"
            :key="item.id"
            class="na-mod-row"
            :class="{ on: selected?.id === item.id }"
            @click="pick(item)"
          >
            <label class="na-mod-check" @click.stop>
              <input
                type="checkbox"
                :checked="selectedIds.includes(item.id)"
                @change="toggleSelected(item.id)"
              />
            </label>
            <div class="na-mod-author">
              <img v-if="item.authorPhotoUrl" :src="item.authorPhotoUrl" alt="" />
              <span v-else class="ph">{{ initialOf(item.authorName) }}</span>
              <div>
                <b>{{ item.authorName || 'Usuario' }}</b>
                <small v-if="item.authorUsername">@{{ item.authorUsername }}</small>
              </div>
            </div>
            <div class="na-mod-body">
              <p>{{ item.body || '—' }}</p>
              <div class="na-mod-actions" @click.stop>
                <button
                  v-if="item.status !== 'approved'"
                  class="na-linkish"
                  type="button"
                  :disabled="busyId === item.id"
                  @click="setStatus(item, 'approved')"
                >
                  Aprobar
                </button>
                <button
                  v-if="item.status !== 'rejected'"
                  class="na-linkish"
                  type="button"
                  :disabled="busyId === item.id"
                  @click="setStatus(item, 'rejected')"
                >
                  Ocultar
                </button>
                <button class="na-linkish danger" type="button" :disabled="busyId === item.id" @click="removeItem(item)">
                  Eliminar
                </button>
                <a v-if="item.adminCommentsHref" class="na-linkish" :href="item.adminCommentsHref">Ver nota</a>
              </div>
            </div>
            <div class="na-mod-meta">
              <a v-if="item.postHref" class="na-mod-post" :href="item.postHref" target="_blank" rel="noopener" @click.stop>
                {{ item.postTitle }}
              </a>
              <span v-else class="na-mod-post">{{ item.postTitle }}</span>
              <time>{{ formatDate(item.createdAt) }}</time>
              <span class="na-mod-pill" :data-status="item.status || 'approved'">{{ statusLabel(item.status) }}</span>
            </div>
          </article>
        </div>

        <div v-if="totalPages > 1" class="na-mod-pager">
          <button class="na-btn" type="button" :disabled="page <= 1" @click="goPage(page - 1)">Anterior</button>
          <span>Página {{ page }} / {{ totalPages }} · {{ total.toLocaleString('es') }}</span>
          <button class="na-btn" type="button" :disabled="page >= totalPages" @click="goPage(page + 1)">Siguiente</button>
        </div>
      </div>

      <aside v-if="selected" class="na-card na-mod-detail">
        <div class="na-mod-detail-head">
          <strong>Detalle del comentario</strong>
          <button class="na-btn" type="button" @click="selected = null">Cerrar</button>
        </div>
        <div class="na-mod-author big">
          <img v-if="selected.authorPhotoUrl" :src="selected.authorPhotoUrl" alt="" />
          <span v-else class="ph">{{ initialOf(selected.authorName) }}</span>
          <div>
            <b>{{ selected.authorName || 'Usuario' }}</b>
            <small v-if="selected.authorUsername">@{{ selected.authorUsername }}</small>
          </div>
        </div>
        <p class="na-mod-detail-body">{{ selected.body || '—' }}</p>
        <div class="na-mod-detail-meta">
          <span class="na-mod-pill" :data-status="selected.status || 'approved'">{{ statusLabel(selected.status) }}</span>
          <time>{{ formatDate(selected.createdAt) }}</time>
        </div>
        <a v-if="selected.postHref" class="na-mod-post-card" :href="selected.postHref" target="_blank" rel="noopener">
          <b>{{ selected.postTitle }}</b>
          <small>Abrir artículo</small>
        </a>
        <div class="na-mod-detail-actions">
          <button
            v-if="selected.status !== 'approved'"
            class="na-btn solid"
            type="button"
            :disabled="busyId === selected.id"
            @click="setStatus(selected, 'approved')"
          >
            Aprobar
          </button>
          <button
            v-if="selected.status !== 'rejected'"
            class="na-btn"
            type="button"
            :disabled="busyId === selected.id"
            @click="setStatus(selected, 'rejected')"
          >
            Ocultar
          </button>
          <button class="na-btn danger" type="button" :disabled="busyId === selected.id" @click="removeItem(selected)">
            Eliminar
          </button>
          <a v-if="selected.adminCommentsHref" class="na-btn" :href="selected.adminCommentsHref">Moderar en la nota</a>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.na-mod {
  display: grid;
  gap: 16px;
}

.na-mod-top {
  display: grid;
  gap: 14px;
}

.na-mod-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.na-mod-stat .value {
  margin-top: 8px;
}

.na-mod-stat-toggle {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
  grid-column: span 1;
}

.na-mod-toggle-copy {
  min-width: 0;
}

.na-mod-toggle-copy strong {
  display: block;
  margin-top: 8px;
  font: 800 16px/1.2 Manrope, sans-serif;
  color: var(--ink);
}

.na-mod-toggle-copy p {
  margin: 6px 0 0;
  color: var(--sub);
  font: 600 12px/1.4 Manrope, sans-serif;
}

.na-mod-switch {
  display: inline-flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  flex: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--sub);
  cursor: pointer;
}

.na-mod-switch:disabled {
  opacity: 0.55;
  cursor: wait;
}

.na-mod-switch-track {
  position: relative;
  width: 52px;
  height: 30px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--sub) 28%, var(--card));
  border: 1px solid var(--line);
  transition: background 0.18s ease, border-color 0.18s ease;
}

.na-mod-switch-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  transition: transform 0.18s ease;
}

.na-mod-stat-toggle[data-on='1'] .na-mod-switch-track {
  background: var(--blue);
  border-color: transparent;
}

.na-mod-stat-toggle[data-on='1'] .na-mod-switch-knob {
  transform: translateX(22px);
}

.na-mod-stat-toggle[data-on='0'] {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, #ef4444 35%, transparent);
}

.na-mod-switch-label {
  font: 800 11px/1 Manrope, sans-serif;
  letter-spacing: 0.08em;
}

.na-mod-layout {
  display: grid;
  gap: 16px;
}

.na-mod-layout.has-detail {
  grid-template-columns: minmax(0, 1fr) minmax(280px, 340px);
  align-items: start;
}

.na-mod-main {
  padding: 0;
  overflow: hidden;
}

.na-mod-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 14px 14px 0;
}

.na-mod-tab {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--input) 70%, var(--card));
  color: var(--ink);
  font: 700 13px/1 Manrope, sans-serif;
  cursor: pointer;
}

.na-mod-tab span {
  color: var(--sub);
}

.na-mod-tab.on {
  background: var(--blue);
  border-color: transparent;
  color: #fff;
}

.na-mod-tab.on span {
  color: rgba(255, 255, 255, 0.82);
}

.na-mod-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  padding: 14px;
}

.na-mod-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  margin: 8px 14px 18px;
  padding: 36px 20px 40px;
  border: 1px dashed var(--line);
  border-radius: 16px;
  background: color-mix(in srgb, var(--input) 55%, var(--card));
  text-align: center;
}

.na-mod-empty-ico {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  margin-bottom: 4px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--blue) 14%, var(--card));
  color: var(--blue);
}

.na-mod-empty-ico svg {
  width: 24px;
  height: 24px;
}

.na-mod-empty strong {
  font: 800 16px/1.25 Manrope, sans-serif;
  color: var(--ink);
}

.na-mod-empty p {
  margin: 0;
  max-width: 38ch;
  color: var(--sub);
  font: 600 13px/1.45 Manrope, sans-serif;
}

.na-mod-toolbar .na-search {
  flex: 1;
  min-width: 180px;
}

.na-mod-bulk {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font: 700 12px/1 Manrope, sans-serif;
  color: var(--sub);
}

.na-mod-checkall {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  margin-left: auto;
  font: 700 12px/1 Manrope, sans-serif;
  color: var(--sub);
}

.na-mod-table {
  display: grid;
}

.na-mod-row {
  display: grid;
  grid-template-columns: 28px 170px minmax(0, 1fr) 170px;
  gap: 12px;
  align-items: start;
  padding: 14px 16px;
  border-top: 1px solid var(--line);
  cursor: pointer;
}

.na-mod-row:hover,
.na-mod-row.on {
  background: color-mix(in srgb, var(--blue) 8%, var(--card));
}

.na-mod-check {
  padding-top: 8px;
}

.na-mod-author {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
}

.na-mod-author.big {
  margin-bottom: 4px;
}

.na-mod-author img,
.na-mod-author .ph {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  object-fit: cover;
  background: color-mix(in srgb, var(--sub) 18%, var(--card));
}

.na-mod-author .ph {
  display: grid;
  place-items: center;
  font: 800 14px/1 Manrope, sans-serif;
  color: var(--ink);
}

.na-mod-author b {
  display: block;
  font: 800 13px/1.2 Manrope, sans-serif;
  color: var(--ink);
}

.na-mod-author small {
  color: var(--sub);
}

.na-mod-body p {
  margin: 0 0 8px;
  color: var(--ink);
  font: 600 14px/1.45 Manrope, sans-serif;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.na-mod-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.na-mod-meta {
  display: grid;
  gap: 6px;
  justify-items: start;
}

.na-mod-post,
.na-mod-post-card {
  color: var(--blue);
  font: 700 12px/1.35 Manrope, sans-serif;
  text-decoration: none;
}

.na-mod-meta time {
  color: var(--sub);
  font: 600 12px/1 Manrope, sans-serif;
}

.na-mod-pill {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font: 800 11px/1 Manrope, sans-serif;
  background: color-mix(in srgb, #10b981 18%, var(--card));
  color: #34d399;
}

.na-mod-pill[data-status='pending'] {
  background: color-mix(in srgb, #f59e0b 20%, var(--card));
  color: #fbbf24;
}

.na-mod-pill[data-status='rejected'] {
  background: color-mix(in srgb, #ef4444 18%, var(--card));
  color: #f87171;
}

.na-mod-pager {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: center;
  padding: 14px;
  border-top: 1px solid var(--line);
  color: var(--sub);
  font: 700 12px/1 Manrope, sans-serif;
}

.na-mod-detail {
  position: sticky;
  top: 18px;
  display: grid;
  gap: 12px;
  padding: 16px;
}

.na-mod-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.na-mod-detail-body {
  margin: 0;
  padding: 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--input) 80%, var(--card));
  border: 1px solid var(--line);
  color: var(--ink);
  font: 600 14px/1.5 Manrope, sans-serif;
  white-space: pre-wrap;
}

.na-mod-detail-meta {
  display: flex;
  gap: 10px;
  align-items: center;
  color: var(--sub);
  font: 600 12px/1 Manrope, sans-serif;
}

.na-mod-post-card {
  display: grid;
  gap: 2px;
  padding: 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--blue) 12%, var(--card));
  border: 1px solid color-mix(in srgb, var(--blue) 28%, var(--line));
}

.na-mod-post-card small {
  color: var(--sub);
}

.na-mod-detail-actions {
  display: grid;
  gap: 8px;
}

@media (max-width: 1180px) {
  .na-mod-stats {
    grid-template-columns: 1fr 1fr;
  }

  .na-mod-stat-toggle {
    grid-column: 1 / -1;
  }
}

@media (max-width: 1100px) {
  .na-mod-layout.has-detail {
    grid-template-columns: 1fr;
  }

  .na-mod-row {
    grid-template-columns: 28px minmax(0, 1fr);
  }

  .na-mod-author,
  .na-mod-meta {
    grid-column: 2;
  }
}

@media (max-width: 720px) {
  .na-mod-stats {
    grid-template-columns: 1fr;
  }

  .na-mod-stat-toggle {
    flex-direction: column;
    align-items: stretch;
  }

  .na-mod-switch {
    flex-direction: row;
    justify-content: space-between;
  }
}
</style>
