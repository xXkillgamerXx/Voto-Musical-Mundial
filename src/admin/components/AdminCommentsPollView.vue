<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  getModerationCommentsSummary,
  hideAllPollComments,
  setPollCommentsMode,
} from '../../services/api/adminApi'
import { locationPath, withAppBase } from '../../utils/appBase'
import AdminConfirmModal from './AdminConfirmModal.vue'
import AdminPollCommentsModerationPanel from './AdminPollCommentsModerationPanel.vue'

const modeOptions = [
  { value: 'open', label: 'Libres' },
  { value: 'moderated', label: 'Con aprobación' },
  { value: 'disabled', label: 'Desactivados' },
]

const backHref = withAppBase('/admin/comentarios')

const pollId = computed(() => {
  const match = locationPath().match(/^\/admin\/comentarios\/votacion\/([^/]+)$/)
  return match ? decodeURIComponent(match[1]) : ''
})

const poll = ref(null)
const isLoading = ref(true)
const isModeBusy = ref(false)
const isHideBusy = ref(false)
const hideOpen = ref(false)
const panelKey = ref(0)
const errorMessage = ref('')
const successMessage = ref('')

const visibleCount = computed(() => (poll.value ? poll.value.counts.approved + poll.value.counts.pending : 0))

const hideMessage = computed(() =>
  poll.value
    ? `Se ocultarán ${visibleCount.value} comentarios de "${poll.value.title}". Dejarán de verse al público.`
    : '',
)

const flash = (message) => {
  successMessage.value = message
  window.setTimeout(() => {
    if (successMessage.value === message) successMessage.value = ''
  }, 3500)
}

const loadPoll = async () => {
  try {
    const data = await getModerationCommentsSummary()
    const items = Array.isArray(data?.items) ? data.items : []
    poll.value = items.find((item) => item.id === pollId.value) || null
    if (!poll.value) errorMessage.value = 'Esta votación no existe o ya no está disponible.'
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo cargar la votación.'
  } finally {
    isLoading.value = false
  }
}

const changeMode = async (mode) => {
  if (!poll.value || mode === poll.value.commentsMode) return
  isModeBusy.value = true
  errorMessage.value = ''
  try {
    await setPollCommentsMode(poll.value.id, mode)
    poll.value.commentsMode = mode
    flash('Modo de comentarios actualizado.')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo cambiar el modo de comentarios.'
  } finally {
    isModeBusy.value = false
  }
}

const hideAll = async () => {
  if (!poll.value || isHideBusy.value) return
  isHideBusy.value = true
  errorMessage.value = ''
  try {
    const result = await hideAllPollComments(poll.value.id)
    flash(`${result?.hidden ?? 0} comentarios ocultados.`)
    hideOpen.value = false
    await loadPoll()
    panelKey.value += 1
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudieron ocultar los comentarios.'
    hideOpen.value = false
  } finally {
    isHideBusy.value = false
  }
}

const onPanelChanged = () => {
  loadPoll()
}

onMounted(loadPoll)
</script>

<template>
  <section class="space-y-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div class="min-w-0">
        <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">Comentarios de votación</p>
        <h2 class="mt-1 truncate text-2xl font-black text-white">
          {{ poll ? poll.title : isLoading ? 'Cargando...' : 'Votación' }}
        </h2>
        <p class="mt-1 text-sm text-slate-400">
          Aprueba los comentarios que quieres mostrar o oculta los que no deben aparecer.
        </p>
      </div>
      <a
        :href="backHref"
        class="self-start rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black text-slate-200 transition hover:bg-white/10"
      >
        <i class="fa-solid fa-arrow-left mr-1.5" aria-hidden="true"></i>
        Volver a comentarios
      </a>
    </div>

    <p
      v-if="errorMessage"
      class="rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="successMessage"
      class="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200"
    >
      {{ successMessage }}
    </p>

    <article v-if="poll" class="rounded-3xl border border-white/10 bg-[#090b19] p-5 sm:p-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex flex-wrap gap-2 text-[11px] font-black">
          <span class="rounded-full border border-amber-300/40 bg-amber-500/15 px-2.5 py-1 text-amber-200">
            {{ poll.counts.pending }} pendientes
          </span>
          <span class="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200">
            {{ poll.counts.approved }} visibles
          </span>
          <span class="rounded-full border border-red-300/30 bg-red-500/10 px-2.5 py-1 text-red-200">
            {{ poll.counts.rejected }} ocultos
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <label class="text-xs font-black text-slate-300" for="poll-comments-mode">Modo:</label>
          <select
            id="poll-comments-mode"
            :value="poll.commentsMode"
            class="rounded-full border border-white/10 bg-slate-900 px-3.5 py-2 text-xs font-black text-white outline-none focus:border-cyan-300/50 disabled:opacity-50"
            :disabled="isModeBusy"
            @change="changeMode($event.target.value)"
          >
            <option v-for="option in modeOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
          <button
            type="button"
            class="rounded-full border border-red-300/30 bg-red-500/15 px-3.5 py-2 text-xs font-black text-red-200 transition hover:bg-red-500/25 disabled:opacity-40"
            :disabled="isHideBusy || !visibleCount"
            @click="hideOpen = true"
          >
            Ocultar todos
          </button>
        </div>
      </div>
    </article>

    <AdminPollCommentsModerationPanel
      v-if="poll"
      :key="panelKey"
      :poll-id="poll.id"
      :comments-mode="poll.commentsMode"
      @changed="onPanelChanged"
    />

    <AdminConfirmModal
      :open="hideOpen"
      title="Ocultar todos los comentarios"
      :message="hideMessage"
      confirm-label="Sí, ocultar todos"
      tone="danger"
      :busy="isHideBusy"
      @confirm="hideAll"
      @cancel="hideOpen = false"
    />
  </section>
</template>
