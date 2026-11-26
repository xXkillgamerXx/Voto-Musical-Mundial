<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  getModerationCommentsSummary,
  hideAllPollComments,
  setPollCommentsMode,
} from '../../services/api/adminApi'
import { withAppBase } from '../../utils/appBase'
import AdminCommentsGlobalActionsModal from './AdminCommentsGlobalActionsModal.vue'
import AdminConfirmModal from './AdminConfirmModal.vue'

const modeOptions = [
  { value: 'open', label: 'Libres' },
  { value: 'moderated', label: 'Con aprobación' },
  { value: 'disabled', label: 'Desactivados' },
]

const globalOpen = ref(false)
const queueHref = withAppBase('/admin/comentarios/cola')
const pollHref = (pollId) => withAppBase(`/admin/comentarios/votacion/${encodeURIComponent(pollId)}`)

const polls = ref([])
const totals = ref({ pending: 0, approved: 0, rejected: 0, total: 0 })
const isLoading = ref(true)
const errorMessage = ref('')
const successMessage = ref('')
const busyPollId = ref('')
const search = ref('')
const onlyWithComments = ref(false)
const hideTarget = ref(null)

const hideMessage = computed(() => {
  const poll = hideTarget.value
  if (!poll) return ''
  const visible = poll.counts.approved + poll.counts.pending
  return `Se ocultarán ${visible} comentarios de "${poll.title}". Dejarán de verse al público.`
})

const visiblePolls = computed(() => {
  const term = search.value.trim().toLowerCase()
  return polls.value.filter((poll) => {
    if (onlyWithComments.value && !poll.counts.total) return false
    if (term && !String(poll.title || '').toLowerCase().includes(term)) return false
    return true
  })
})

const flash = (message) => {
  successMessage.value = message
  window.setTimeout(() => {
    if (successMessage.value === message) successMessage.value = ''
  }, 3500)
}

const loadSummary = async () => {
  try {
    const data = await getModerationCommentsSummary()
    polls.value = Array.isArray(data?.items) ? data.items : []
    totals.value = {
      pending: Number(data?.totals?.pending || 0),
      approved: Number(data?.totals?.approved || 0),
      rejected: Number(data?.totals?.rejected || 0),
      total: Number(data?.totals?.total || 0),
    }
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo cargar el resumen de comentarios.'
  } finally {
    isLoading.value = false
  }
}

const onGlobalDone = async (message) => {
  flash(message)
  await loadSummary()
}

const changeMode = async (poll, mode) => {
  if (mode === poll.commentsMode) return
  busyPollId.value = poll.id
  errorMessage.value = ''
  try {
    await setPollCommentsMode(poll.id, mode)
    poll.commentsMode = mode
    flash(`Modo de comentarios actualizado en "${poll.title}".`)
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo cambiar el modo de comentarios.'
  } finally {
    busyPollId.value = ''
  }
}

const askHideAll = (poll) => {
  if (!(poll.counts.approved + poll.counts.pending)) return
  hideTarget.value = poll
}

const hideAll = async () => {
  const poll = hideTarget.value
  if (!poll) return
  busyPollId.value = poll.id
  errorMessage.value = ''
  try {
    const result = await hideAllPollComments(poll.id)
    flash(`${result?.hidden ?? 0} comentarios ocultados en "${poll.title}".`)
    await loadSummary()
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudieron ocultar los comentarios.'
  } finally {
    busyPollId.value = ''
    hideTarget.value = null
  }
}

onMounted(loadSummary)
</script>

<template>
  <section class="space-y-6">
    <div>
      <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">Comunidad</p>
      <h2 class="mt-1 text-2xl font-black text-white">Comentarios de votaciones</h2>
      <p class="mt-1 text-sm text-slate-400">
        Define cómo se comenta en cada votación y entra a una votación para moderar sus comentarios.
      </p>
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

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <article class="rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-amber-200">Pendientes</p>
        <p class="mt-2 text-3xl font-black text-white">{{ totals.pending }}</p>
      </article>
      <article class="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-emerald-200">Visibles</p>
        <p class="mt-2 text-3xl font-black text-white">{{ totals.approved }}</p>
      </article>
      <article class="rounded-2xl border border-red-300/25 bg-red-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-red-200">Ocultos</p>
        <p class="mt-2 text-3xl font-black text-white">{{ totals.rejected }}</p>
      </article>
      <article class="rounded-2xl border border-cyan-300/25 bg-cyan-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-cyan-200">Total</p>
        <p class="mt-2 text-3xl font-black text-white">{{ totals.total }}</p>
      </article>
    </div>

    <div class="grid gap-3 md:grid-cols-2">
      <button
        type="button"
        class="flex items-center justify-between gap-4 rounded-3xl border border-fuchsia-300/25 bg-fuchsia-500/10 p-5 text-left transition hover:bg-fuchsia-500/15"
        @click="globalOpen = true"
      >
        <span>
          <span class="block text-base font-black text-white">
            <i class="fa-solid fa-sliders mr-2 text-fuchsia-300" aria-hidden="true"></i>
            Acciones para todas las votaciones
          </span>
          <span class="mt-1 block text-sm font-semibold text-slate-300">
            Liberar, moderar, restringir u ocultar en todas a la vez.
          </span>
        </span>
        <i class="fa-solid fa-up-right-from-square text-fuchsia-200" aria-hidden="true"></i>
      </button>
      <a
        :href="queueHref"
        class="flex items-center justify-between gap-4 rounded-3xl border border-cyan-300/25 bg-cyan-500/10 p-5 transition hover:bg-cyan-500/15"
      >
        <span>
          <span class="block text-base font-black text-white">
            <i class="fa-solid fa-list-check mr-2 text-cyan-300" aria-hidden="true"></i>
            Cola de moderación completa
          </span>
          <span class="mt-1 block text-sm font-semibold text-slate-300">
            Pendientes y comentarios de todas las votaciones, con acciones en bloque.
          </span>
        </span>
        <i class="fa-solid fa-arrow-right text-cyan-200" aria-hidden="true"></i>
      </a>
    </div>

    <article class="rounded-3xl border border-white/10 bg-[#090b19] p-5 sm:p-6">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 class="text-lg font-black text-white">Votaciones</h3>
          <p class="text-sm text-slate-400">Modo de comentarios por votación. Los cambios se aplican al instante.</p>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <input
            v-model="search"
            type="search"
            placeholder="Buscar votación..."
            class="w-full rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white outline-none placeholder:text-slate-500 focus:border-cyan-300/50 sm:w-56"
          />
          <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-black text-slate-200">
            <input v-model="onlyWithComments" type="checkbox" class="size-4 accent-cyan-400" />
            Solo con comentarios
          </label>
        </div>
      </div>

      <p v-if="isLoading" class="mt-5 text-sm font-bold text-slate-400">Cargando votaciones...</p>
      <p v-else-if="!visiblePolls.length" class="mt-5 text-sm font-bold text-slate-400">
        No hay votaciones que coincidan.
      </p>

      <div v-else class="mt-5 space-y-3">
        <div
          v-for="poll in visiblePolls"
          :key="poll.id"
          class="rounded-2xl border border-white/10 bg-white/5 p-4"
        >
          <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div class="min-w-0">
              <p class="truncate text-sm font-black text-white">{{ poll.title }}</p>
              <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-black">
                <span
                  v-if="poll.counts.pending"
                  class="rounded-full border border-amber-300/40 bg-amber-500/15 px-2.5 py-0.5 text-amber-200"
                >
                  {{ poll.counts.pending }} pendientes
                </span>
                <span class="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-200">
                  {{ poll.counts.approved }} visibles
                </span>
                <span class="rounded-full border border-red-300/30 bg-red-500/10 px-2.5 py-0.5 text-red-200">
                  {{ poll.counts.rejected }} ocultos
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <select
                :value="poll.commentsMode"
                class="rounded-full border border-white/10 bg-slate-900 px-3.5 py-2 text-xs font-black text-white outline-none focus:border-cyan-300/50 disabled:opacity-50"
                :disabled="busyPollId === poll.id"
                :aria-label="`Modo de comentarios de ${poll.title}`"
                @change="changeMode(poll, $event.target.value)"
              >
                <option v-for="option in modeOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <a
                :href="pollHref(poll.id)"
                class="rounded-full border border-cyan-300/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-black text-cyan-100 transition hover:bg-cyan-500/25"
              >
                Moderar comentarios
              </a>
              <button
                type="button"
                class="rounded-full border border-red-300/30 bg-red-500/15 px-3.5 py-2 text-xs font-black text-red-200 transition hover:bg-red-500/25 disabled:opacity-40"
                :disabled="busyPollId === poll.id || !(poll.counts.approved + poll.counts.pending)"
                @click="askHideAll(poll)"
              >
                Ocultar todos
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>

    <AdminCommentsGlobalActionsModal
      :open="globalOpen"
      :polls-count="polls.length"
      :visible-count="totals.approved + totals.pending"
      @close="globalOpen = false"
      @done="onGlobalDone"
    />

    <AdminConfirmModal
      :open="Boolean(hideTarget)"
      title="Ocultar todos los comentarios"
      :message="hideMessage"
      confirm-label="Sí, ocultar todos"
      tone="danger"
      :busy="Boolean(hideTarget) && busyPollId === hideTarget.id"
      @confirm="hideAll"
      @cancel="hideTarget = null"
    />
  </section>
</template>
