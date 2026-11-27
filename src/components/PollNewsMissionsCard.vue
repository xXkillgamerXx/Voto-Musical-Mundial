<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { createMissionVisitToken, getMissions } from '../services/api/missionsApi'
import { getStoredAuth, onStoredAuthChange } from '../services/api/client'
import { requestAndRegisterPushToken } from '../services/firebasePush'
import { routePath } from '../utils/localizedRoutes'

const NEWS_MISSION_TYPES = new Set(['read_news', 'comment_news', 'enable_notifications', 'visit_page'])
const MAX_ROWS = 3

const { locale } = useI18n()
const isEn = computed(() => String(locale.value || 'es').toLowerCase().startsWith('en'))
const rows = ref([])
const loading = ref(true)
const busyId = ref('')
const message = ref('')
let unsubscribeAuth = null

const isLoggedIn = () => {
  const auth = getStoredAuth()
  return Boolean(auth?.accessToken && auth?.user && !auth.user.isAnonymous)
}

const newsHomeUrl = () => {
  const host = window.location.hostname
  const base = host === 'localhost' || host === '127.0.0.1' ? window.location.origin : 'https://www.musicmundial.com'
  return isEn.value ? `${base}/` : `${base}/es/`
}

const missionsHref = computed(() => routePath('missions', locale.value))

const copy = computed(() =>
  isEn.value
    ? {
        eyebrow: 'Earn points',
        title: 'Missions on Music Mundial News',
        subtitle: 'Read, comment and turn on alerts to earn points for your next votes.',
        read: 'Read news',
        comment: 'Comment on news',
        push: 'Enable notifications',
        go: 'Go to News',
        allMissions: 'See all missions',
        done: 'Done',
        pushDenied: 'Allow notifications in your browser to complete this mission.',
        error: 'Could not complete that right now. Try again.',
        fallbackRead: 'Read the latest music news',
        fallbackComment: 'Join the conversation in the comments',
        fallbackPush: 'Get alerts for news and polls',
      }
    : {
        eyebrow: 'Gana puntos',
        title: 'Misiones en Music Mundial Noticias',
        subtitle: 'Lee, comenta y activa alertas para ganar puntos para tus próximos votos.',
        read: 'Leer noticias',
        comment: 'Comentar noticias',
        push: 'Activar notificaciones',
        go: 'Ir a Noticias',
        allMissions: 'Ver todas las misiones',
        done: 'Listo',
        pushDenied: 'Permite las notificaciones en tu navegador para completar esta misión.',
        error: 'No se pudo completar ahora. Inténtalo de nuevo.',
        fallbackRead: 'Lee las últimas noticias de música',
        fallbackComment: 'Participa en los comentarios',
        fallbackPush: 'Recibe alertas de noticias y votaciones',
      },
)

const iconFor = (type) => {
  if (type === 'comment_news') return 'fa-solid fa-comments'
  if (type === 'enable_notifications') return 'fa-solid fa-bell'
  return 'fa-solid fa-newspaper'
}

const labelFor = (mission) => {
  if (mission.title) return mission.title
  if (mission.type === 'comment_news') return copy.value.comment
  if (mission.type === 'enable_notifications') return copy.value.push
  return copy.value.read
}

const strip = (value) => String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const newsMissions = computed(() =>
  rows.value
    .filter((mission) => mission.active !== false && NEWS_MISSION_TYPES.has(String(mission.type || '')))
    .map((mission) => {
      const target = Math.max(1, Number(mission.target || 1))
      const progress = Math.min(target, Number(mission.progress || 0))
      const done = Boolean(mission.completedAt || mission.rewardedAt || progress >= target)
      return {
        id: String(mission.id),
        type: String(mission.type),
        title: strip(mission.title),
        actionUrl: mission.actionUrl || mission.url || '',
        visitUrls: Array.isArray(mission.visitUrls) ? mission.visitUrls : [],
        target,
        progress,
        done,
        percent: Math.round((progress / target) * 100),
        points: Number(mission.rewardPoints || 0),
      }
    })
    .sort((a, b) => Number(a.done) - Number(b.done)),
)

const visibleMissions = computed(() => newsMissions.value.slice(0, MAX_ROWS))
const allDone = computed(() => newsMissions.value.length > 0 && newsMissions.value.every((item) => item.done))

const fallbackRows = computed(() => [
  { key: 'read', type: 'read_news', label: copy.value.fallbackRead },
  { key: 'comment', type: 'comment_news', label: copy.value.fallbackComment },
  { key: 'push', type: 'enable_notifications', label: copy.value.fallbackPush },
])

const load = async () => {
  try {
    const data = await getMissions()
    rows.value = Array.isArray(data) ? data : []
  } catch {
    rows.value = []
  } finally {
    loading.value = false
  }
}

const requestLogin = () => {
  window.dispatchEvent(new CustomEvent('vmm:open-auth', { detail: { reason: 'missions' } }))
}

const enablePush = async (missionId = 'push') => {
  busyId.value = missionId
  message.value = ''
  try {
    const result = await requestAndRegisterPushToken()
    if (!result?.ok) {
      message.value = result?.permission === 'denied' ? copy.value.pushDenied : copy.value.error
      return
    }
    await load()
  } catch {
    message.value = copy.value.error
  } finally {
    busyId.value = ''
  }
}

const openNews = async (mission) => {
  if (!isLoggedIn()) {
    requestLogin()
    return
  }

  const fallbackUrl = mission?.actionUrl || newsHomeUrl()
  if (mission?.type === 'visit_page' && mission.id && !mission.done) {
    busyId.value = mission.id
    try {
      const visit = await createMissionVisitToken(mission.id)
      window.open(visit?.url || fallbackUrl, '_blank', 'noopener,noreferrer')
      await load()
      return
    } catch {
      // Fall through to a plain open.
    } finally {
      busyId.value = ''
    }
  }

  window.open(fallbackUrl, '_blank', 'noopener,noreferrer')
}

const runAction = async (mission) => {
  if (!isLoggedIn()) {
    requestLogin()
    return
  }
  if (mission.type === 'enable_notifications') {
    await enablePush(mission.id)
    return
  }
  await openNews(mission)
}

const runFallback = async (item) => {
  if (!isLoggedIn()) {
    requestLogin()
    return
  }
  if (item.type === 'enable_notifications') {
    await enablePush('push')
    return
  }
  window.open(newsHomeUrl(), '_blank', 'noopener,noreferrer')
}

const actionLabel = (mission) => {
  if (mission.done) return copy.value.done
  if (mission.type === 'enable_notifications') return copy.value.push
  if (mission.type === 'comment_news') return copy.value.comment
  return copy.value.read
}

onMounted(() => {
  void load()
  unsubscribeAuth = onStoredAuthChange?.(() => {
    void load()
  })
})

onUnmounted(() => {
  if (typeof unsubscribeAuth === 'function') unsubscribeAuth()
})
</script>

<template>
  <section
    class="mx-auto mt-10 w-full max-w-5xl rounded-3xl border border-fuchsia-300/20 bg-linear-to-br from-[#1b1432] via-[#15112a] to-[#101226] p-4 shadow-xl shadow-fuchsia-950/20 sm:p-5"
    aria-label="Misiones de noticias"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-[10px] font-black uppercase tracking-[0.3em] text-amber-300">{{ copy.eyebrow }}</p>
        <h2 class="mt-1 text-lg font-black leading-tight text-white sm:text-xl">{{ copy.title }}</h2>
        <p class="mt-1 text-xs font-semibold text-white/60">{{ copy.subtitle }}</p>
      </div>
      <a
        :href="missionsHref"
        class="shrink-0 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-white/80 transition hover:bg-white/10"
      >
        {{ copy.allMissions }} →
      </a>
    </div>

    <div v-if="loading" class="mt-4 h-16 animate-pulse rounded-2xl bg-white/5"></div>

    <ul v-else-if="visibleMissions.length" class="mt-4 space-y-2.5">
      <li
        v-for="mission in visibleMissions"
        :key="mission.id"
        class="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/25 p-3"
      >
        <span
          class="grid size-10 shrink-0 place-items-center rounded-xl bg-fuchsia-500/15 text-fuchsia-200"
          aria-hidden="true"
        >
          <i :class="iconFor(mission.type)"></i>
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-black text-white">{{ labelFor(mission) }}</p>
          <div class="mt-1.5 flex items-center gap-2">
            <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <div
                class="h-full rounded-full bg-linear-to-r from-amber-300 to-fuchsia-500 transition-all"
                :style="{ width: `${mission.percent}%` }"
              ></div>
            </div>
            <span class="text-[10px] font-black tabular-nums text-white/60">{{ mission.progress }}/{{ mission.target }}</span>
          </div>
        </div>
        <span v-if="mission.points" class="hidden shrink-0 text-xs font-black text-amber-200 sm:block">
          +{{ mission.points }} pts
        </span>
        <button
          type="button"
          class="shrink-0 rounded-xl px-3 py-2 text-[11px] font-black uppercase tracking-wide transition disabled:opacity-60"
          :class="
            mission.done
              ? 'border border-emerald-300/30 bg-emerald-400/10 text-emerald-200'
              : 'bg-linear-to-r from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-fuchsia-950/30 hover:scale-[1.03]'
          "
          :disabled="mission.done || busyId === mission.id"
          @click="runAction(mission)"
        >
          {{ busyId === mission.id ? '…' : actionLabel(mission) }}
        </button>
      </li>
    </ul>

    <ul v-else class="mt-4 space-y-2.5">
      <li
        v-for="item in fallbackRows"
        :key="item.key"
        class="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/25 p-3"
      >
        <span
          class="grid size-10 shrink-0 place-items-center rounded-xl bg-fuchsia-500/15 text-fuchsia-200"
          aria-hidden="true"
        >
          <i :class="iconFor(item.type)"></i>
        </span>
        <p class="min-w-0 flex-1 text-sm font-black text-white">{{ item.label }}</p>
        <button
          type="button"
          class="shrink-0 rounded-xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-3 py-2 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/30 transition hover:scale-[1.03] disabled:opacity-60"
          :disabled="busyId === item.key"
          @click="runFallback(item)"
        >
          {{ busyId === item.key ? '…' : item.type === 'enable_notifications' ? copy.push : copy.go }}
        </button>
      </li>
    </ul>

    <p v-if="allDone" class="mt-3 text-center text-xs font-black text-emerald-200">
      {{ isEn ? 'All news missions completed. New ones coming soon!' : '¡Completaste todas las misiones de noticias! Pronto habrá más.' }}
    </p>
    <p v-if="message" class="mt-3 text-center text-xs font-black text-amber-200">{{ message }}</p>
  </section>
</template>
