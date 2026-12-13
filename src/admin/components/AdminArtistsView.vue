<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { translate } from '../../i18n'
import { withAppBase } from '../../utils/appBase'
import {
  deleteAdminAlbum,
  deleteAdminArtist,
  deleteAdminArtistSong,
  getAdminAlbums,
  getAdminArtists,
  getAdminPushUsers,
  getAdminSongs,
  sendAdminArtistPush,
  sendAdminPush,
} from '../../services/api/adminApi'

const ARTIST_PAGE_SIZE = 20

const listKind = ref('solo')
const artists = ref([])
const songs = ref([])
const albums = ref([])
const isLoading = ref(true)
const isLoadingMore = ref(false)
const hasMore = ref(true)
const loadMoreSentinel = ref(null)
let loadMoreObserver = null
const isSendingPush = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const pushArtist = ref(null)
const pushResult = ref(null)
const pushMode = ref('followers')
const pushUsers = ref([])
const selectedPushUserIds = ref([])
const pushUserSearch = ref('')
const isLoadingPushUsers = ref(false)
const pushForm = ref({
  title: '',
  body: '',
})

const getArtistImage = (artist) => {
  const metadata = artist?.metadata || {}

  return artist?.photoUrl
    || artist?.image
    || artist?.imageUrl
    || artist?.photo
    || artist?.photoURL
    || artist?.foto
    || metadata.photoUrl
    || metadata.image
    || metadata.imageUrl
    || metadata.photo
    || metadata.photoURL
    || metadata.foto
    || artist?.banner
    || artist?.bannerUrl
    || artist?.cover
    || artist?.coverImage
    || artist?.portada
    || metadata.banner
    || metadata.bannerUrl
    || metadata.cover
    || metadata.coverImage
    || metadata.portada
    || ''
}

const getArtistGroup = (artist) => {
  const metadata = artist?.metadata || {}
  return artist?.group || artist?.fandom || metadata.group || metadata.fandom || ''
}

const soloLabels = new Set(['soloist', 'solo', 'solista', 'solitario', 'boyband', 'girlband'])

const linkedBands = (artist) => {
  if (artist?.kind === 'group') return []
  const linked = Array.isArray(artist?.bands) ? artist.bands : []
  if (linked.length) return linked.map((band) => ({ id: band.id, name: band.name }))
  const name = getArtistGroup(artist)
  if (!name || soloLabels.has(name.trim().toLocaleLowerCase('es'))) return []
  return [{ id: null, name }]
}

const listDetail = (artist) => {
  const metadata = artist?.metadata || {}
  if (artist?.kind === 'group') return artist?.genre || metadata.music || '-'
  return metadata.role || artist?.role || '-'
}

const artistProfileUrl = (artist) => `/artista/${artist.slug || artist.id}`
const editHref = (artist) =>
  withAppBase(`/admin/artistas/editar/${artist.id}${artist.kind === 'group' ? '#miembros' : ''}`)

const openPushModal = (artist) => {
  pushArtist.value = artist
  pushResult.value = null
  pushMode.value = 'followers'
  selectedPushUserIds.value = []
  pushUserSearch.value = ''
  errorMessage.value = ''
  successMessage.value = ''
  pushForm.value = {
    title: `${artist.name} tiene novedades`,
    body: `Mira el perfil de ${artist.name} y apoya sus votaciones.`,
  }
  loadPushUsers()
}

const closePushModal = () => {
  if (isSendingPush.value) return
  pushArtist.value = null
  pushResult.value = null
}

const sendArtistPush = async () => {
  if (!pushArtist.value?.id || isSendingPush.value) return

  errorMessage.value = ''
  successMessage.value = ''
  pushResult.value = null
  isSendingPush.value = true

  try {
    const payload = {
      title: pushForm.value.title,
      body: pushForm.value.body,
      url: artistProfileUrl(pushArtist.value),
    }
    const result = pushMode.value === 'followers'
      ? await sendAdminArtistPush(pushArtist.value.id, payload)
      : await sendAdminPush({
          ...payload,
          sendToAll: pushMode.value === 'all',
          userIds: pushMode.value === 'selected' ? selectedPushUserIds.value : [],
        })
    pushResult.value = result
    successMessage.value = `Push enviado: ${result.sent}/${result.total} tokens.`
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo enviar el push del artista.'
  } finally {
    isSendingPush.value = false
  }
}

const loadPushUsers = async () => {
  isLoadingPushUsers.value = true
  try {
    pushUsers.value = await getAdminPushUsers(pushUserSearch.value, 80)
  } catch {
    pushUsers.value = []
  } finally {
    isLoadingPushUsers.value = false
  }
}

const togglePushUser = (userId) => {
  const value = String(userId)
  selectedPushUserIds.value = selectedPushUserIds.value.includes(value)
    ? selectedPushUserIds.value.filter((id) => id !== value)
    : [...selectedPushUserIds.value, value]
}

const showKind = async (kind) => {
  if (listKind.value === kind || isLoading.value || isLoadingMore.value) return
  listKind.value = kind
  artists.value = []
  songs.value = []
  albums.value = []
  hasMore.value = true
  if (kind === 'song') await loadSongs({ reset: true })
  else if (kind === 'album') await loadAlbums({ reset: true })
  else await loadArtists({ reset: true })
}

const refreshList = () => {
  if (listKind.value === 'song') loadSongs({ reset: true })
  else if (listKind.value === 'album') loadAlbums({ reset: true })
  else loadArtists({ reset: true })
}

const loadArtists = async ({ reset = false } = {}) => {
  if (!reset && (isLoadingMore.value || isLoading.value || !hasMore.value)) return

  const append = !reset && artists.value.length > 0
  if (append) isLoadingMore.value = true
  else isLoading.value = true
  errorMessage.value = ''

  try {
    const offset = reset ? 0 : artists.value.length
    const rows = await getAdminArtists(ARTIST_PAGE_SIZE, offset, listKind.value)
    const page = Array.isArray(rows) ? rows : []
    const seen = new Set(artists.value.map((artist) => String(artist.id)))
    const fresh = reset ? page : page.filter((artist) => !seen.has(String(artist.id)))
    artists.value = reset ? page : [...artists.value, ...fresh]
    hasMore.value = page.length === ARTIST_PAGE_SIZE && (reset || fresh.length > 0)
  } catch {
    errorMessage.value = translate('admin.artists.errors.load')
  } finally {
    isLoading.value = false
    isLoadingMore.value = false
  }
}

const loadSongs = async ({ reset = false } = {}) => {
  if (!reset && (isLoadingMore.value || isLoading.value || !hasMore.value)) return

  const append = !reset && songs.value.length > 0
  if (append) isLoadingMore.value = true
  else isLoading.value = true
  errorMessage.value = ''

  try {
    const offset = reset ? 0 : songs.value.length
    const rows = await getAdminSongs(ARTIST_PAGE_SIZE, offset)
    const page = Array.isArray(rows) ? rows : []
    const seen = new Set(songs.value.map((song) => String(song.id)))
    const fresh = reset ? page : page.filter((song) => !seen.has(String(song.id)))
    songs.value = reset ? page : [...songs.value, ...fresh]
    hasMore.value = page.length === ARTIST_PAGE_SIZE && (reset || fresh.length > 0)
  } catch {
    errorMessage.value = 'No se pudieron cargar las canciones.'
  } finally {
    isLoading.value = false
    isLoadingMore.value = false
  }
}

const loadAlbums = async ({ reset = false } = {}) => {
  if (!reset && (isLoadingMore.value || isLoading.value || !hasMore.value)) return

  const append = !reset && albums.value.length > 0
  if (append) isLoadingMore.value = true
  else isLoading.value = true
  errorMessage.value = ''

  try {
    const offset = reset ? 0 : albums.value.length
    const rows = await getAdminAlbums(ARTIST_PAGE_SIZE, offset)
    const page = Array.isArray(rows) ? rows : []
    const seen = new Set(albums.value.map((album) => String(album.id)))
    const fresh = reset ? page : page.filter((album) => !seen.has(String(album.id)))
    albums.value = reset ? page : [...albums.value, ...fresh]
    hasMore.value = page.length === ARTIST_PAGE_SIZE && (reset || fresh.length > 0)
  } catch {
    errorMessage.value = 'No se pudieron cargar los álbumes.'
  } finally {
    isLoading.value = false
    isLoadingMore.value = false
  }
}

const removeAlbum = async (album) => {
  if (!window.confirm(`Quitar el álbum "${album.title}"? Las canciones se quedan, sin álbum.`)) return
  errorMessage.value = ''
  try {
    await deleteAdminAlbum(album.id)
    albums.value = albums.value.filter((item) => String(item.id) !== String(album.id))
    successMessage.value = 'Álbum quitado.'
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo quitar el álbum.'
  }
}

const removeSong = async (song) => {
  if (!window.confirm(`Quitar "${song.title}"?`)) return
  errorMessage.value = ''
  try {
    await deleteAdminArtistSong(song.id)
    songs.value = songs.value.filter((item) => String(item.id) !== String(song.id))
    successMessage.value = 'Canción quitada.'
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo quitar la canción.'
  }
}

const removeArtist = async (artist) => {
  const shouldDelete = window.confirm(translate('admin.artists.confirmDelete', { name: artist.name }))

  if (!shouldDelete) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''

  try {
    await deleteAdminArtist(artist.id)
    successMessage.value = translate('admin.artists.deleted')
    artists.value = artists.value.filter((item) => String(item.id) !== String(artist.id))
  } catch {
    errorMessage.value = translate('admin.artists.errors.delete')
  }
}

watch(loadMoreSentinel, (element, previous) => {
  if (!loadMoreObserver) return
  if (previous) loadMoreObserver.unobserve(previous)
  if (element) loadMoreObserver.observe(element)
})

onMounted(async () => {
  loadMoreObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      if (listKind.value === 'song') loadSongs()
      else if (listKind.value === 'album') loadAlbums()
      else loadArtists()
    }
  }, { rootMargin: '280px' })
  await loadArtists({ reset: true })
  await nextTick()
  if (loadMoreSentinel.value) loadMoreObserver.observe(loadMoreSentinel.value)
})

onBeforeUnmount(() => {
  loadMoreObserver?.disconnect()
})
</script>

<template>
  <section class="space-y-6">
    <article class="rounded-3xl border border-white/10 bg-white/4 p-5 sm:p-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">
            {{ $t('admin.artists.eyebrow') }}
          </p>
          <h2 class="mt-2 text-2xl font-black text-white sm:text-3xl">
            {{ $t('admin.artists.title') }}
          </h2>
          <p class="mt-2 text-sm text-slate-400">
            {{ $t('admin.artists.description') }}
          </p>
        </div>

        <div class="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            class="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-black text-slate-200 transition hover:bg-white/10 hover:text-white sm:w-auto"
            @click="refreshList"
          >
            {{ $t('admin.common.update') }}
          </button>
          <a
            :href="withAppBase('/admin/artistas/crear')"
            class="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 py-3 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.01] sm:w-auto"
          >
            <i class="fa-solid fa-plus mr-2" aria-hidden="true"></i>
            Crear artista
          </a>
          <a
            :href="withAppBase('/admin/artistas/crear?tipo=banda')"
            class="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-fuchsia-300/40 bg-fuchsia-400/10 px-5 py-3 text-sm font-black uppercase tracking-wide text-fuchsia-100 transition hover:bg-fuchsia-400/20 sm:w-auto"
          >
            <i class="fa-solid fa-plus mr-2" aria-hidden="true"></i>
            Crear banda
          </a>
          <a
            :href="withAppBase('/admin/artistas/crear?tipo=album')"
            class="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-amber-300/40 bg-amber-400/10 px-5 py-3 text-sm font-black uppercase tracking-wide text-amber-100 transition hover:bg-amber-400/20 sm:w-auto"
          >
            <i class="fa-solid fa-plus mr-2" aria-hidden="true"></i>
            Crear álbum
          </a>
          <a
            :href="withAppBase('/admin/artistas/crear?tipo=cancion')"
            class="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-cyan-300/40 bg-cyan-400/10 px-5 py-3 text-sm font-black uppercase tracking-wide text-cyan-100 transition hover:bg-cyan-400/20 sm:w-auto"
          >
            <i class="fa-solid fa-plus mr-2" aria-hidden="true"></i>
            Crear canción
          </a>
        </div>
      </div>

      <p
        v-if="successMessage"
        class="mt-5 rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200"
      >
        {{ successMessage }}
      </p>
      <p
        v-if="errorMessage"
        class="mt-5 rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200"
      >
        {{ errorMessage }}
      </p>

      <div class="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          class="min-h-11 rounded-full px-5 text-sm font-black uppercase tracking-wide transition"
          :class="listKind === 'solo' ? 'bg-white text-slate-950' : 'border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'"
          @click="showKind('solo')"
        >
          Artistas
        </button>
        <button
          type="button"
          class="min-h-11 rounded-full px-5 text-sm font-black uppercase tracking-wide transition"
          :class="listKind === 'group' ? 'bg-fuchsia-400 text-slate-950' : 'border border-fuchsia-300/30 bg-fuchsia-400/10 text-fuchsia-100 hover:bg-fuchsia-400/20'"
          @click="showKind('group')"
        >
          Bandas
        </button>
        <button
          type="button"
          class="min-h-11 rounded-full px-5 text-sm font-black uppercase tracking-wide transition"
          :class="listKind === 'album' ? 'bg-amber-300 text-slate-950' : 'border border-amber-300/30 bg-amber-400/10 text-amber-100 hover:bg-amber-400/20'"
          @click="showKind('album')"
        >
          Álbumes
        </button>
        <button
          type="button"
          class="min-h-11 rounded-full px-5 text-sm font-black uppercase tracking-wide transition"
          :class="listKind === 'song' ? 'bg-cyan-300 text-slate-950' : 'border border-cyan-300/30 bg-cyan-400/10 text-cyan-100 hover:bg-cyan-400/20'"
          @click="showKind('song')"
        >
          Canciones
        </button>
      </div>

      <div
        v-if="isLoading && !artists.length"
        class="artist-loading mt-6 overflow-hidden rounded-3xl border border-fuchsia-300/20 bg-slate-950/55"
      >
        <div class="flex items-center gap-4 border-b border-white/10 px-5 py-4">
          <span class="artist-loading-disc" aria-hidden="true"></span>
          <div>
            <p class="text-sm font-black tracking-wide text-white">
              {{ listKind === 'song' ? 'Cargando canciones' : (listKind === 'album' ? 'Cargando álbumes' : (listKind === 'group' ? 'Cargando bandas' : $t('admin.artists.loading'))) }}
            </p>
            <span class="mt-2 flex items-end gap-1" aria-hidden="true">
              <i class="artist-eq-bar"></i>
              <i class="artist-eq-bar"></i>
              <i class="artist-eq-bar"></i>
              <i class="artist-eq-bar"></i>
              <i class="artist-eq-bar"></i>
            </span>
          </div>
        </div>
        <div class="divide-y divide-white/8">
          <div v-for="row in 6" :key="row" class="flex items-center gap-4 px-4 py-3.5">
            <span class="artist-loading-bone size-12 shrink-0 rounded-2xl"></span>
            <span class="min-w-0 flex-1">
              <span class="artist-loading-bone block h-3 rounded-full" :style="{ width: `${46 + (row % 3) * 12}%` }"></span>
              <span class="artist-loading-bone mt-2 block h-2.5 w-28 rounded-full"></span>
            </span>
            <span class="artist-loading-bone hidden h-7 w-20 rounded-full sm:block"></span>
            <span class="artist-loading-bone hidden h-8 w-16 rounded-full md:block"></span>
            <span class="artist-loading-bone hidden h-8 w-16 rounded-full lg:block"></span>
          </div>
        </div>
      </div>

      <div v-else-if="listKind === 'song'" class="mt-6 overflow-hidden rounded-3xl border border-white/10 bg-slate-950/45">
        <div v-if="!songs.length" class="px-5 py-12 text-center">
          <p class="text-lg font-black text-white">Todavía no hay canciones.</p>
          <a
            :href="withAppBase('/admin/artistas/crear?tipo=cancion')"
            class="mt-5 inline-flex rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 py-3 text-sm font-black uppercase tracking-wide text-white"
          >
            Crear canción
          </a>
        </div>
        <div v-else class="divide-y divide-white/10">
          <article
            v-for="song in songs"
            :key="song.id"
            class="flex items-center gap-3 px-4 py-3"
          >
            <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-fuchsia-500/20 text-sm font-black text-white">
              <img v-if="song.coverUrl" :src="song.coverUrl" :alt="song.title" class="size-full object-cover" />
              <span v-else>{{ song.title?.charAt(0) || 'C' }}</span>
            </span>
            <span class="min-w-0 flex-1">
              <a :href="withAppBase(`/admin/canciones/editar/${song.id}`)" class="block truncate text-sm font-black text-white">{{ song.title }}</a>
              <a
                v-if="song.artist?.id"
                :href="withAppBase(`/admin/artistas/editar/${song.artist.id}#canciones`)"
                class="block truncate text-xs font-bold text-cyan-200"
              >
                {{ song.album?.title ? `${song.album.title} · ` : '' }}{{ song.artist.kind === 'group' ? 'Banda · ' : '' }}{{ song.artist.name }}
              </a>
            </span>
            <a
              :href="withAppBase(`/admin/canciones/editar/${song.id}`)"
              class="rounded-full border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
            >
              {{ $t('admin.common.edit') }}
            </a>
            <button
              type="button"
              class="rounded-full border border-red-300/25 bg-red-500/10 px-4 py-2 text-xs font-black text-red-100 transition hover:bg-red-500/20"
              @click="removeSong(song)"
            >
              {{ $t('admin.common.delete') }}
            </button>
          </article>
        </div>
        <div
          v-if="songs.length"
          ref="loadMoreSentinel"
          class="border-t border-white/10 px-4 py-4 text-center text-sm font-bold text-slate-400"
        >
          <span v-if="isLoadingMore" class="inline-flex items-center gap-2">
            <span class="inline-flex items-end gap-1" aria-hidden="true"><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i></span>
            Cargando más canciones
          </span>
          <span v-else-if="hasMore">Sigue bajando para cargar más</span>
          <span v-else>Esas son todas las canciones</span>
        </div>
      </div>

      <div v-else-if="listKind === 'album'" class="mt-6 overflow-hidden rounded-3xl border border-white/10 bg-slate-950/45">
        <div v-if="!albums.length" class="px-5 py-12 text-center">
          <p class="text-lg font-black text-white">Todavía no hay álbumes.</p>
          <a
            :href="withAppBase('/admin/artistas/crear?tipo=album')"
            class="mt-5 inline-flex rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 py-3 text-sm font-black uppercase tracking-wide text-white"
          >
            Crear álbum
          </a>
        </div>
        <div v-else class="divide-y divide-white/10">
          <article
            v-for="album in albums"
            :key="album.id"
            class="flex items-center gap-3 px-4 py-3"
          >
            <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-amber-500/20 text-sm font-black text-white">
              <img v-if="album.coverUrl || album.image" :src="album.coverUrl || album.image" :alt="album.title" class="size-full object-cover" />
              <span v-else>{{ album.title?.charAt(0) || 'A' }}</span>
            </span>
            <span class="min-w-0 flex-1">
              <a :href="withAppBase(`/admin/albumes/editar/${album.id}`)" class="block truncate text-sm font-black text-white">{{ album.title }}</a>
              <a
                v-if="album.artist?.id"
                :href="withAppBase(`/admin/artistas/editar/${album.artist.id}#albumes`)"
                class="block truncate text-xs font-bold text-amber-200"
              >
                {{ album.artist.kind === 'group' ? 'Banda · ' : 'Artista · ' }}{{ album.artist.name }}
              </a>
            </span>
            <a
              :href="withAppBase(`/admin/albumes/editar/${album.id}`)"
              class="rounded-full border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
            >
              {{ $t('admin.common.edit') }}
            </a>
            <button
              type="button"
              class="rounded-full border border-red-300/25 bg-red-500/10 px-4 py-2 text-xs font-black text-red-100 transition hover:bg-red-500/20"
              @click="removeAlbum(album)"
            >
              {{ $t('admin.common.delete') }}
            </button>
          </article>
        </div>
        <div
          v-if="albums.length"
          ref="loadMoreSentinel"
          class="border-t border-white/10 px-4 py-4 text-center text-sm font-bold text-slate-400"
        >
          <span v-if="isLoadingMore" class="inline-flex items-center gap-2">
            <span class="inline-flex items-end gap-1" aria-hidden="true"><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i></span>
            Cargando más álbumes
          </span>
          <span v-else-if="hasMore">Sigue bajando para cargar más</span>
          <span v-else>Esos son todos los álbumes</span>
        </div>
      </div>

      <div v-else class="mt-6 overflow-hidden rounded-3xl border border-white/10 bg-slate-950/45">
        <div class="divide-y divide-white/10 md:hidden">
          <article
            v-for="artist in artists"
            :key="`mobile-${artist.id}`"
            class="space-y-4 p-4"
          >
            <div class="flex items-start gap-3">
              <span
                class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-linear-to-br from-violet-500 to-fuchsia-500 text-lg font-black text-white"
              >
                <img
                  v-if="getArtistImage(artist)"
                  :src="getArtistImage(artist)"
                  :alt="artist.name"
                  class="size-full object-cover"
                />
                <span v-else>{{ artist.name?.charAt(0) || 'A' }}</span>
              </span>
              <div class="min-w-0 flex-1">
                <p class="font-black text-white">
                  {{ artist.name }}
                  <span
                    v-if="artist.kind === 'group'"
                    class="ml-2 rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-fuchsia-100"
                  >Banda</span>
                </p>
                <p class="mt-1 line-clamp-2 text-xs text-slate-500">
                  {{ artist.bio || $t('admin.artists.noBio') }}
                </p>
                <div class="mt-2 flex flex-wrap gap-2 text-xs font-bold text-slate-300">
                  <span class="text-fuchsia-200">
                    <template v-if="linkedBands(artist).length">
                      <a
                        v-for="band in linkedBands(artist)"
                        :key="`${artist.id}-m-${band.id || band.name}`"
                        :href="band.id ? withAppBase(`/admin/artistas/editar/${band.id}`) : undefined"
                        class="hover:text-white"
                      >{{ band.name }}</a>
                    </template>
                    <template v-else>-</template>
                  </span>
                  <span>{{ artist.country || '-' }}</span>
                  <span>{{ listDetail(artist) }}</span>
                </div>
                <span
                  class="mt-2 inline-flex rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300"
                >
                  {{ artist.status || 'active' }}
                </span>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <a
                :href="artistProfileUrl(artist)"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-violet-300/25 bg-violet-400/10 px-3 text-xs font-black text-violet-100 transition hover:bg-violet-400/20"
              >
                {{ $t('admin.artists.profile') }}
              </a>
              <button
                type="button"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-fuchsia-300/25 bg-fuchsia-400/10 px-3 text-xs font-black text-fuchsia-100 transition hover:bg-fuchsia-400/20"
                @click="openPushModal(artist)"
              >
                Push
              </button>
              <a
                :href="editHref(artist)"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-400/10 px-3 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
              >
                {{ $t('admin.common.edit') }}
              </a>
              <button
                type="button"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-red-300/25 bg-red-500/10 px-3 text-xs font-black text-red-100 transition hover:bg-red-500/20"
                @click="removeArtist(artist)"
              >
                {{ $t('admin.common.delete') }}
              </button>
            </div>
          </article>

          <div
            v-if="!artists.length"
            class="px-4 py-10 text-center"
          >
            <p class="text-lg font-black text-white">{{ listKind === 'group' ? 'Todavía no hay bandas.' : $t('admin.artists.empty') }}</p>
            <p class="mt-2 text-sm text-slate-400">
              {{ $t('admin.artists.emptyDescription') }}
            </p>
            <div class="mt-5 flex flex-wrap justify-center gap-3">
              <a
                :href="withAppBase('/admin/artistas/crear')"
                class="inline-flex rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 py-3 text-sm font-black uppercase tracking-wide text-white"
              >
                Crear artista
              </a>
              <a
                :href="withAppBase('/admin/artistas/crear?tipo=banda')"
                class="inline-flex rounded-full border border-fuchsia-300/40 bg-fuchsia-400/10 px-5 py-3 text-sm font-black uppercase tracking-wide text-fuchsia-100"
              >
                Crear banda
              </a>
            </div>
          </div>
        </div>

        <div class="hidden overflow-x-auto md:block">
          <table class="min-w-full text-left">
            <thead class="bg-white/5 text-xs font-black uppercase tracking-widest text-slate-400">
              <tr>
                <th class="px-4 py-4">{{ $t('admin.artists.photo') }}</th>
                <th class="px-4 py-4">{{ $t('admin.artists.artist') }}</th>
                <th class="px-4 py-4">{{ $t('admin.artists.group') }}</th>
                <th class="px-4 py-4">{{ $t('admin.artists.country') }}</th>
                <th class="px-4 py-4">{{ $t('admin.artists.role') }}</th>
                <th class="px-4 py-4">{{ $t('admin.artists.status') }}</th>
                <th class="px-4 py-4 text-right">{{ $t('admin.artists.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-white/10">
              <tr
                v-for="artist in artists"
                :key="artist.id"
                class="text-sm text-slate-300 transition hover:bg-white/3"
              >
                  <td class="px-4 py-4">
                    <span
                      class="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-linear-to-br from-violet-500 to-fuchsia-500 text-lg font-black text-white"
                    >
                      <img
                        v-if="getArtistImage(artist)"
                        :src="getArtistImage(artist)"
                        :alt="artist.name"
                        class="size-full object-cover"
                      />
                      <span v-else>{{ artist.name?.charAt(0) || 'A' }}</span>
                    </span>
                  </td>
                  <td class="max-w-64 px-4 py-4">
                    <p class="truncate font-black text-white">
                      {{ artist.name }}
                      <span
                        v-if="artist.kind === 'group'"
                        class="ml-2 rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-fuchsia-100"
                      >Banda</span>
                    </p>
                    <p class="mt-1 line-clamp-1 text-xs text-slate-500">
                      {{ artist.bio || $t('admin.artists.noBio') }}
                    </p>
                  </td>
                  <td class="px-4 py-4 font-bold text-fuchsia-200">
                    <template v-if="linkedBands(artist).length">
                      <a
                        v-for="band in linkedBands(artist)"
                        :key="`${artist.id}-${band.id || band.name}`"
                        :href="band.id ? withAppBase(`/admin/artistas/editar/${band.id}`) : undefined"
                        class="block truncate hover:text-white"
                      >{{ band.name }}</a>
                    </template>
                    <span v-else>-</span>
                  </td>
                  <td class="px-4 py-4">
                    {{ artist.country || '-' }}
                  </td>
                  <td class="px-4 py-4">
                    {{ listDetail(artist) }}
                  </td>
                  <td class="px-4 py-4">
                    <span
                      class="inline-flex rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300"
                    >
                      {{ artist.status || 'active' }}
                    </span>
                  </td>
                  <td class="px-4 py-4">
                    <div class="flex flex-wrap justify-end gap-2">
                      <a
                        :href="artistProfileUrl(artist)"
                        class="rounded-full border border-violet-300/25 bg-violet-400/10 px-4 py-2 text-xs font-black text-violet-100 transition hover:bg-violet-400/20"
                      >
                        {{ $t('admin.artists.profile') }}
                      </a>
                      <button
                        type="button"
                        class="rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 py-2 text-xs font-black text-fuchsia-100 transition hover:bg-fuchsia-400/20"
                        @click="openPushModal(artist)"
                      >
                        Push
                      </button>
                      <a
                        :href="editHref(artist)"
                        class="rounded-full border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
                      >
                        {{ $t('admin.common.edit') }}
                      </a>
                      <button
                        type="button"
                        class="rounded-full border border-red-300/25 bg-red-500/10 px-4 py-2 text-xs font-black text-red-100 transition hover:bg-red-500/20"
                        @click="removeArtist(artist)"
                      >
                        {{ $t('admin.common.delete') }}
                      </button>
                    </div>
                  </td>
                </tr>
              <tr v-if="!artists.length">
                <td colspan="7" class="px-4 py-10 text-center">
                  <p class="text-lg font-black text-white">{{ listKind === 'group' ? 'Todavía no hay bandas.' : $t('admin.artists.empty') }}</p>
                  <p class="mt-2 text-sm text-slate-400">
                    {{ $t('admin.artists.emptyDescription') }}
                  </p>
                  <div class="mt-5 flex flex-wrap justify-center gap-3">
                    <a
                      :href="withAppBase('/admin/artistas/crear')"
                      class="inline-flex rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 py-3 text-sm font-black uppercase tracking-wide text-white"
                    >
                      Crear artista
                    </a>
                    <a
                      :href="withAppBase('/admin/artistas/crear?tipo=banda')"
                      class="inline-flex rounded-full border border-fuchsia-300/40 bg-fuchsia-400/10 px-5 py-3 text-sm font-black uppercase tracking-wide text-fuchsia-100"
                    >
                      Crear banda
                    </a>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          v-if="artists.length"
          ref="loadMoreSentinel"
          class="border-t border-white/10 px-4 py-4 text-center text-sm font-bold text-slate-400"
        >
          <span v-if="isLoadingMore" class="inline-flex items-center gap-2">
            <span class="inline-flex items-end gap-1" aria-hidden="true"><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i><i class="artist-eq-bar"></i></span>
            {{ listKind === 'group' ? 'Cargando más bandas' : 'Cargando más artistas' }}
          </span>
          <span v-else-if="hasMore">Sigue bajando para cargar más</span>
          <span v-else>{{ listKind === 'group' ? 'Esas son todas las bandas' : 'Esos son todos los artistas' }}</span>
        </div>
      </div>
    </article>

    <Teleport to="body">
      <div
        v-if="pushArtist"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 px-4 py-6 text-white backdrop-blur-md"
        @click.self="closePushModal"
      >
        <div class="relative w-full max-w-xl overflow-hidden rounded-4xl border border-fuchsia-300/25 bg-[#090b19] p-6 shadow-2xl shadow-fuchsia-950/45">
          <div class="pointer-events-none absolute -left-20 -top-20 size-64 rounded-full bg-fuchsia-400/20 blur-3xl"></div>
          <div class="pointer-events-none absolute -bottom-24 right-0 size-72 rounded-full bg-cyan-400/15 blur-3xl"></div>

          <div class="relative">
            <button
              type="button"
              class="absolute right-0 top-0 grid size-10 place-items-center rounded-full border border-white/10 bg-white/5 text-lg font-black text-slate-300 transition hover:bg-white/10 hover:text-white"
              :disabled="isSendingPush"
              @click="closePushModal"
            >
              ×
            </button>

            <p class="text-xs font-black uppercase tracking-[0.28em] text-fuchsia-300">
              Push de artista
            </p>
            <h2 class="mt-3 pr-12 text-2xl font-black text-white sm:text-3xl">
              Enviar push de {{ pushArtist.name }}
            </h2>
            <p class="mt-2 text-sm font-bold leading-6 text-slate-300">
              Puedes enviarlo a sus seguidores, a todos los usuarios con push activo o solo a usuarios seleccionados. Al abrir la notificación irán a
              <span class="font-mono text-cyan-100">{{ artistProfileUrl(pushArtist) }}</span>.
            </p>

            <div class="mt-5 grid gap-3">
              <div class="grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  class="rounded-2xl border px-3 py-3 text-xs font-black uppercase tracking-wide transition"
                  :class="pushMode === 'followers' ? 'border-fuchsia-300/40 bg-fuchsia-400/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'"
                  @click="pushMode = 'followers'"
                >
                  Seguidores
                </button>
                <button
                  type="button"
                  class="rounded-2xl border px-3 py-3 text-xs font-black uppercase tracking-wide transition"
                  :class="pushMode === 'selected' ? 'border-cyan-300/40 bg-cyan-400/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'"
                  @click="pushMode = 'selected'"
                >
                  Seleccionar
                </button>
                <button
                  type="button"
                  class="rounded-2xl border px-3 py-3 text-xs font-black uppercase tracking-wide transition"
                  :class="pushMode === 'all' ? 'border-amber-300/40 bg-amber-400/15 text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'"
                  @click="pushMode = 'all'"
                >
                  Todos
                </button>
              </div>

              <div
                v-if="pushMode === 'selected'"
                class="rounded-3xl border border-white/10 bg-slate-950/45 p-3"
              >
                <form class="flex gap-2" @submit.prevent="loadPushUsers">
                  <input
                    v-model="pushUserSearch"
                    class="min-h-10 flex-1 rounded-2xl border border-white/10 bg-white/5 px-3 text-sm font-bold text-white outline-none transition focus:border-cyan-300/50"
                    placeholder="Buscar usuario con token"
                  />
                  <button
                    type="submit"
                    class="rounded-2xl border border-white/10 bg-white/5 px-4 text-xs font-black uppercase text-slate-200 transition hover:bg-white/10"
                  >
                    Buscar
                  </button>
                </form>

                <p class="mt-3 text-xs font-bold text-slate-400">
                  Seleccionados: {{ selectedPushUserIds.length }}
                </p>

                <div class="mt-3 max-h-52 space-y-2 overflow-y-auto pr-1">
                  <p v-if="isLoadingPushUsers" class="text-sm font-bold text-slate-400">
                    Cargando usuarios...
                  </p>
                  <button
                    v-for="user in pushUsers"
                    :key="user.id"
                    type="button"
                    class="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-left transition hover:bg-white/10"
                    @click="togglePushUser(user.id)"
                  >
                    <span
                      class="grid size-5 place-items-center rounded-md border text-[10px]"
                      :class="selectedPushUserIds.includes(String(user.id)) ? 'border-cyan-300 bg-cyan-400 text-slate-950' : 'border-white/20 text-transparent'"
                    >
                      ✓
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-sm font-black text-white">{{ user.name }}</span>
                      <span class="block truncate text-xs text-slate-500">{{ user.email || 'sin email' }} · {{ user.tokenCount }} token(s)</span>
                    </span>
                  </button>
                  <p v-if="!isLoadingPushUsers && !pushUsers.length" class="text-sm font-bold text-slate-500">
                    No hay usuarios con token push.
                  </p>
                </div>
              </div>

              <label class="grid gap-2">
                <span class="text-xs font-black uppercase tracking-widest text-slate-400">Título</span>
                <input
                  v-model="pushForm.title"
                  class="min-h-12 rounded-2xl border border-white/10 bg-slate-950/60 px-4 text-sm font-bold text-white outline-none transition focus:border-fuchsia-300/50"
                />
              </label>

              <label class="grid gap-2">
                <span class="text-xs font-black uppercase tracking-widest text-slate-400">Mensaje</span>
                <textarea
                  v-model="pushForm.body"
                  rows="4"
                  class="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm font-bold text-white outline-none transition focus:border-fuchsia-300/50"
                ></textarea>
              </label>

              <div
                v-if="pushResult"
                class="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 p-3 text-sm font-bold text-emerald-200"
              >
                Enviados: {{ pushResult.sent }} / {{ pushResult.total }} · Fallidos: {{ pushResult.failed }}
              </div>

              <div
                v-if="pushResult?.errors?.length"
                class="rounded-2xl border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-100"
              >
                <p class="font-black uppercase tracking-widest">Errores</p>
                <p
                  v-for="item in pushResult.errors"
                  :key="`${item.token}-${item.code}`"
                  class="mt-2"
                >
                  {{ item.code }} · {{ item.message }}
                </p>
              </div>
            </div>

            <div class="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                class="min-h-12 rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black uppercase text-slate-200 transition hover:bg-white/10 disabled:opacity-60"
                :disabled="isSendingPush"
                @click="closePushModal"
              >
                Cerrar
              </button>
              <button
                type="button"
                class="min-h-12 rounded-2xl bg-linear-to-r from-fuchsia-500 to-cyan-400 px-5 text-sm font-black uppercase text-white shadow-lg shadow-fuchsia-950/25 transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-60"
                :disabled="isSendingPush || (pushMode === 'selected' && !selectedPushUserIds.length)"
                @click="sendArtistPush"
              >
                {{ isSendingPush ? 'Enviando...' : 'Enviar push' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.artist-loading-disc {
  width: 2.75rem;
  height: 2.75rem;
  flex-shrink: 0;
  border-radius: 999px;
  background:
    radial-gradient(circle at center, #090b19 0 26%, transparent 27% 34%, #090b19 35% 42%, transparent 43%),
    conic-gradient(from 20deg, #c084fc, #22d3ee, #e879f9, #818cf8, #c084fc);
  box-shadow: 0 0 28px rgba(192, 132, 252, 0.45);
  animation: artist-disc-spin 0.9s linear infinite;
}

.artist-loading-bone {
  position: relative;
  display: block;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.06);
}

.artist-loading-bone::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 20%, rgba(232, 121, 249, 0.45), rgba(34, 211, 238, 0.35), transparent 80%);
  transform: translateX(-120%);
  animation: artist-shimmer 1.35s ease-in-out infinite;
}

.artist-eq-bar {
  display: block;
  width: 3px;
  height: 14px;
  border-radius: 999px;
  background: linear-gradient(to top, #22d3ee, #e879f9);
  transform-origin: bottom;
  animation: artist-eq 0.9s ease-in-out infinite;
}

.artist-eq-bar:nth-child(2) { animation-delay: 0.12s; }
.artist-eq-bar:nth-child(3) { animation-delay: 0.24s; }
.artist-eq-bar:nth-child(4) { animation-delay: 0.08s; }
.artist-eq-bar:nth-child(5) { animation-delay: 0.2s; }

@keyframes artist-disc-spin {
  to { transform: rotate(360deg); }
}

@keyframes artist-shimmer {
  to { transform: translateX(120%); }
}

@keyframes artist-eq {
  0%, 100% { transform: scaleY(0.35); }
  50% { transform: scaleY(1); }
}
</style>
