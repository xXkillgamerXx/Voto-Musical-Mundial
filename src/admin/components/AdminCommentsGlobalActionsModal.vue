<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { hideAllComments, setAllPollsCommentsMode } from '../../services/api/adminApi'

const props = defineProps({
  open: { type: Boolean, default: false },
  pollsCount: { type: Number, default: 0 },
  visibleCount: { type: Number, default: 0 },
})

const emit = defineEmits(['close', 'done'])

const selected = ref(null)
const isBusy = ref(false)
const errorMessage = ref('')

const actions = computed(() => [
  {
    key: 'open',
    kind: 'mode',
    label: 'Liberar todo',
    description: 'Todos comentan y se publica al instante.',
    icon: 'fa-solid fa-lock-open',
    card: 'border-emerald-300/30 bg-emerald-500/10 hover:bg-emerald-500/20',
    confirmTone: 'bg-emerald-500/80 text-slate-950 hover:bg-emerald-400',
    confirmMessage: `Las ${props.pollsCount} votaciones pasarán a comentarios libres: se publican al instante, sin aprobación.`,
  },
  {
    key: 'moderated',
    kind: 'mode',
    label: 'Moderar todo',
    description: 'Cada comentario nuevo espera tu aprobación.',
    icon: 'fa-solid fa-user-shield',
    card: 'border-amber-300/30 bg-amber-500/10 hover:bg-amber-500/20',
    confirmTone: 'bg-amber-500/80 text-slate-950 hover:bg-amber-400',
    confirmMessage: `Las ${props.pollsCount} votaciones pasarán a "con aprobación": los comentarios nuevos esperarán tu OK.`,
  },
  {
    key: 'disabled',
    kind: 'mode',
    label: 'Restringir todo',
    description: 'Nadie puede comentar en ninguna votación.',
    icon: 'fa-solid fa-ban',
    card: 'border-red-300/30 bg-red-500/10 hover:bg-red-500/20',
    confirmTone: 'bg-red-500/80 text-white hover:bg-red-500',
    confirmMessage: `Se desactivarán los comentarios en las ${props.pollsCount} votaciones. Los comentarios que ya existen seguirán visibles.`,
  },
  {
    key: 'hide-all',
    kind: 'hide',
    label: 'Ocultar todos los comentarios',
    description: `Oculta los ${props.visibleCount} comentarios actuales de todas las votaciones.`,
    icon: 'fa-solid fa-eye-slash',
    card: 'border-fuchsia-300/30 bg-fuchsia-500/10 hover:bg-fuchsia-500/20',
    confirmTone: 'bg-red-500/80 text-white hover:bg-red-500',
    confirmMessage: `Se ocultarán ${props.visibleCount} comentarios de todas las votaciones. Dejarán de verse al público.`,
    disabled: !props.visibleCount,
  },
])

const close = () => {
  if (isBusy.value) return
  emit('close')
}

const confirmAction = async () => {
  const action = selected.value
  if (!action || isBusy.value) return
  isBusy.value = true
  errorMessage.value = ''
  try {
    let message
    if (action.kind === 'mode') {
      const result = await setAllPollsCommentsMode(action.key)
      message = `${action.label}: ${result?.updated ?? 0} votaciones actualizadas.`
    } else {
      const result = await hideAllComments()
      message = `${result?.hidden ?? 0} comentarios ocultados en todas las votaciones.`
    }
    emit('done', message)
    emit('close')
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo aplicar la acción.'
  } finally {
    isBusy.value = false
  }
}

const onKeydown = (event) => {
  if (event.key !== 'Escape' || !props.open || isBusy.value) return
  if (selected.value) selected.value = null
  else emit('close')
}

watch(
  () => props.open,
  (isOpen) => {
    selected.value = null
    errorMessage.value = ''
    if (isOpen) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      @click.self="close"
    >
      <div class="w-full max-w-xl rounded-3xl border border-white/10 bg-[#0d1024] p-6 shadow-2xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-black text-white">Acciones para todas las votaciones</h3>
            <p class="mt-1 text-sm text-slate-400">
              {{ selected ? 'Confirma la acción antes de aplicarla.' : 'Liberar, moderar, restringir u ocultar en todas a la vez.' }}
            </p>
          </div>
          <button
            type="button"
            class="grid size-8 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
            aria-label="Cerrar"
            :disabled="isBusy"
            @click="close"
          >
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>

        <p
          v-if="errorMessage"
          class="mt-4 rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200"
        >
          {{ errorMessage }}
        </p>

        <div v-if="!selected" class="mt-5 grid gap-3 sm:grid-cols-2">
          <button
            v-for="action in actions"
            :key="action.key"
            type="button"
            class="flex flex-col items-start gap-1.5 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-40"
            :class="action.card"
            :disabled="action.disabled"
            @click="selected = action"
          >
            <span class="text-sm font-black text-white">
              <i :class="action.icon" class="mr-2" aria-hidden="true"></i>{{ action.label }}
            </span>
            <span class="text-xs font-semibold text-slate-300">{{ action.description }}</span>
          </button>
        </div>

        <div v-else class="mt-5">
          <div class="rounded-2xl border border-white/10 bg-white/5 p-4">
            <p class="text-sm font-black text-white">
              <i :class="selected.icon" class="mr-2" aria-hidden="true"></i>{{ selected.label }}
            </p>
            <p class="mt-2 text-sm font-semibold leading-6 text-slate-300">{{ selected.confirmMessage }}</p>
          </div>
          <div class="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              class="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
              :disabled="isBusy"
              @click="selected = null"
            >
              Volver
            </button>
            <button
              type="button"
              class="rounded-full border border-white/10 px-4 py-2 text-xs font-black transition disabled:opacity-60"
              :class="selected.confirmTone"
              :disabled="isBusy"
              @click="confirmAction"
            >
              {{ isBusy ? 'Aplicando...' : `Sí, ${selected.label.toLowerCase()}` }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
