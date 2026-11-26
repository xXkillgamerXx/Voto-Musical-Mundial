<script setup>
import { onBeforeUnmount, watch } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: 'Confirmar acción' },
  message: { type: String, default: '' },
  confirmLabel: { type: String, default: 'Confirmar' },
  cancelLabel: { type: String, default: 'Cancelar' },
  tone: { type: String, default: 'danger' },
  busy: { type: Boolean, default: false },
})

const emit = defineEmits(['confirm', 'cancel'])

const onKeydown = (event) => {
  if (event.key === 'Escape' && props.open && !props.busy) emit('cancel')
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

const toneClass = {
  danger: 'border-red-300/40 bg-red-500/80 text-white hover:bg-red-500',
  warning: 'border-amber-300/40 bg-amber-500/80 text-slate-950 hover:bg-amber-400',
  success: 'border-emerald-300/40 bg-emerald-500/80 text-slate-950 hover:bg-emerald-400',
  info: 'border-cyan-300/40 bg-cyan-500/80 text-slate-950 hover:bg-cyan-400',
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      @click.self="!busy && emit('cancel')"
    >
      <div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0d1024] p-6 shadow-2xl">
        <h3 class="text-lg font-black text-white">{{ title }}</h3>
        <p class="mt-3 whitespace-pre-line text-sm font-semibold leading-6 text-slate-300">{{ message }}</p>
        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            class="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            :disabled="busy"
            @click="emit('cancel')"
          >
            {{ cancelLabel }}
          </button>
          <button
            type="button"
            class="rounded-full border px-4 py-2 text-xs font-black transition disabled:opacity-60"
            :class="toneClass[tone] || toneClass.danger"
            :disabled="busy"
            @click="emit('confirm')"
          >
            {{ busy ? 'Aplicando...' : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
