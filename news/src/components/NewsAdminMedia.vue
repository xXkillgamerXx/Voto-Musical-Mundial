<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  deleteAdminUpload,
  listAdminNewsMedia,
  listAdminUploads,
  uploadAdminImage,
} from '../../../src/services/api/adminApi'

type UsedIn = {
  id: string
  title: string
  slug?: string
  status?: string
  href?: string
  editHref?: string
}

type MediaItem = {
  source?: 'wp' | 'disk'
  id?: string
  locale?: string
  type: string
  filename: string
  title?: string
  url: string
  kind: string
  size?: number
  modifiedAt?: string | null
  usedIn?: UsedIn | null
  canDelete?: boolean
}

const SOURCE_OPTIONS = [
  { value: 'wp', label: 'Notas (WordPress)' },
  { value: 'disk', label: 'Subidas admin' },
] as const

const DISK_TYPE_OPTIONS = [
  { value: '', label: 'Noticias (todas)' },
  { value: 'news-cover', label: 'Portadas' },
  { value: 'news-file', label: 'Archivos de notas' },
  { value: 'news-image', label: 'Imágenes' },
] as const

const KIND_OPTIONS = [
  { value: '', label: 'Todo' },
  { value: 'image', label: 'Imágenes' },
  { value: 'video', label: 'Videos' },
] as const

const source = ref<'wp' | 'disk'>('wp')
const locale = ref<'es' | 'en'>('es')
const type = ref('')
const kind = ref('')
const usedOnly = ref(true)
const q = ref('')
const page = ref(1)
const limit = 36
const total = ref(0)
const items = ref<MediaItem[]>([])
const loading = ref(true)
const uploading = ref(false)
const busyKey = ref('')
const errorMessage = ref('')
const notice = ref('')
const preview = ref<MediaItem | null>(null)
const deleteTarget = ref<MediaItem | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const pages = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const formatSize = (bytes?: number) => {
  const n = Number(bytes || 0)
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

const formatDate = (value?: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const publicUrl = (item: MediaItem) => {
  const raw = String(item.url || '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) return raw
  if (typeof window === 'undefined') return raw
  try {
    return new URL(raw, window.location.origin).href
  } catch {
    return raw
  }
}

const itemKey = (item: MediaItem) =>
  item.source === 'wp' || item.type === 'wp-attachment'
    ? `wp:${item.locale || locale.value}:${item.id || item.filename}`
    : `disk:${item.type}/${item.filename}`

const canDeleteItem = (item: MediaItem) =>
  item.source === 'disk' || item.canDelete === true || Boolean(item.type?.startsWith('news-'))

const load = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    if (source.value === 'wp') {
      const payload = await listAdminNewsMedia({
        locale: locale.value,
        q: q.value,
        kind: kind.value,
        used: usedOnly.value ? '1' : 'all',
        page: page.value,
        limit,
      })
      items.value = (payload.items || []).map((item: MediaItem) => ({ ...item, source: 'wp' as const }))
      total.value = Number(payload.total || 0)
    } else {
      const payload = await listAdminUploads({
        type: type.value,
        q: q.value,
        kind: kind.value,
        page: page.value,
        limit,
      })
      items.value = (payload.items || []).map((item: MediaItem) => ({
        ...item,
        source: 'disk' as const,
        canDelete: true,
      }))
      total.value = Number(payload.total || 0)
    }
  } catch (error) {
    items.value = []
    total.value = 0
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo cargar el multimedia.'
  } finally {
    loading.value = false
  }
}

const search = () => {
  page.value = 1
  void load()
}

const setPage = (next: number) => {
  const value = Math.min(pages.value, Math.max(1, next))
  if (value === page.value) return
  page.value = value
  void load()
}

const openPreview = (item: MediaItem) => {
  preview.value = item
}

const closePreview = () => {
  preview.value = null
}

const copyUrl = async (item: MediaItem) => {
  notice.value = ''
  errorMessage.value = ''
  const value = publicUrl(item)
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
    } else {
      const input = document.createElement('textarea')
      input.value = value
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      input.remove()
    }
    notice.value = 'URL copiada.'
  } catch {
    errorMessage.value = 'No se pudo copiar la URL.'
  }
}

const askDelete = (item: MediaItem) => {
  if (!canDeleteItem(item)) {
    errorMessage.value = 'Este archivo de WordPress no se borra desde aquí. Solo se pueden borrar subidas del admin.'
    return
  }
  deleteTarget.value = item
}

const closeDelete = () => {
  if (busyKey.value) return
  deleteTarget.value = null
}

const confirmDelete = async () => {
  const item = deleteTarget.value
  if (!item || busyKey.value || !canDeleteItem(item)) return
  busyKey.value = itemKey(item)
  errorMessage.value = ''
  notice.value = ''
  try {
    await deleteAdminUpload(item.type, item.filename)
    if (preview.value && itemKey(preview.value) === itemKey(item)) preview.value = null
    deleteTarget.value = null
    notice.value = 'Archivo borrado.'
    if (items.value.length <= 1 && page.value > 1) page.value -= 1
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo borrar el archivo.'
  } finally {
    busyKey.value = ''
  }
}

const pickUpload = () => fileInput.value?.click()

const onUpload = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || uploading.value) return
  uploading.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const uploadType = type.value === 'news-cover' || type.value === 'news-image' ? type.value : 'news-file'
    await uploadAdminImage(uploadType, file)
    notice.value = 'Archivo subido.'
    source.value = 'disk'
    page.value = 1
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo subir el archivo.'
  } finally {
    uploading.value = false
  }
}

watch([source, locale, type, kind, usedOnly], () => {
  page.value = 1
  void load()
})

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="na-media">
    <div class="na-lang-tabs" role="tablist" aria-label="Origen del multimedia">
      <button
        v-for="option in SOURCE_OPTIONS"
        :key="option.value"
        type="button"
        role="tab"
        :aria-selected="source === option.value"
        :class="{ on: source === option.value }"
        @click="source = option.value"
      >
        <strong>{{ option.label }}</strong>
        <span>{{ option.value === 'wp' ? 'Media de las notas' : 'Archivos en disco' }}</span>
      </button>
    </div>

    <div class="na-filters">
      <div class="na-toolbar">
        <input
          v-model="q"
          class="na-search"
          type="search"
          :placeholder="source === 'wp' ? 'Buscar archivo o nota' : 'Buscar por nombre de archivo'"
          @keydown.enter="search"
        />
        <template v-if="source === 'wp'">
          <select v-model="locale" class="na-select" aria-label="Idioma">
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
          <label class="na-check">
            <input v-model="usedOnly" type="checkbox" />
            Solo usadas en notas
          </label>
        </template>
        <select v-else v-model="type" class="na-select" aria-label="Tipo de archivo">
          <option v-for="option in DISK_TYPE_OPTIONS" :key="option.value || 'all'" :value="option.value">
            {{ option.label }}
          </option>
        </select>
        <select v-model="kind" class="na-select" aria-label="Clase de medio">
          <option v-for="option in KIND_OPTIONS" :key="option.value || 'all-kind'" :value="option.value">
            {{ option.label }}
          </option>
        </select>
        <button class="na-btn" type="button" :disabled="loading" @click="search">Buscar</button>
        <button class="na-btn solid" type="button" :disabled="uploading" @click="pickUpload">
          {{ uploading ? 'Subiendo…' : 'Subir archivo' }}
        </button>
        <input
          ref="fileInput"
          class="na-media-file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          @change="onUpload"
        />
      </div>
      <p class="na-count" :aria-busy="loading">
        <template v-if="loading">Cargando multimedia…</template>
        <template v-else>
          {{ total.toLocaleString('es') }} archivos
          <template v-if="source === 'wp'"> · {{ locale === 'en' ? 'English' : 'Español' }}</template>
        </template>
      </p>
    </div>

    <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
    <p v-if="notice" class="na-ok">{{ notice }}</p>

    <div v-if="loading && !items.length" class="na-load" role="status" aria-live="polite">
      <span class="na-load-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span>Cargando multimedia…</span>
    </div>
    <div v-else-if="!items.length" class="na-empty">No hay archivos con esa búsqueda.</div>
    <div v-else class="na-media-grid" :class="{ 'is-loading': loading }" :aria-busy="loading">
      <article v-for="item in items" :key="itemKey(item)" class="na-media-card">
        <button class="na-media-thumb" type="button" :title="item.title || item.filename" @click="openPreview(item)">
          <img v-if="item.kind === 'image'" :src="item.url" :alt="item.title || item.filename" loading="lazy" />
          <video v-else-if="item.kind === 'video'" :src="item.url" muted preload="metadata"></video>
          <span v-else class="na-media-fallback">{{ (item.filename.slice(-4) || 'FILE').toUpperCase() }}</span>
        </button>
        <div class="na-media-meta">
          <strong :title="item.title || item.filename">{{ item.title || item.filename }}</strong>
          <span>{{ item.type }}<template v-if="formatSize(item.size)"> · {{ formatSize(item.size) }}</template></span>
          <span v-if="item.modifiedAt">{{ formatDate(item.modifiedAt) }}</span>
          <a
            v-if="item.usedIn?.editHref"
            class="na-media-used"
            :href="item.usedIn.editHref"
            :title="item.usedIn.title"
          >
            Nota: {{ item.usedIn.title }}
          </a>
        </div>
        <div class="na-media-actions">
          <button class="na-btn" type="button" @click="openPreview(item)">Ver</button>
          <button class="na-btn" type="button" @click="copyUrl(item)">URL</button>
          <a class="na-btn" :href="item.url" target="_blank" rel="noopener">Abrir</a>
          <button
            v-if="canDeleteItem(item)"
            class="na-btn danger"
            type="button"
            :disabled="busyKey === itemKey(item)"
            @click="askDelete(item)"
          >
            Borrar
          </button>
        </div>
      </article>
    </div>

    <div v-if="pages > 1" class="na-pager">
      <button type="button" :disabled="loading || page <= 1" @click="setPage(page - 1)">Anterior</button>
      <span>{{ page }} / {{ pages }}</span>
      <button type="button" :disabled="loading || page >= pages" @click="setPage(page + 1)">Siguiente</button>
    </div>

    <div v-if="preview" class="na-modal" @click.self="closePreview">
      <div class="na-modal-card na-media-preview" role="dialog" aria-modal="true" aria-labelledby="na-media-preview-title">
        <div class="na-modal-head">
          <h2 id="na-media-preview-title">{{ preview.title || preview.filename }}</h2>
          <button class="na-modal-close" type="button" aria-label="Cerrar" @click="closePreview">×</button>
        </div>
        <div class="na-media-preview-stage">
          <img v-if="preview.kind === 'image'" :src="preview.url" :alt="preview.title || preview.filename" />
          <video v-else-if="preview.kind === 'video'" :src="preview.url" controls playsinline></video>
          <p v-else class="na-help">Este archivo no se puede previsualizar aquí.</p>
        </div>
        <p class="na-help">
          {{ preview.type }}
          <template v-if="formatSize(preview.size)"> · {{ formatSize(preview.size) }}</template>
          <template v-if="preview.modifiedAt"> · {{ formatDate(preview.modifiedAt) }}</template>
        </p>
        <p v-if="preview.usedIn" class="na-help">
          Usada en
          <a v-if="preview.usedIn.editHref" :href="preview.usedIn.editHref">{{ preview.usedIn.title }}</a>
          <template v-else>{{ preview.usedIn.title }}</template>
          <template v-if="preview.usedIn.href">
            ·
            <a :href="preview.usedIn.href" target="_blank" rel="noopener">Ver nota</a>
          </template>
        </p>
        <label class="na-media-url">
          <span>URL</span>
          <input :value="publicUrl(preview)" type="text" readonly @focus="($event.target as HTMLInputElement).select()" />
        </label>
        <div class="na-media-actions">
          <button class="na-btn solid" type="button" @click="copyUrl(preview)">Copiar URL</button>
          <a class="na-btn" :href="preview.url" target="_blank" rel="noopener">Abrir</a>
          <button v-if="canDeleteItem(preview)" class="na-btn danger" type="button" @click="askDelete(preview)">Borrar</button>
        </div>
      </div>
    </div>

    <div v-if="deleteTarget" class="na-modal" @click.self="closeDelete">
      <div class="na-modal-card" role="dialog" aria-modal="true" aria-labelledby="na-media-delete-title">
        <div class="na-modal-head">
          <h2 id="na-media-delete-title">Borrar archivo</h2>
          <button class="na-modal-close" type="button" aria-label="Cerrar" :disabled="Boolean(busyKey)" @click="closeDelete">×</button>
        </div>
        <p class="na-help">
          ¿Borrar <strong>{{ deleteTarget.filename }}</strong>? Esta acción no se puede deshacer.
          Si alguna nota todavía usa esta URL, la imagen o el video dejarán de verse.
        </p>
        <div class="na-media-actions">
          <button class="na-btn" type="button" :disabled="Boolean(busyKey)" @click="closeDelete">Cancelar</button>
          <button class="na-btn danger" type="button" :disabled="Boolean(busyKey)" @click="confirmDelete">
            {{ busyKey ? 'Borrando…' : 'Sí, borrar' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.na-media-file {
  display: none;
}

.na-check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 12px;
  color: var(--ink);
  font: 700 13px 'DM Sans', sans-serif;
  white-space: nowrap;
}

.na-media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 14px;
  margin-top: 14px;
}

.na-media-grid.is-loading {
  opacity: 0.72;
}

.na-media-card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--card);
  box-shadow: var(--shadow);
}

.na-media-thumb {
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border: 0;
  border-radius: 14px;
  background: var(--input);
  cursor: pointer;
  padding: 0;
}

.na-media-thumb img,
.na-media-thumb video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.na-media-fallback {
  color: var(--sub);
  font: 800 18px/1 'DM Sans', sans-serif;
}

.na-media-meta {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.na-media-meta strong,
.na-media-meta span,
.na-media-used {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.na-media-meta strong {
  color: var(--ink);
  font: 800 13px/1.3 'DM Sans', sans-serif;
}

.na-media-meta span,
.na-media-used {
  color: var(--sub);
  font: 600 12px/1.3 'DM Sans', sans-serif;
}

.na-media-used {
  color: var(--blue);
  text-decoration: none;
}

.na-media-used:hover {
  text-decoration: underline;
}

.na-media-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.na-media-actions .na-btn {
  min-height: 32px;
  padding: 0 10px;
  font-size: 12px;
}

.na-media-preview {
  width: min(760px, 100%);
}

.na-media-preview-stage {
  display: grid;
  place-items: center;
  min-height: 240px;
  margin-bottom: 12px;
  overflow: hidden;
  border-radius: 16px;
  background: color-mix(in srgb, var(--input) 80%, transparent);
}

.na-media-preview-stage img,
.na-media-preview-stage video {
  max-width: 100%;
  max-height: min(58vh, 520px);
  object-fit: contain;
}

.na-media-url {
  display: grid;
  gap: 6px;
  margin: 0 0 12px;
  color: var(--ink);
  font: 700 13px 'DM Sans', sans-serif;
}

.na-media-url input {
  width: 100%;
  min-height: 42px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--input);
  color: var(--ink);
  font: 600 13px/1.3 'DM Sans', sans-serif;
}

.na-select {
  min-height: 42px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--input);
  color: var(--ink);
  font: 700 13px 'DM Sans', sans-serif;
}
</style>
