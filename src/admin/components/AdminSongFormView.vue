<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  createAdminArtistSong,
  getAdminArtists,
  getAdminSong,
  updateAdminSong,
  uploadAdminImage,
} from '../../services/api/adminApi'
import { withAppBase } from '../../utils/appBase'
import { resolveArtistBanner } from '../../utils/artistMedia'

const props = defineProps({
  songId: {
    type: String,
    default: '',
  },
})

const emptySong = {
  title: '',
  artistId: '',
  country: '',
  image: '',
  banner: '',
  bio: '',
  bioEn: '',
  slug: '',
  slugEn: '',
  status: 'active',
}

const songForm = ref({ ...emptySong })
const artists = ref([])
const artistSearch = ref('')
const artistModalOpen = ref(false)
const isLoading = ref(true)
const isSaving = ref(false)
const isUploadingBanner = ref(false)
const isUploadingPhoto = ref(false)
const errorMessage = ref('')
const successMessage = ref('')

const isEditing = computed(() => Boolean(props.songId))
const previewBanner = computed(() => resolveArtistBanner(songForm.value))
const selectedArtist = computed(() =>
  artists.value.find((artist) => artist.id === songForm.value.artistId) || null,
)
const artistChoices = computed(() => {
  const query = artistSearch.value.trim().toLocaleLowerCase('es')
  return artists.value
    .filter((artist) => !query || artist.name.toLocaleLowerCase('es').includes(query))
    .slice(0, 200)
})

const artistPhoto = (artist) =>
  artist?.photoUrl || artist?.image || artist?.imageUrl || ''

const createSlug = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

const isAcceptedImageFile = (file) => {
  const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp']
  const name = file.name.toLowerCase()
  return acceptedTypes.includes(file.type) || ['.jpg', '.jpeg', '.png', '.webp'].some((extension) => name.endsWith(extension))
}

const chooseArtist = (id) => {
  songForm.value.artistId = String(id)
  artistModalOpen.value = false
  artistSearch.value = ''
}

const uploadImage = async (file, field) => {
  if (!file) return
  if (!isAcceptedImageFile(file)) {
    errorMessage.value = 'Usa JPG, PNG o WebP.'
    return
  }
  const uploading = field === 'banner' ? isUploadingBanner : isUploadingPhoto
  uploading.value = true
  errorMessage.value = ''
  try {
    const upload = await uploadAdminImage(field === 'banner' ? 'artist-banner' : 'artist-profile', file)
    songForm.value[field === 'banner' ? 'banner' : 'image'] = upload.path || upload.url || ''
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo subir la imagen.'
  } finally {
    uploading.value = false
  }
}

const loadArtists = async () => {
  const rows = await getAdminArtists(500)
  artists.value = (Array.isArray(rows) ? rows : []).map((artist) => ({
    ...artist,
    id: String(artist.id),
    kind: artist.kind === 'group' ? 'group' : 'solo',
  }))
}

const loadSong = async () => {
  if (!props.songId) {
    const preset = new URLSearchParams(window.location.search).get('artista') || ''
    if (preset) songForm.value.artistId = String(preset)
    return
  }
  const song = await getAdminSong(props.songId)
  const metadata = song?.metadata && typeof song.metadata === 'object' ? song.metadata : {}
  songForm.value = {
    title: song.title || '',
    artistId: String(song.artistId || song.artist?.id || ''),
    country: song.country || metadata.country || '',
    image: song.coverUrl || song.image || '',
    banner: song.banner || metadata.banner || '',
    bio: song.bio || metadata.bio || '',
    bioEn: song.bioEn || metadata.bioEn || '',
    slug: song.slug || metadata.slug || '',
    slugEn: song.slugEn || metadata.slugEn || '',
    status: song.status || metadata.status || 'active',
  }
}

const saveSong = async () => {
  errorMessage.value = ''
  successMessage.value = ''
  if (!songForm.value.title.trim()) {
    errorMessage.value = 'Escribe el título de la canción.'
    return
  }
  if (!songForm.value.artistId) {
    errorMessage.value = 'Selecciona el artista de la canción.'
    return
  }
  const payload = {
    title: songForm.value.title.trim(),
    artistId: songForm.value.artistId,
    country: songForm.value.country.trim(),
    image: songForm.value.image.trim(),
    coverUrl: songForm.value.image.trim(),
    banner: songForm.value.banner.trim(),
    bio: songForm.value.bio.trim(),
    bioEn: songForm.value.bioEn.trim(),
    slug: createSlug(songForm.value.slug || songForm.value.title),
    slugEn: createSlug(songForm.value.slugEn || songForm.value.title),
    status: songForm.value.status,
  }
  isSaving.value = true
  try {
    if (isEditing.value) {
      await updateAdminSong(props.songId, payload)
      successMessage.value = 'Canción actualizada.'
      isSaving.value = false
      return
    }
    const created = await createAdminArtistSong(payload.artistId, payload)
    window.location.assign(withAppBase(`/admin/canciones/editar/${created.id}`))
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo guardar la canción.'
    isSaving.value = false
  }
}

onMounted(async () => {
  try {
    await Promise.all([loadArtists(), loadSong()])
  } catch {
    errorMessage.value = 'No se pudo cargar la canción.'
  } finally {
    isLoading.value = false
  }
})
</script>

<template>
  <section class="space-y-6">
    <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">Artistas</p>
        <h2 class="mt-2 text-3xl font-black text-white">{{ isEditing ? 'Editar canción' : 'Crear canción' }}</h2>
        <p class="mt-2 text-sm text-slate-400">Mismo perfil que un artista o una banda. Este perfil queda como canción.</p>
      </div>
      <a
        :href="withAppBase('/admin/artistas')"
        class="rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-black text-slate-200"
      >
        Volver a la lista
      </a>
    </div>

    <article class="rounded-3xl border border-fuchsia-300/20 bg-[#090b19] p-5 shadow-2xl shadow-fuchsia-950/30 sm:p-6">
      <div v-if="isLoading" class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-300">
        Cargando canción...
      </div>
      <form v-else class="grid gap-6 xl:grid-cols-[0.72fr_1fr]" @submit.prevent="saveSong">
        <div class="self-start overflow-hidden rounded-3xl border border-white/10 bg-slate-950/60">
          <div class="relative h-52 bg-linear-to-br from-violet-950 to-fuchsia-950">
            <img :src="previewBanner" :alt="songForm.title || 'Banner de la canción'" class="size-full object-cover" />
            <div class="absolute inset-0 bg-linear-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
          </div>
          <div class="-mt-12 p-5">
            <span class="relative grid size-24 place-items-center overflow-hidden rounded-3xl border-4 border-slate-950 bg-linear-to-br from-violet-500 to-fuchsia-500 text-3xl font-black text-white shadow-xl shadow-black/30">
              <img v-if="songForm.image" :src="songForm.image" :alt="songForm.title || 'Imagen de la canción'" class="size-full object-cover" />
              <span v-else>{{ songForm.title?.charAt(0) || 'C' }}</span>
            </span>
            <h3 class="mt-3 truncate text-2xl font-black text-white">{{ songForm.title || 'Título de la canción' }}</h3>
            <p class="mt-1 truncate text-sm font-bold uppercase text-fuchsia-200">
              Canción
              <span v-if="selectedArtist"> · {{ selectedArtist.name }}</span>
            </p>
          </div>
        </div>

        <div class="space-y-4">
          <label class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Canción</span>
            <input
              v-model="songForm.title"
              type="text"
              required
              class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none focus:border-fuchsia-300/40"
              placeholder="Título de la canción"
              @blur="!songForm.slug && (songForm.slug = createSlug(songForm.title))"
            />
          </label>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Slug URL (ES)</span>
              <input v-model="songForm.slug" type="text" class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none focus:border-fuchsia-300/40" placeholder="titulo-cancion" @blur="songForm.slug = createSlug(songForm.slug || songForm.title)" />
            </label>
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Slug URL (EN)</span>
              <input v-model="songForm.slugEn" type="text" class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none focus:border-fuchsia-300/40" placeholder="song-title" @blur="songForm.slugEn = createSlug(songForm.slugEn || songForm.title)" />
            </label>
          </div>

          <div class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Artista</p>
            <p class="mt-1 text-xs font-bold text-slate-400">La canción se vincula a un artista o a una banda.</p>
            <div class="mt-4 flex flex-wrap items-center gap-3">
              <span v-if="selectedArtist" class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10 py-1 pl-1 pr-3 text-sm font-black text-white">
                <span class="grid size-8 place-items-center overflow-hidden rounded-full bg-white/10 text-xs">
                  <img v-if="artistPhoto(selectedArtist)" :src="artistPhoto(selectedArtist)" :alt="selectedArtist.name" class="size-full object-cover" />
                  <span v-else>{{ selectedArtist.name?.charAt(0) || 'A' }}</span>
                </span>
                {{ selectedArtist.name }}
              </span>
              <button type="button" class="min-h-11 rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white" @click="artistModalOpen = true">
                {{ selectedArtist ? 'Cambiar artista' : 'Seleccionar artista' }}
              </button>
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Banner</span>
              <input v-if="isEditing" v-model="songForm.banner" type="text" class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none focus:border-fuchsia-300/40" placeholder="/uploads/admin/artist-banner/imagen.webp" />
              <label class="mt-2 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-fuchsia-300/35 bg-fuchsia-400/10 px-4 text-center text-xs font-black uppercase tracking-wide text-fuchsia-100">
                <i class="fa-solid fa-cloud-arrow-up mb-2 text-2xl" aria-hidden="true"></i>
                {{ isUploadingBanner ? 'Subiendo banner...' : 'Selecciona banner' }}
                <span class="mt-1 text-[10px] font-bold normal-case tracking-normal text-slate-400">JPG, PNG o WebP</span>
                <input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" class="sr-only" :disabled="isUploadingBanner" @change="(event) => { const [file] = event.target.files || []; uploadImage(file, 'banner'); event.target.value = '' }" />
              </label>
            </div>
            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Imagen</span>
              <input v-if="isEditing" v-model="songForm.image" type="text" class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none focus:border-cyan-300/40" placeholder="/uploads/admin/artist-profile/imagen.webp" />
              <label class="mt-2 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-cyan-300/35 bg-cyan-400/10 px-4 text-center text-xs font-black uppercase tracking-wide text-cyan-100">
                <i class="fa-solid fa-cloud-arrow-up mb-2 text-2xl" aria-hidden="true"></i>
                {{ isUploadingPhoto ? 'Subiendo imagen...' : 'Selecciona imagen' }}
                <span class="mt-1 text-[10px] font-bold normal-case tracking-normal text-slate-400">JPG, PNG o WebP</span>
                <input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" class="sr-only" :disabled="isUploadingPhoto" @change="(event) => { const [file] = event.target.files || []; uploadImage(file, 'image'); event.target.value = '' }" />
              </label>
            </div>
          </div>

          <label class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Estado</span>
            <select v-model="songForm.status" class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-slate-950 px-4 text-sm text-white outline-none focus:border-fuchsia-300/40">
              <option value="active">Activa</option>
              <option value="draft">Borrador</option>
              <option value="hidden">Oculta</option>
            </select>
          </label>

          <p v-if="errorMessage" class="rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-100">{{ errorMessage }}</p>
          <p v-if="successMessage" class="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-100">{{ successMessage }}</p>

          <button type="submit" class="min-h-12 w-full rounded-2xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white disabled:opacity-60" :disabled="isSaving">
            {{ isSaving ? 'Guardando...' : (isEditing ? 'Actualizar canción' : 'Crear canción') }}
          </button>
        </div>
      </form>
    </article>

    <Teleport to="body">
      <div v-if="artistModalOpen" class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6" @click.self="artistModalOpen = false">
        <div class="flex h-[min(52rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl">
          <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
            <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Seleccionar artista</p>
            <button type="button" class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl" @click="artistModalOpen = false">×</button>
          </div>
          <div class="px-6 pt-5 sm:px-8">
            <input v-model="artistSearch" type="search" placeholder="Buscar artista o banda" class="min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none focus:border-fuchsia-300/50" />
          </div>
          <div class="mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-6 pb-5 sm:grid-cols-2 sm:px-8">
            <button v-for="artist in artistChoices" :key="artist.id" type="button" class="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-left" @click="chooseArtist(artist.id)">
              <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/10 text-sm font-black">
                <img v-if="artistPhoto(artist)" :src="artistPhoto(artist)" :alt="artist.name" class="size-full object-cover" />
                <span v-else>{{ artist.name?.charAt(0) || 'A' }}</span>
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-base font-black">{{ artist.name }}</span>
                <span class="text-xs font-bold text-fuchsia-200">{{ artist.kind === 'group' ? 'Banda' : 'Artista' }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>
