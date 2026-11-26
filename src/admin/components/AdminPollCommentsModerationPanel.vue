<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import {
  approveModerationComment,
  bulkModerateComments,
  deleteModerationComment,
  getModerationComments,
  rejectModerationComment,
} from '../../services/api/adminApi'

const props = defineProps({
  pollId: {
    type: String,
    default: '',
  },
  commentsMode: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['updated', 'changed'])

const selectedIds = ref([])
const isBulkBusy = ref(false)
const allOnPageSelected = computed(
  () => items.value.length > 0 && items.value.every((item) => selectedIds.value.includes(item.id)),
)

const toggleSelected = (id) => {
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((value) => value !== id)
    : [...selectedIds.value, id]
}

const toggleSelectAll = () => {
  selectedIds.value = allOnPageSelected.value ? [] : items.value.map((item) => item.id)
}

const runBulk = async (action) => {
  if (!selectedIds.value.length || isBulkBusy.value) return
  const labels = { approve: 'aprobar', reject: 'ocultar', delete: 'eliminar' }
  if (
    action === 'delete'
    && !window.confirm(`¿Eliminar ${selectedIds.value.length} comentarios de forma permanente?`)
  ) {
    return
  }
  isBulkBusy.value = true
  errorMessage.value = ''
  try {
    const result = await bulkModerateComments(selectedIds.value, action)
    flashSuccess(`Listo: ${result?.processed ?? selectedIds.value.length} comentarios para ${labels[action]}.`)
    selectedIds.value = []
    await loadComments()
    emit('changed')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo completar la acción masiva.'
  } finally {
    isBulkBusy.value = false
  }
}

const statusFilter = ref(props.commentsMode === 'moderated' ? 'pending' : 'all')
const page = ref(1)
const limit = ref(20)
const total = ref(0)
const totalPages = ref(1)
const items = ref([])
const counts = ref({ pending: 0, approved: 0, rejected: 0 })
const isLoading = ref(true)
const busyId = ref('')
const errorMessage = ref('')
const successMessage = ref('')

const statusTabs = computed(() => {
  const tabs = [
    { key: 'pending', label: 'Pendientes', count: counts.value.pending, tone: 'amber' },
    { key: 'approved', label: 'Aprobados', count: counts.value.approved, tone: 'emerald' },
    { key: 'rejected', label: 'Rechazados', count: counts.value.rejected, tone: 'red' },
    { key: 'all', label: 'Todos', count: counts.value.pending + counts.value.approved + counts.value.rejected, tone: 'slate' },
  ]
  // En modo Libres/Desactivado no hay nada que aprobar: solo mostrar "Pendientes" si quedan pendientes reales.
  if (props.commentsMode !== 'moderated' && !counts.value.pending) {
    return tabs.filter((tab) => tab.key !== 'pending')
  }
  return tabs
})

const modeLabel = computed(() => {
  if (props.commentsMode === 'moderated') return 'Con aprobación: los comentarios nuevos esperan tu OK'
  if (props.commentsMode === 'disabled') return 'Desactivados: nadie puede comentar; aquí ves los existentes'
  if (props.commentsMode === 'open') return 'Libres: se publican al instante, no hay nada que aprobar'
  return ''
})

const formatDate = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('es', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const getInitial = (name) => String(name || 'F').trim().charAt(0).toUpperCase() || 'F'

const flashSuccess = (msg) => {
  successMessage.value = msg
  window.setTimeout(() => {
    if (successMessage.value === msg) successMessage.value = ''
  }, 3000)
}

const loadComments = async () => {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const data = await getModerationComments({
      status: statusFilter.value,
      pollId: props.pollId || '',
      page: page.value,
      limit: limit.value,
    })
    items.value = Array.isArray(data?.items) ? data.items : []
    total.value = Number(data?.total || 0)
    page.value = Number(data?.page || 1)
    totalPages.value = Math.max(1, Number(data?.totalPages || 1))
    counts.value = {
      pending: Number(data?.counts?.pending || 0),
      approved: Number(data?.counts?.approved || 0),
      rejected: Number(data?.counts?.rejected || 0),
    }
    selectedIds.value = selectedIds.value.filter((id) => items.value.some((item) => item.id === id))
    emit('updated', { counts: counts.value })
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudieron cargar los comentarios.'
  } finally {
    isLoading.value = false
  }
}

const selectStatus = (key) => {
  if (statusFilter.value === key) return
  statusFilter.value = key
  page.value = 1
  loadComments()
}

const goToPage = (nextPage) => {
  const clamped = Math.min(Math.max(1, Number(nextPage) || 1), totalPages.value)
  if (clamped === page.value) return
  page.value = clamped
  loadComments()
}

const approve = async (item) => {
  busyId.value = `approve:${item.id}`
  errorMessage.value = ''
  try {
    await approveModerationComment(item.id)
    flashSuccess('Comentario aprobado y publicado.')
    await loadComments()
    emit('changed')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo aprobar el comentario.'
  } finally {
    busyId.value = ''
  }
}

const reject = async (item) => {
  busyId.value = `reject:${item.id}`
  errorMessage.value = ''
  try {
    await rejectModerationComment(item.id)
    flashSuccess('Comentario rechazado (no visible al público).')
    await loadComments()
    emit('changed')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo rechazar el comentario.'
  } finally {
    busyId.value = ''
  }
}

const remove = async (item) => {
  if (!window.confirm('¿Eliminar este comentario de forma permanente?')) return
  busyId.value = `delete:${item.id}`
  errorMessage.value = ''
  try {
    await deleteModerationComment(item.id)
    flashSuccess('Comentario eliminado.')
    await loadComments()
    emit('changed')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo eliminar el comentario.'
  } finally {
    busyId.value = ''
  }
}

watch(
  () => props.pollId,
  () => {
    page.value = 1
    loadComments()
  },
)

watch(
  () => props.commentsMode,
  (mode) => {
    if (mode !== 'moderated' && statusFilter.value === 'pending' && !counts.value.pending) {
      statusFilter.value = 'all'
      page.value = 1
      loadComments()
    }
  },
)

onMounted(loadComments)
</script>

<template>
  <article class="rounded-3xl border border-cyan-300/20 bg-[#090b19] p-5 shadow-xl shadow-cyan-950/20 sm:p-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">
          Moderación de comentarios
        </p>
        <h3 class="mt-1 text-xl font-black text-white">
          {{ pollId ? 'Comentarios de esta votación' : 'Cola de comentarios de votaciones' }}
        </h3>
        <p class="mt-1 text-sm text-slate-400">
          Aprueba los comentarios que quieres mostrar al público o rechaza los que no deben aparecer.
        </p>
        <p v-if="modeLabel" class="mt-2 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-bold text-slate-200">
          <i class="fa-solid fa-sliders text-cyan-300" aria-hidden="true"></i>
          Modo actual: {{ modeLabel }}
        </p>
      </div>
      <button
        type="button"
        class="self-start rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-wide text-slate-200 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
        :disabled="isLoading"
        @click="loadComments"
      >
        <i class="fa-solid fa-arrows-rotate mr-1.5" :class="{ 'animate-spin': isLoading }" aria-hidden="true"></i>
        Actualizar
      </button>
    </div>

    <div class="mt-4 flex flex-wrap gap-2">
      <button
        v-for="tab in statusTabs"
        :key="tab.key"
        type="button"
        class="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-black transition"
        :class="
          statusFilter === tab.key
            ? tab.tone === 'amber'
              ? 'border-amber-300/50 bg-amber-500/20 text-amber-100'
              : tab.tone === 'emerald'
                ? 'border-emerald-300/50 bg-emerald-500/20 text-emerald-100'
                : tab.tone === 'red'
                  ? 'border-red-300/50 bg-red-500/20 text-red-100'
                  : 'border-cyan-300/50 bg-cyan-500/20 text-cyan-100'
            : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
        "
        @click="selectStatus(tab.key)"
      >
        <span>{{ tab.label }}</span>
        <span class="rounded-full bg-black/35 px-2 py-0.5 text-[11px]">{{ tab.count }}</span>
      </button>
    </div>

    <p
      v-if="errorMessage"
      class="mt-4 rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="successMessage"
      class="mt-4 rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200"
    >
      {{ successMessage }}
    </p>

    <div
      v-if="isLoading"
      class="mt-5 rounded-2xl border border-white/10 bg-white/4 p-6 text-center text-sm font-bold text-slate-400"
    >
      Cargando comentarios...
    </div>

    <div
      v-else-if="!items.length"
      class="mt-5 rounded-2xl border border-white/10 bg-white/4 p-6 text-center text-sm font-bold text-slate-400"
    >
      {{
        statusFilter === 'pending'
          ? 'No hay comentarios pendientes de aprobación.'
          : 'No hay comentarios en este estado.'
      }}
    </div>

    <div
      v-if="!isLoading && items.length"
      class="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/4 px-4 py-3"
    >
      <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-black text-slate-200">
        <input
          type="checkbox"
          class="size-4 accent-cyan-400"
          :checked="allOnPageSelected"
          @change="toggleSelectAll"
        />
        Seleccionar página
      </label>
      <span class="text-xs font-bold text-slate-400">
        {{ selectedIds.length ? `${selectedIds.length} seleccionados` : 'Ninguno seleccionado' }}
      </span>
      <div class="ml-auto flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="rounded-full border border-emerald-300/40 bg-emerald-500/20 px-3.5 py-1.5 text-xs font-black text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-40"
          :disabled="!selectedIds.length || isBulkBusy"
          @click="runBulk('approve')"
        >
          Aprobar
        </button>
        <button
          type="button"
          class="rounded-full border border-amber-300/40 bg-amber-500/20 px-3.5 py-1.5 text-xs font-black text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-40"
          :disabled="!selectedIds.length || isBulkBusy"
          @click="runBulk('reject')"
        >
          Ocultar
        </button>
        <button
          type="button"
          class="rounded-full border border-red-300/30 bg-red-500/15 px-3.5 py-1.5 text-xs font-black text-red-200 transition hover:bg-red-500/25 disabled:opacity-40"
          :disabled="!selectedIds.length || isBulkBusy"
          @click="runBulk('delete')"
        >
          Eliminar
        </button>
      </div>
    </div>

    <div v-if="!isLoading && items.length" class="mt-3 space-y-3">
      <div
        v-for="item in items"
        :key="item.id"
        class="rounded-2xl border p-4 transition"
        :class="
          selectedIds.includes(item.id)
            ? 'border-cyan-300/40 bg-cyan-500/10'
            : 'border-white/10 bg-white/5 hover:border-white/15'
        "
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div class="flex min-w-0 items-start gap-3">
            <input
              type="checkbox"
              class="mt-3 size-4 shrink-0 accent-cyan-400"
              :checked="selectedIds.includes(item.id)"
              :aria-label="`Seleccionar comentario de ${item.displayName || 'Fan'}`"
              @change="toggleSelected(item.id)"
            />
            <div class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10 bg-slate-800 text-sm font-black text-white">
              <img
                v-if="item.photoUrl"
                :src="item.photoUrl"
                :alt="item.displayName"
                class="size-full object-cover"
                referrerpolicy="no-referrer"
              />
              <span v-else>{{ getInitial(item.displayName) }}</span>
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-black text-white">{{ item.displayName || 'Fan' }}</span>
                <span v-if="item.user?.username" class="text-xs font-bold text-slate-400">
                  @{{ item.user.username }}
                </span>
                <span
                  class="rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider"
                  :class="
                    item.status === 'pending'
                      ? 'border-amber-300/40 bg-amber-500/15 text-amber-200'
                      : item.status === 'approved'
                        ? 'border-emerald-300/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-red-300/40 bg-red-500/15 text-red-200'
                  "
                >
                  {{
                    item.status === 'pending'
                      ? 'Pendiente'
                      : item.status === 'approved'
                        ? 'Aprobado'
                        : 'Rechazado'
                  }}
                </span>
                <span class="text-xs font-bold text-slate-500">
                  {{ formatDate(item.createdAt) }}
                </span>
              </div>

              <p v-if="!pollId && item.poll?.title" class="mt-1 text-xs font-bold text-fuchsia-300">
                <i class="fa-solid fa-square-poll-vertical mr-1" aria-hidden="true"></i>
                {{ item.poll.title }}
              </p>

              <p v-if="item.text" class="mt-2 whitespace-pre-wrap break-words text-sm font-semibold leading-6 text-slate-100">
                {{ item.text }}
              </p>

              <div v-if="item.gif?.url" class="mt-2 max-w-[220px] overflow-hidden rounded-xl border border-white/10">
                <img :src="item.gif.url" :alt="item.gif.title || 'GIF'" class="max-h-40 w-full object-cover" />
              </div>

              <p v-if="item.moderatedBy || item.moderatedAt" class="mt-2 text-[11px] font-bold text-slate-500">
                Moderado {{ item.moderatedBy ? `por ${item.moderatedBy}` : '' }}
                {{ item.moderatedAt ? `· ${formatDate(item.moderatedAt)}` : '' }}
              </p>
            </div>
          </div>

          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <button
              v-if="item.status !== 'approved'"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-500/20 px-3.5 py-2 text-xs font-black text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50"
              :disabled="Boolean(busyId)"
              @click="approve(item)"
            >
              <i class="fa-solid fa-check" aria-hidden="true"></i>
              Aprobar
            </button>
            <button
              v-if="item.status !== 'rejected'"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-500/20 px-3.5 py-2 text-xs font-black text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-50"
              :disabled="Boolean(busyId)"
              @click="reject(item)"
            >
              <i class="fa-solid fa-eye-slash" aria-hidden="true"></i>
              {{ item.status === 'approved' ? 'Ocultar' : 'Rechazar' }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-full border border-red-300/30 bg-red-500/15 px-3 py-2 text-xs font-black text-red-200 transition hover:bg-red-500/25 disabled:opacity-50"
              :disabled="Boolean(busyId)"
              title="Eliminar comentario"
              @click="remove(item)"
            >
              <i class="fa-solid fa-trash" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="totalPages > 1" class="mt-5 flex items-center justify-between gap-3">
      <p class="text-xs font-bold text-slate-400">
        Página {{ page }} de {{ totalPages }} · {{ total }} comentarios
      </p>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-black text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
          :disabled="page <= 1 || isLoading"
          @click="goToPage(page - 1)"
        >
          Anterior
        </button>
        <button
          type="button"
          class="rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-black text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
          :disabled="page >= totalPages || isLoading"
          @click="goToPage(page + 1)"
        >
          Siguiente
        </button>
      </div>
    </div>
  </article>
</template>
