<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  getModerationCommentsSummary,
  hideAllComments,
  setAllPollsCommentsMode,
} from '../../services/api/adminApi'
import { withAppBase } from '../../utils/appBase'
import AdminConfirmModal from './AdminConfirmModal.vue'

const commentsHref = withAppBase('/admin/comentarios')

const pollsCount = ref(0)
const totals = ref({ pending: 0, approved: 0, rejected: 0, total: 0 })
const modeCounts = ref({ open: 0, moderated: 0, disabled: 0 })
const isLoading = ref(true)
const isBusy = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const pendingAction = ref(null)

const visibleCount = computed(() => totals.value.approved + totals.value.pending)

const actions = computed(() => [
  {
    key: 'open',
    kind: 'mode',
    label: 'Liberar todo',
    description: 'Todos pueden comentar y el comentario se publica al instante.',
    icon: 'fa-solid fa-lock-open',
    tone: 'success',
    card: 'border-emerald-300/30 bg-emerald-500/10',
    confirmMessage: `Todas las votaciones (${pollsCount.value}) pasarán a comentarios libres: se publican al instante, sin aprobación.`,
  },
  {
    key: 'moderated',
    kind: 'mode',
    label: 'Moderar todo',
    description: 'Cada comentario nuevo queda pendiente hasta que lo apruebes.',
    icon: 'fa-solid fa-user-shield',
    tone: 'warning',
    card: 'border-amber-300/30 bg-amber-500/10',
    confirmMessage: `Todas las votaciones (${pollsCount.value}) pasarán a "con aprobación": los comentarios nuevos esperarán tu OK.`,
  },
  {
    key: 'disabled',
    kind: 'mode',
    label: 'Restringir todo',
    description: 'Nadie puede comentar en ninguna votación.',
    icon: 'fa-solid fa-ban',
    tone: 'danger',
    card: 'border-red-300/30 bg-red-500/10',
    confirmMessage: `Se desactivarán los comentarios en las ${pollsCount.value} votaciones. Nadie podrá comentar.`,
  },
  {
    key: 'hide-all',
    kind: 'hide',
    label: 'Ocultar todos los comentarios',
    description: 'Oculta los comentarios actuales (visibles y pendientes) de todas las votaciones.',
    icon: 'fa-solid fa-eye-slash',
    tone: 'danger',
    card: 'border-fuchsia-300/30 bg-fuchsia-500/10',
    confirmMessage: `Se ocultarán ${visibleCount.value} comentarios de todas las votaciones. Dejarán de verse al público.`,
  },
])

const flash = (message) => {
  successMessage.value = message
  window.setTimeout(() => {
    if (successMessage.value === message) successMessage.value = ''
  }, 4000)
}

const loadSummary = async () => {
  try {
    const data = await getModerationCommentsSummary()
    const items = Array.isArray(data?.items) ? data.items : []
    pollsCount.value = items.length
    totals.value = {
      pending: Number(data?.totals?.pending || 0),
      approved: Number(data?.totals?.approved || 0),
      rejected: Number(data?.totals?.rejected || 0),
      total: Number(data?.totals?.total || 0),
    }
    const counts = { open: 0, moderated: 0, disabled: 0 }
    for (const poll of items) {
      if (counts[poll.commentsMode] !== undefined) counts[poll.commentsMode] += 1
    }
    modeCounts.value = counts
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo cargar el resumen.'
  } finally {
    isLoading.value = false
  }
}

const askConfirm = (action) => {
  if (action.kind === 'hide' && !visibleCount.value) return
  pendingAction.value = action
}

const cancelConfirm = () => {
  if (!isBusy.value) pendingAction.value = null
}

const runAction = async () => {
  const action = pendingAction.value
  if (!action || isBusy.value) return
  isBusy.value = true
  errorMessage.value = ''
  try {
    if (action.kind === 'mode') {
      const result = await setAllPollsCommentsMode(action.key)
      flash(`${action.label}: ${result?.updated ?? 0} votaciones actualizadas.`)
    } else {
      const result = await hideAllComments()
      flash(`${result?.hidden ?? 0} comentarios ocultados en todas las votaciones.`)
    }
    pendingAction.value = null
    await loadSummary()
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo aplicar la acción.'
    pendingAction.value = null
  } finally {
    isBusy.value = false
  }
}

onMounted(loadSummary)
</script>

<template>
  <section class="space-y-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">Comentarios</p>
        <h2 class="mt-1 text-2xl font-black text-white">Acciones para todas las votaciones</h2>
        <p class="mt-1 text-sm text-slate-400">
          Aplica una regla a todas las votaciones a la vez. Cada acción te pedirá confirmación.
        </p>
      </div>
      <a
        :href="commentsHref"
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

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <article class="rounded-2xl border border-white/10 bg-white/5 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-slate-400">Votaciones</p>
        <p class="mt-2 text-3xl font-black text-white">{{ isLoading ? '…' : pollsCount }}</p>
      </article>
      <article class="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-emerald-200">Libres</p>
        <p class="mt-2 text-3xl font-black text-white">{{ isLoading ? '…' : modeCounts.open }}</p>
      </article>
      <article class="rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-amber-200">Con aprobación</p>
        <p class="mt-2 text-3xl font-black text-white">{{ isLoading ? '…' : modeCounts.moderated }}</p>
      </article>
      <article class="rounded-2xl border border-red-300/25 bg-red-500/10 p-4">
        <p class="text-xs font-black uppercase tracking-wider text-red-200">Desactivadas</p>
        <p class="mt-2 text-3xl font-black text-white">{{ isLoading ? '…' : modeCounts.disabled }}</p>
      </article>
    </div>

    <div class="grid gap-4 md:grid-cols-2">
      <button
        v-for="action in actions"
        :key="action.key"
        type="button"
        class="flex flex-col items-start gap-2 rounded-3xl border p-5 text-left transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40"
        :class="action.card"
        :disabled="isLoading || isBusy || (action.kind === 'hide' && !visibleCount)"
        @click="askConfirm(action)"
      >
        <span class="text-base font-black text-white">
          <i :class="action.icon" class="mr-2" aria-hidden="true"></i>{{ action.label }}
        </span>
        <span class="text-sm font-semibold text-slate-300">{{ action.description }}</span>
        <span v-if="action.kind === 'hide'" class="text-xs font-black text-fuchsia-200">
          {{ visibleCount }} comentarios actuales
        </span>
      </button>
    </div>

    <AdminConfirmModal
      :open="Boolean(pendingAction)"
      :title="pendingAction ? pendingAction.label : ''"
      :message="pendingAction ? pendingAction.confirmMessage : ''"
      :confirm-label="pendingAction ? `Sí, ${pendingAction.label.toLowerCase()}` : 'Confirmar'"
      :tone="pendingAction ? pendingAction.tone : 'danger'"
      :busy="isBusy"
      @confirm="runAction"
      @cancel="cancelConfirm"
    />
  </section>
</template>
