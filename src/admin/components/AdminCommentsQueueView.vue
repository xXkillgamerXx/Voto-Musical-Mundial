<script setup>
import { withAppBase } from '../../utils/appBase'
import AdminPollCommentsModerationPanel from './AdminPollCommentsModerationPanel.vue'

const backHref = withAppBase('/admin/comentarios')
</script>

<template>
  <section class="space-y-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">Comentarios</p>
        <h2 class="mt-1 text-2xl font-black text-white">Cola de moderación</h2>
        <p class="mt-1 text-sm text-slate-400">
          Comentarios de todas las votaciones. Filtra por estado y aprueba, oculta o elimina.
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

    <AdminPollCommentsModerationPanel />
  </section>
</template>
