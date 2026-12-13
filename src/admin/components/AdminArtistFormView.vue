<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  createAdminArtist,
  createAdminArtistAlbum,
  createAdminArtistSong,
  deleteAdminAlbum,
  deleteAdminArtistSong,
  getAdminAlbum,
  getAdminAlbums,
  getAdminArtistAlbums,
  getAdminArtistBands,
  getAdminArtistMembers,
  getAdminArtistSongs,
  getAdminArtists,
  getAdminSong,
  setAdminArtistBands,
  setAdminArtistMembers,
  updateAdminAlbum,
  updateAdminArtist,
  updateAdminSong,
  uploadAdminImage,
} from '../../services/api/adminApi'
import { getArtist } from '../../services/api/artistsApi'
import { translate } from '../../i18n'
import { withAppBase } from '../../utils/appBase'
import { resolveArtistBanner } from '../../utils/artistMedia'

const props = defineProps({
  artistId: {
    type: String,
    default: '',
  },
  songId: {
    type: String,
    default: '',
  },
  albumId: {
    type: String,
    default: '',
  },
})

const emptyArtist = {
  name: '',
  kind: 'solo',
  group: '',
  music: '',
  country: '',
  role: '',
  image: '',
  banner: '',
  bio: '',
  bioEn: '',
  slug: '',
  slugEn: '',
  status: 'active',
}

const artistForm = ref({ ...emptyArtist })
const isLoading = ref(false)
const isSaving = ref(false)
const isUploadingBanner = ref(false)
const isUploadingProfile = ref(false)
const isUploadingSong = ref(false)
const isSavingSong = ref(false)
const artistCatalog = ref([])
const selectedMemberIds = ref([])
const selectedBandIds = ref([])
const songs = ref([])
const artistAlbums = ref([])
const albumSongs = ref([])
const albumCatalog = ref([])
const songForm = ref({ title: '', coverUrl: '' })
const memberSearch = ref('')
const memberModalOpen = ref(false)
const bandSearch = ref('')
const bandModalOpen = ref(false)
const songModalOpen = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const activeLocale = ref('es')
const localeTabs = [
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'English' },
]

const previewBanner = computed(() => resolveArtistBanner(artistForm.value))
const isEditing = computed(() => Boolean(props.artistId))
const isBand = computed(() => artistForm.value.kind === 'group')
const isSong = computed(() => artistForm.value.kind === 'song')
const isAlbum = computed(() => artistForm.value.kind === 'album')
const isRelease = computed(() => isSong.value || isAlbum.value)
const songArtistId = ref('')
const songArtistSearch = ref('')
const songArtistModalOpen = ref(false)
const songAlbumId = ref('')
const albumSearch = ref('')
const albumModalOpen = ref(false)
const formTitle = computed(() => {
  if (isSong.value) return props.songId ? 'Editar canción' : 'Crear canción'
  if (isAlbum.value) return props.albumId ? 'Editar álbum' : 'Crear álbum'
  if (isEditing.value) return isBand.value ? 'Editar banda' : 'Editar artista'
  return isBand.value ? 'Crear banda' : 'Crear artista'
})
const submitLabel = computed(() => {
  if (isSaving.value) return 'Guardando...'
  if (props.songId) return 'Actualizar canción'
  if (props.albumId) return 'Actualizar álbum'
  if (isEditing.value) return isBand.value ? 'Actualizar banda' : 'Actualizar artista'
  if (isSong.value) return 'Crear canción'
  if (isAlbum.value) return 'Crear álbum'
  return isBand.value ? 'Crear banda' : 'Crear artista'
})
const songOwnerChoices = computed(() => {
  const query = songArtistSearch.value.trim().toLocaleLowerCase('es')
  return artistCatalog.value
    .filter((artist) => !query || artist.name.toLocaleLowerCase('es').includes(query))
    .slice(0, 200)
})
const selectedSongOwner = computed(() =>
  artistCatalog.value.find((artist) => artist.id === songArtistId.value) || null,
)
const albumChoices = computed(() => {
  const query = albumSearch.value.trim().toLocaleLowerCase('es')
  return albumCatalog.value
    .filter((album) => !query || String(album.title || '').toLocaleLowerCase('es').includes(query))
    .slice(0, 200)
})
const selectedSongAlbum = computed(() =>
  albumCatalog.value.find((album) => album.id === songAlbumId.value) || null,
)

const getArtistImage = (artist) =>
  artist.image || artist.imageUrl || artist.photo || artist.photoURL || artist.foto || ''

const getArtistBanner = (artist) =>
  artist.banner || artist.bannerUrl || artist.cover || artist.coverImage || artist.portada || ''

const normalizeArtist = (artist) => {
  const metadata = artist?.metadata || {}

  return {
    ...metadata,
    ...artist,
    id: String(artist.id),
    group: metadata.group || metadata.fandom || artist.group || '',
    role: metadata.role || artist.role || (artist.kind === 'group' ? '' : artist.genre || ''),
    music: metadata.music || (artist.kind === 'group' ? artist.genre || '' : ''),
    image: getArtistImage({ ...metadata, ...artist }),
    banner: getArtistBanner({ ...metadata, ...artist }),
    bio: metadata.bio || artist.bio || '',
    bioEn: metadata.bioEn || artist.bioEn || '',
    slug: artist.slug || createSlug(artist.name || ''),
    slugEn: metadata.slugEn || '',
    kind: artist.kind === 'group' ? 'group' : 'solo',
    status: metadata.status || artist.status || 'active',
  }
}

const soloCandidates = computed(() =>
  artistCatalog.value.filter((artist) => artist.id !== String(props.artistId) && artist.kind !== 'group'),
)

const linkedMemberRecords = ref([])

const memberPhoto = (artist) =>
  artist?.photoUrl || artist?.image || artist?.imageUrl || artist?.metadata?.photoUrl || ''

const selectedMembers = computed(() =>
  selectedMemberIds.value
    .map((id) =>
      soloCandidates.value.find((artist) => artist.id === id)
      || linkedMemberRecords.value.find((artist) => artist.id === id),
    )
    .filter(Boolean),
)

const memberQuery = computed(() => memberSearch.value.trim().toLocaleLowerCase('es'))

const selectableMembers = computed(() =>
  soloCandidates.value
    .filter((artist) => !selectedMemberIds.value.includes(artist.id))
    .filter((artist) => !memberQuery.value || artist.name.toLocaleLowerCase('es').includes(memberQuery.value))
    .slice(0, 200),
)

const openMemberModal = () => {
  memberSearch.value = ''
  memberModalOpen.value = true
}

const closeMemberModal = () => {
  memberModalOpen.value = false
  memberSearch.value = ''
}

const addMember = (memberId) => {
  const id = String(memberId)
  if (!selectedMemberIds.value.includes(id)) {
    selectedMemberIds.value = [...selectedMemberIds.value, id]
  }
}

const removeMember = (memberId) => {
  const id = String(memberId)
  selectedMemberIds.value = selectedMemberIds.value.filter((current) => current !== id)
}

const bandCandidates = computed(() =>
  artistCatalog.value.filter((artist) => artist.id !== String(props.artistId) && artist.kind === 'group'),
)

const selectedBands = computed(() =>
  bandCandidates.value.filter((band) => selectedBandIds.value.includes(band.id)),
)

const selectableBands = computed(() => {
  const query = bandSearch.value.trim().toLocaleLowerCase('es')
  return bandCandidates.value
    .filter((band) => !selectedBandIds.value.includes(band.id))
    .filter((band) => !query || band.name.toLocaleLowerCase('es').includes(query))
    .slice(0, 200)
})

const openBandModal = () => {
  bandSearch.value = ''
  bandModalOpen.value = true
}

const closeBandModal = () => {
  bandModalOpen.value = false
  bandSearch.value = ''
}

const addBand = (bandId) => {
  const id = String(bandId)
  if (!selectedBandIds.value.includes(id)) {
    selectedBandIds.value = [...selectedBandIds.value, id]
  }
}

const removeBand = (bandId) => {
  const id = String(bandId)
  selectedBandIds.value = selectedBandIds.value.filter((current) => current !== id)
}

const loadCatalog = async () => {
  if (artistCatalog.value.length) return
  const catalog = await getAdminArtists(500)
  artistCatalog.value = (catalog || []).map((artist) => ({
    ...(artist.metadata || {}),
    ...artist,
    id: String(artist.id),
    kind: artist.kind === 'group' ? 'group' : 'solo',
  }))
}

const mapAlbum = (album) => ({
  ...album,
  id: String(album.id),
  artistId: String(album.artistId || album.artist?.id || ''),
  title: album.title || album.name || '',
})

const loadAlbumCatalog = async () => {
  if (albumCatalog.value.length) return
  const rows = await getAdminAlbums(500)
  albumCatalog.value = (rows || []).map(mapAlbum)
}

const loadLinks = async () => {
  if (!props.artistId) {
    return
  }

  const [catalog, members, bands, artistSongs, albums] = await Promise.all([
    getAdminArtists(500),
    getAdminArtistMembers(props.artistId).catch(() => []),
    getAdminArtistBands(props.artistId).catch(() => []),
    getAdminArtistSongs(props.artistId).catch(() => []),
    getAdminArtistAlbums(props.artistId).catch(() => []),
  ])

  artistCatalog.value = (catalog || []).map((artist) => ({
    ...(artist.metadata || {}),
    ...artist,
    id: String(artist.id),
    kind: artist.kind === 'group' ? 'group' : 'solo',
  }))
  linkedMemberRecords.value = (members || []).map((member) => ({
    ...(member.metadata || {}),
    ...member,
    id: String(member.id),
  }))
  selectedMemberIds.value = linkedMemberRecords.value.map((member) => member.id)
  const linkedBandIds = (bands || []).map((band) => String(band.id))
  if (linkedBandIds.length) {
    selectedBandIds.value = linkedBandIds
  } else {
    const legacy = String(artistForm.value.group || '').trim().toLocaleLowerCase('es')
    selectedBandIds.value = artistCatalog.value
      .filter((artist) => artist.kind === 'group' && artist.name.trim().toLocaleLowerCase('es') === legacy)
      .map((artist) => artist.id)
  }
  songs.value = artistSongs || []
  artistAlbums.value = (albums || []).map(mapAlbum)
}

const openSongModal = () => {
  songForm.value = { title: '', coverUrl: '' }
  errorMessage.value = ''
  songModalOpen.value = true
}

const closeSongModal = () => {
  songModalOpen.value = false
}

const addSong = async () => {
  if (!props.artistId) {
    return
  }

  const title = songForm.value.title.trim()
  if (!title) {
    errorMessage.value = 'Escribe el título de la canción.'
    return
  }

  isSavingSong.value = true
  errorMessage.value = ''
  successMessage.value = ''

  try {
    await createAdminArtistSong(props.artistId, {
      title,
      coverUrl: songForm.value.coverUrl.trim(),
    })
    songForm.value = { title: '', coverUrl: '' }
    songs.value = await getAdminArtistSongs(props.artistId)
    successMessage.value = 'Canción vinculada.'
    songModalOpen.value = false
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo guardar la canción.'
  } finally {
    isSavingSong.value = false
  }
}

const removeSong = async (song) => {
  if (!window.confirm(`Quitar "${song.title}"?`)) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''

  try {
    await deleteAdminArtistSong(song.id)
    songs.value = songs.value.filter((item) => String(item.id) !== String(song.id))
    albumSongs.value = albumSongs.value.filter((item) => String(item.id) !== String(song.id))
    successMessage.value = 'Canción quitada.'
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo quitar la canción.'
  }
}

const removeAlbum = async (album) => {
  if (!window.confirm(`Quitar el álbum "${album.title}"? Las canciones se quedan, sin álbum.`)) {
    return
  }
  errorMessage.value = ''
  successMessage.value = ''
  try {
    await deleteAdminAlbum(album.id)
    artistAlbums.value = artistAlbums.value.filter((item) => String(item.id) !== String(album.id))
    successMessage.value = 'Álbum quitado.'
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo quitar el álbum.'
  }
}

const uploadSongCover = async (file) => {
  if (!file) {
    return
  }

  if (!isAcceptedImageFile(file)) {
    errorMessage.value = translate('admin.artistForm.errors.imageType')
    return
  }

  isUploadingSong.value = true
  errorMessage.value = ''

  try {
    const upload = await uploadAdminImage('artist-profile', file)
    songForm.value.coverUrl = upload.path || upload.url || ''
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo subir la portada.'
  } finally {
    isUploadingSong.value = false
  }
}

const createSlug = (value) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

const isAcceptedImageFile = (file) => {
  const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp']
  const acceptedExtensions = ['.jpg', '.jpeg', '.png', '.webp']
  const fileName = file.name.toLowerCase()

  return acceptedTypes.includes(file.type)
    || acceptedExtensions.some((extension) => fileName.endsWith(extension))
}

const uploadArtistImage = async (file, field) => {
  if (!file) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''

  if (!isAcceptedImageFile(file)) {
    errorMessage.value = translate('admin.artistForm.errors.imageType')
    return
  }

  const uploadType = field === 'banner' ? 'artist-banner' : 'artist-profile'
  const uploadingState = field === 'banner' ? isUploadingBanner : isUploadingProfile
  uploadingState.value = true

  try {
    const upload = await uploadAdminImage(uploadType, file)
    artistForm.value[field] = upload.path || upload.url || ''
    successMessage.value = field === 'banner'
      ? 'Banner subido correctamente.'
      : 'Foto subida correctamente.'
  } catch (error) {
    errorMessage.value = error.message || 'No se pudo subir la imagen.'
  } finally {
    uploadingState.value = false
  }
}

const handleImageInput = (event, field) => {
  const [file] = event.target.files || []
  uploadArtistImage(file, field)
  event.target.value = ''
}

const handleImageDrop = (event, field) => {
  const [file] = event.dataTransfer.files || []
  uploadArtistImage(file, field)
}

const listHref = computed(() => withAppBase('/admin/artistas'))

const fillRelease = (record, kind) => {
  const metadata = record?.metadata && typeof record.metadata === 'object' ? record.metadata : {}
  artistForm.value = {
    ...artistForm.value,
    name: record.title || record.name || '',
    kind,
    country: record.country || metadata.country || '',
    image: record.coverUrl || record.image || '',
    banner: record.banner || metadata.banner || '',
    bio: record.bio || metadata.bio || '',
    bioEn: record.bioEn || metadata.bioEn || '',
    slug: record.slug || metadata.slug || '',
    slugEn: record.slugEn || metadata.slugEn || '',
    status: record.status || metadata.status || 'active',
  }
}

const loadArtist = async () => {
  if (props.songId) {
    isLoading.value = true
    errorMessage.value = ''
    try {
      await Promise.all([loadCatalog(), loadAlbumCatalog()])
      const song = await getAdminSong(props.songId)
      fillRelease(song, 'song')
      songArtistId.value = String(song.artistId || song.artist?.id || '')
      songAlbumId.value = String(song.albumId || song.album?.id || '')
      if (song.album?.id && !albumCatalog.value.some((album) => album.id === String(song.album.id))) {
        albumCatalog.value = [...albumCatalog.value, mapAlbum(song.album)]
      }
    } catch {
      errorMessage.value = 'No se pudo cargar la canción.'
    } finally {
      isLoading.value = false
    }
    return
  }

  if (props.albumId) {
    isLoading.value = true
    errorMessage.value = ''
    try {
      await loadCatalog()
      const album = await getAdminAlbum(props.albumId)
      fillRelease(album, 'album')
      songArtistId.value = String(album.artistId || album.artist?.id || '')
      albumSongs.value = album.songs || []
    } catch {
      errorMessage.value = 'No se pudo cargar el álbum.'
    } finally {
      isLoading.value = false
    }
    return
  }

  if (!props.artistId) {
    await loadCatalog()
    const params = new URLSearchParams(window.location.search)
    if (params.get('tipo') === 'banda') {
      artistForm.value = {
        ...artistForm.value,
        kind: 'group',
        name: params.get('nombre') || artistForm.value.name,
      }
    }
    if (params.get('tipo') === 'album') {
      artistForm.value = {
        ...artistForm.value,
        kind: 'album',
        name: params.get('nombre') || artistForm.value.name,
      }
      songArtistId.value = params.get('artista') || ''
      await loadCatalog()
    }
    if (params.get('tipo') === 'cancion') {
      artistForm.value = {
        ...artistForm.value,
        kind: 'song',
        name: params.get('nombre') || artistForm.value.name,
      }
      songAlbumId.value = params.get('album') || ''
      await loadAlbumCatalog()
      const album = albumCatalog.value.find((item) => item.id === songAlbumId.value)
      songArtistId.value = album?.artistId || params.get('artista') || ''
    }
    return
  }

  isLoading.value = true
  errorMessage.value = ''

  try {
    const artist = normalizeArtist(await getArtist(props.artistId))

    if (!artist?.id) {
      errorMessage.value = translate('admin.artistForm.errors.missingArtist')
      return
    }

    artistForm.value = {
      name: artist.name || '',
      kind: artist.kind === 'group' ? 'group' : 'solo',
      group: artist.group || artist.fandom || '',
      music: artist.music || '',
      country: artist.country || '',
      role: artist.role || '',
      image: getArtistImage(artist),
      banner: getArtistBanner(artist),
      bio: artist.bio || '',
      bioEn: artist.bioEn || '',
      slug: artist.slug || createSlug(artist.name || ''),
      slugEn: artist.slugEn || '',
      status: artist.status || 'active',
    }
    activeLocale.value = 'es'
    await loadLinks()
    if (window.location.hash === '#miembros') {
      await nextTick()
      document.getElementById('miembros')?.scrollIntoView({ block: 'start' })
    }
  } catch {
    errorMessage.value = translate('admin.artistForm.errors.load')
  } finally {
    isLoading.value = false
  }
}

const saveArtist = async () => {
  errorMessage.value = ''
  successMessage.value = ''

  if (!artistForm.value.name.trim()) {
    errorMessage.value = translate('admin.artistForm.errors.nameRequired')
    return
  }

  isSaving.value = true

  const releasePayload = (ownerId) => ({
    title: artistForm.value.name.trim(),
    artistId: ownerId,
    image: artistForm.value.image.trim(),
    coverUrl: artistForm.value.image.trim(),
    banner: artistForm.value.banner.trim(),
    bio: artistForm.value.bio.trim(),
    bioEn: artistForm.value.bioEn.trim(),
    country: artistForm.value.country.trim(),
    slug: createSlug(artistForm.value.slug || artistForm.value.name),
    slugEn: createSlug(artistForm.value.slugEn || artistForm.value.name),
    status: artistForm.value.status,
  })

  if (artistForm.value.kind === 'song' || props.songId) {
    if (!songAlbumId.value) {
      errorMessage.value = 'Selecciona el álbum de la canción.'
      isSaving.value = false
      return
    }
    const album = albumCatalog.value.find((item) => item.id === songAlbumId.value)
    const ownerId = String(album?.artistId || album?.artist?.id || songArtistId.value || '')
    if (!ownerId) {
      errorMessage.value = 'Ese álbum no tiene artista.'
      isSaving.value = false
      return
    }
    const songPayload = { ...releasePayload(ownerId), albumId: songAlbumId.value }
    try {
      if (props.songId) {
        await updateAdminSong(props.songId, songPayload)
        successMessage.value = 'Canción actualizada.'
        isSaving.value = false
        return
      }
      const created = await createAdminArtistSong(ownerId, songPayload)
      window.location.assign(withAppBase(`/admin/canciones/editar/${created.id}`))
    } catch (error) {
      errorMessage.value = error?.message || 'No se pudo guardar la canción.'
      isSaving.value = false
    }
    return
  }

  if (artistForm.value.kind === 'album' || props.albumId) {
    if (!songArtistId.value) {
      errorMessage.value = 'Selecciona el artista o la banda del álbum.'
      isSaving.value = false
      return
    }
    const albumPayload = releasePayload(songArtistId.value)
    try {
      if (props.albumId) {
        await updateAdminAlbum(props.albumId, albumPayload)
        successMessage.value = 'Álbum actualizado.'
        isSaving.value = false
        return
      }
      const created = await createAdminArtistAlbum(songArtistId.value, albumPayload)
      window.location.assign(withAppBase(`/admin/albumes/editar/${created.id}`))
    } catch (error) {
      errorMessage.value = error?.message || 'No se pudo guardar el álbum.'
      isSaving.value = false
    }
    return
  }

  const slugEs = createSlug(artistForm.value.slug || artistForm.value.name)
  const slugEn = createSlug(artistForm.value.slugEn || artistForm.value.name)

  const isBand = artistForm.value.kind === 'group'
  const linkedBands = bandCandidates.value.filter((band) => selectedBandIds.value.includes(band.id))
  const groupLabel = isBand
    ? ''
    : (linkedBands.length ? linkedBands.map((band) => band.name).join(', ') : artistForm.value.group.trim())

  const artistData = {
    ...artistForm.value,
    name: artistForm.value.name.trim(),
    kind: isBand ? 'group' : 'solo',
    group: groupLabel,
    fandom: groupLabel,
    music: isBand ? artistForm.value.music.trim() : '',
    country: artistForm.value.country.trim(),
    role: isBand ? '' : artistForm.value.role.trim(),
    image: artistForm.value.image.trim(),
    banner: artistForm.value.banner.trim(),
    bio: artistForm.value.bio.trim(),
    bioEn: artistForm.value.bioEn.trim(),
    slug: slugEs,
    slugEn: slugEn || slugEs,
    imageUrl: artistForm.value.image.trim(),
    photoUrl: artistForm.value.image.trim(),
    genre: isBand ? artistForm.value.music.trim() : artistForm.value.role.trim(),
  }

  try {
    if (isEditing.value) {
      await updateAdminArtist(props.artistId, artistData)
      if (artistData.kind === 'group') {
        await setAdminArtistMembers(props.artistId, selectedMemberIds.value)
      } else {
        await setAdminArtistBands(props.artistId, selectedBandIds.value)
      }
      successMessage.value = translate('admin.artistForm.updated')
    } else {
      const created = await createAdminArtist(artistData)
      const createdId = created?.id
      if (createdId) {
        if (artistData.kind === 'group') {
          await setAdminArtistMembers(createdId, selectedMemberIds.value)
        } else {
          await setAdminArtistBands(createdId, selectedBandIds.value)
        }
        window.location.assign(withAppBase(`/admin/artistas/editar/${createdId}`))
        return
      }
      successMessage.value = translate('admin.artistForm.created')
      artistForm.value = { ...emptyArtist }
    }
  } catch (error) {
    errorMessage.value = error?.message || translate('admin.artistForm.errors.save')
  } finally {
    isSaving.value = false
  }
}

watch(() => artistForm.value.kind, (kind) => {
  if (kind === 'song') loadAlbumCatalog().catch(() => {})
  if (kind === 'album' || kind === 'song') loadCatalog().catch(() => {})
})

onMounted(loadArtist)
</script>

<template>
  <section class="space-y-6">
    <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">
          Artistas
        </p>
        <h2 class="mt-2 text-3xl font-black text-white">
          {{ formTitle }}
        </h2>
        <p class="mt-2 text-sm text-slate-400">
          El perfil es el mismo. Lo que cambia es la relación.
        </p>
      </div>

      <a
        :href="listHref"
        class="rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-black text-slate-200 transition hover:bg-white/10 hover:text-white"
      >
        Volver a la lista
      </a>
    </div>

    <article class="rounded-3xl border border-fuchsia-300/20 bg-[#090b19] p-5 shadow-2xl shadow-fuchsia-950/30 sm:p-6">
      <div
        v-if="isLoading"
        class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-300"
      >
        Cargando artista...
      </div>

      <form v-else class="grid gap-6 xl:grid-cols-[0.72fr_1fr]" @submit.prevent="saveArtist">
        <div class="self-start overflow-hidden rounded-3xl border border-white/10 bg-slate-950/60">
          <div class="relative h-52 bg-linear-to-br from-violet-950 to-fuchsia-950">
            <img
              :src="previewBanner"
              :alt="artistForm.name || 'Banner del artista'"
              class="size-full object-cover"
            />
            <div class="absolute inset-0 bg-linear-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
          </div>
          <div class="-mt-12 p-5">
            <span
              class="relative grid size-24 place-items-center overflow-hidden rounded-3xl border-4 border-slate-950 bg-linear-to-br from-violet-500 to-fuchsia-500 text-3xl font-black text-white shadow-xl shadow-black/30"
            >
              <img
                v-if="artistForm.image"
                :src="artistForm.image"
                :alt="artistForm.name || 'Foto del artista'"
                class="size-full object-cover"
              />
              <span v-else>{{ artistForm.name?.charAt(0) || 'A' }}</span>
            </span>
            <h3 class="mt-3 truncate text-2xl font-black text-white">
              {{ artistForm.name || 'Nombre del artista' }}
            </h3>
            <p class="mt-1 truncate text-sm font-bold uppercase text-fuchsia-200">
              {{ isSong ? 'Canción' : (isAlbum ? 'Álbum' : (artistForm.kind === 'group' ? 'Banda' : 'Artista')) }}
              <span v-if="artistForm.kind === 'group' && artistForm.music"> · {{ artistForm.music }}</span>
              <span v-else-if="artistForm.role"> · {{ artistForm.role }}</span>
            </p>
          </div>
        </div>

        <div class="space-y-4">
          <label class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.artistForm.name') }}</span>
            <input
              v-model="artistForm.name"
              type="text"
              required
              class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
              :placeholder="$t('admin.artistForm.namePlaceholder')"
              @blur="!artistForm.slug && (artistForm.slug = createSlug(artistForm.name))"
            />
          </label>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Slug URL (ES)</span>
              <input
                v-model="artistForm.slug"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                placeholder="nombre-artista"
                @blur="artistForm.slug = createSlug(artistForm.slug || artistForm.name)"
              />
              <span class="mt-1 block text-[11px] font-bold text-slate-500">/artista/{{ artistForm.slug || '...' }}</span>
            </label>
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Slug URL (EN)</span>
              <input
                v-model="artistForm.slugEn"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                placeholder="artist-name"
                @blur="artistForm.slugEn = createSlug(artistForm.slugEn || artistForm.name)"
              />
              <span class="mt-1 block text-[11px] font-bold text-slate-500">/artist/{{ artistForm.slugEn || artistForm.slug || '...' }}</span>
            </label>
          </div>

          <label class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Tipo</span>
            <select
              v-model="artistForm.kind"
              class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-slate-950 px-4 text-sm text-white outline-none transition focus:border-fuchsia-300/40"
            >
              <option v-if="!songId && !albumId" value="solo">Artista</option>
              <option v-if="!songId && !albumId" value="group">Banda</option>
              <option v-if="!artistId && !songId" value="album">Álbum</option>
              <option v-if="!artistId && !albumId" value="song">Canción</option>
            </select>
            <span class="mt-1 block text-[11px] font-bold text-slate-500">
              Artista se vincula a una banda. La banda, a sus artistas. El álbum, a un artista o una banda. La canción, a un álbum.
            </span>
          </label>

          <div v-if="isSong" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Relación</p>
                <p class="mt-1 text-xs font-bold text-slate-400">La canción pertenece a un álbum. El álbum ya tiene su artista o su banda.</p>
              </div>
            </div>
            <button type="button" class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white" @click="albumModalOpen = true">
              {{ selectedSongAlbum ? 'Cambiar álbum' : 'Seleccionar álbum' }}
            </button>
            <div class="mt-4 flex flex-wrap gap-2">
              <span v-if="selectedSongAlbum" class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-3 text-sm font-black text-white">
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="selectedSongAlbum.coverUrl || selectedSongAlbum.image" :src="selectedSongAlbum.coverUrl || selectedSongAlbum.image" :alt="selectedSongAlbum.title" class="size-full object-cover" />
                  <span v-else>{{ selectedSongAlbum.title?.charAt(0) || 'A' }}</span>
                </span>
                <span>
                  {{ selectedSongAlbum.title }}
                  <span v-if="selectedSongAlbum.artist?.name" class="block text-[11px] font-bold text-fuchsia-200">de {{ selectedSongAlbum.artist.name }}</span>
                </span>
              </span>
              <p v-else class="text-sm font-bold text-slate-500">Esta canción todavía no tiene álbum.</p>
            </div>
          </div>

          <div v-if="isAlbum" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Relación</p>
                <p class="mt-1 text-xs font-bold text-slate-400">El álbum pertenece a un artista o a una banda.</p>
              </div>
            </div>
            <button type="button" class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white" @click="songArtistModalOpen = true">
              {{ selectedSongOwner ? 'Cambiar artista' : 'Seleccionar artista' }}
            </button>
            <div class="mt-4 flex flex-wrap gap-2">
              <span v-if="selectedSongOwner" class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-3 text-sm font-black text-white">
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="memberPhoto(selectedSongOwner)" :src="memberPhoto(selectedSongOwner)" :alt="selectedSongOwner.name" class="size-full object-cover" />
                  <span v-else>{{ selectedSongOwner.name?.charAt(0) || 'A' }}</span>
                </span>
                {{ selectedSongOwner.name }}
                <span class="text-[11px] font-bold text-fuchsia-200">{{ selectedSongOwner.kind === 'group' ? 'Banda' : 'Artista' }}</span>
              </span>
              <p v-else class="text-sm font-bold text-slate-500">Este álbum todavía no tiene artista.</p>
            </div>
          </div>

          <div v-if="artistForm.kind === 'group'" id="miembros" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Relación</p>
                <p class="mt-1 text-xs font-bold text-slate-400">La banda reúne a sus artistas.</p>
              </div>
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fuchsia-400/15 text-sm font-black text-fuchsia-100">
                {{ selectedMembers.length }}
              </span>
            </div>

            <button
              type="button"
              class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white"
              @click="openMemberModal"
            >
              Seleccionar artistas
            </button>

            <div class="mt-4 flex flex-wrap gap-2">
              <span
                v-for="member in selectedMembers"
                :key="member.id"
                class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-1.5 text-sm font-black text-white"
              >
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="memberPhoto(member)" :src="memberPhoto(member)" :alt="member.name" class="size-full object-cover" />
                  <span v-else>{{ member.name?.charAt(0) || 'A' }}</span>
                </span>
                {{ member.name }}
                <button
                  type="button"
                  class="grid size-6 place-items-center rounded-full text-fuchsia-100 transition hover:bg-white/10"
                  :aria-label="`Quitar a ${member.name}`"
                  @click="removeMember(member.id)"
                >
                  ×
                </button>
              </span>
              <p v-if="!selectedMembers.length" class="text-sm font-bold text-slate-500">Todavía no hay artistas en esta banda.</p>
            </div>

          </div>

          <div v-if="artistForm.kind === 'solo'" id="banda" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Relación</p>
                <p class="mt-1 text-xs font-bold text-slate-400">El artista pertenece a una banda.</p>
              </div>
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fuchsia-400/15 text-sm font-black text-fuchsia-100">
                {{ selectedBands.length }}
              </span>
            </div>
            <button
              type="button"
              class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white"
              @click="openBandModal"
            >
              Seleccionar banda
            </button>
            <div class="mt-4 flex flex-wrap gap-2">
              <span
                v-for="band in selectedBands"
                :key="band.id"
                class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-1.5 text-sm font-black text-white"
              >
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="memberPhoto(band)" :src="memberPhoto(band)" :alt="band.name" class="size-full object-cover" />
                  <span v-else>{{ band.name?.charAt(0) || 'B' }}</span>
                </span>
                {{ band.name }}
                <button
                  type="button"
                  class="grid size-6 place-items-center rounded-full text-fuchsia-100 transition hover:bg-white/10"
                  :aria-label="`Quitar ${band.name}`"
                  @click="removeBand(band.id)"
                >
                  ×
                </button>
              </span>
              <p v-if="!selectedBands.length" class="text-sm font-bold text-slate-500">Este artista todavía no tiene banda.</p>
            </div>
          </div>

          <div v-if="!isRelease" class="grid gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.artistForm.country') }}</span>
              <input
                v-model="artistForm.country"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                :placeholder="$t('admin.artistForm.countryPlaceholder')"
              />
            </label>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.artistForm.banner') }}</span>
              <input
                v-if="isEditing || songId || albumId"
                v-model="artistForm.banner"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                placeholder="/uploads/admin/artist-banner/imagen.webp"
              />
              <label
                class="mt-2 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-fuchsia-300/35 bg-fuchsia-400/10 px-4 text-center text-xs font-black uppercase tracking-wide text-fuchsia-100 transition hover:bg-fuchsia-400/20"
                @dragover.prevent
                @drop.prevent="handleImageDrop($event, 'banner')"
              >
                <i class="fa-solid fa-cloud-arrow-up mb-2 text-2xl" aria-hidden="true"></i>
                {{ isUploadingBanner ? 'Subiendo banner...' : 'Arrastra o selecciona banner' }}
                <span class="mt-1 text-[10px] font-bold normal-case tracking-normal text-slate-400">
                  JPG, PNG o WebP
                </span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  class="sr-only"
                  :disabled="isUploadingBanner"
                  @change="handleImageInput($event, 'banner')"
                />
              </label>
            </div>

            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.artistForm.profilePhoto') }}</span>
              <input
                v-if="isEditing || songId || albumId"
                v-model="artistForm.image"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/40"
                placeholder="/uploads/admin/artist-profile/imagen.webp"
              />
              <label
                class="mt-2 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-cyan-300/35 bg-cyan-400/10 px-4 text-center text-xs font-black uppercase tracking-wide text-cyan-100 transition hover:bg-cyan-400/20"
                @dragover.prevent
                @drop.prevent="handleImageDrop($event, 'image')"
              >
                <i class="fa-solid fa-cloud-arrow-up mb-2 text-2xl" aria-hidden="true"></i>
                {{ isUploadingProfile ? 'Subiendo foto...' : 'Arrastra o selecciona foto' }}
                <span class="mt-1 text-[10px] font-bold normal-case tracking-normal text-slate-400">
                  JPG, PNG o WebP
                </span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  class="sr-only"
                  :disabled="isUploadingProfile"
                  @change="handleImageInput($event, 'image')"
                />
              </label>
            </div>
          </div>

          <div v-if="!isRelease" class="flex flex-wrap gap-2">
            <button
              v-for="tab in localeTabs"
              :key="tab.value"
              type="button"
              class="min-h-10 rounded-2xl px-4 text-xs font-black uppercase tracking-wide transition"
              :class="
                activeLocale === tab.value
                  ? 'bg-linear-to-r from-violet-500 to-fuchsia-500 text-white'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              "
              @click="activeLocale = tab.value"
            >
              {{ tab.label }}
            </button>
          </div>

          <label v-if="!isRelease" class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">
              {{ activeLocale === 'es' ? $t('admin.artistForm.bio') + ' (ES)' : 'Bio (EN)' }}
            </span>
            <textarea
              v-if="activeLocale === 'es'"
              v-model="artistForm.bio"
              rows="4"
              class="mt-2 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
              :placeholder="$t('admin.artistForm.bioPlaceholder')"
            ></textarea>
            <textarea
              v-else
              v-model="artistForm.bioEn"
              rows="4"
              class="mt-2 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
              placeholder="Artist biography in English"
            ></textarea>
          </label>

          <div v-if="isEditing && !isSong" id="albumes" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Álbumes</p>
                <p class="mt-1 text-xs font-bold text-slate-400">El álbum pertenece a este perfil. Las canciones entran en el álbum.</p>
              </div>
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fuchsia-400/15 text-sm font-black text-fuchsia-100">
                {{ artistAlbums.length }}
              </span>
            </div>
            <a
              :href="withAppBase(`/admin/artistas/crear?tipo=album&artista=${artistId}`)"
              class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white"
            >
              Agregar álbum
            </a>
            <div class="mt-4 flex flex-wrap gap-2">
              <span
                v-for="album in artistAlbums"
                :key="album.id"
                class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-1.5 text-sm font-black text-white"
              >
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="album.coverUrl || album.image" :src="album.coverUrl || album.image" :alt="album.title" class="size-full object-cover" />
                  <span v-else>{{ album.title?.charAt(0) || 'A' }}</span>
                </span>
                <a :href="withAppBase(`/admin/albumes/editar/${album.id}`)" class="hover:text-fuchsia-100">{{ album.title }}</a>
                <button
                  type="button"
                  class="grid size-6 place-items-center rounded-full text-fuchsia-100 transition hover:bg-white/10"
                  :aria-label="`Quitar ${album.title}`"
                  @click="removeAlbum(album)"
                >
                  ×
                </button>
              </span>
              <p v-if="!artistAlbums.length" class="text-sm font-bold text-slate-500">Todavía no hay álbumes.</p>
            </div>
          </div>

          <div v-if="albumId" id="canciones" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Canciones</p>
                <p class="mt-1 text-xs font-bold text-slate-400">La canción pertenece a este álbum.</p>
              </div>
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fuchsia-400/15 text-sm font-black text-fuchsia-100">
                {{ albumSongs.length }}
              </span>
            </div>
            <a
              :href="withAppBase(`/admin/artistas/crear?tipo=cancion&album=${albumId}`)"
              class="mt-4 inline-flex min-h-12 items-center justify-center rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white"
            >
              Agregar canción
            </a>
            <div class="mt-4 flex flex-wrap gap-2">
              <span
                v-for="song in albumSongs"
                :key="song.id"
                class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-1.5 text-sm font-black text-white"
              >
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="song.coverUrl" :src="song.coverUrl" :alt="song.title" class="size-full object-cover" />
                  <span v-else>{{ song.title?.charAt(0) || 'C' }}</span>
                </span>
                <a :href="withAppBase(`/admin/canciones/editar/${song.id}`)" class="hover:text-fuchsia-100">{{ song.title }}</a>
                <button
                  type="button"
                  class="grid size-6 place-items-center rounded-full text-fuchsia-100 transition hover:bg-white/10"
                  :aria-label="`Quitar ${song.title}`"
                  @click="removeSong(song)"
                >
                  ×
                </button>
              </span>
              <p v-if="!albumSongs.length" class="text-sm font-bold text-slate-500">Todavía no hay canciones en este álbum.</p>
            </div>
          </div>

          <div v-if="isEditing && !isSong" id="canciones" class="rounded-3xl border border-white/10 bg-slate-950/55 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold uppercase tracking-widest text-fuchsia-200">Canciones</p>
                <p class="mt-1 text-xs font-bold text-slate-400">Pertenecen a un álbum de este perfil.</p>
              </div>
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fuchsia-400/15 text-sm font-black text-fuchsia-100">
                {{ songs.length }}
              </span>
            </div>
            <div class="mt-4 flex flex-wrap gap-2">
              <span
                v-for="song in songs"
                :key="song.id"
                class="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 py-1 pl-1 pr-1.5 text-sm font-black text-white"
              >
                <span class="grid size-7 place-items-center overflow-hidden rounded-full bg-fuchsia-500/30 text-[11px]">
                  <img v-if="song.coverUrl" :src="song.coverUrl" :alt="song.title" class="size-full object-cover" />
                  <span v-else>{{ song.title?.charAt(0) || 'C' }}</span>
                </span>
                <a :href="withAppBase(`/admin/canciones/editar/${song.id}`)" class="hover:text-fuchsia-100">{{ song.title }}</a>
                <button
                  type="button"
                  class="grid size-6 place-items-center rounded-full text-fuchsia-100 transition hover:bg-white/10"
                  :aria-label="`Quitar ${song.title}`"
                  @click="removeSong(song)"
                >
                  ×
                </button>
              </span>
              <p v-if="!songs.length" class="text-sm font-bold text-slate-500">Todavía no hay canciones.</p>
            </div>
          </div>

          <label class="block">
            <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.artistForm.status') }}</span>
            <select
              v-model="artistForm.status"
              class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-slate-950 px-4 text-sm text-white outline-none transition focus:border-fuchsia-300/40"
            >
              <option value="active">{{ $t('admin.artistForm.active') }}</option>
              <option value="draft">{{ $t('common.status.draft') }}</option>
              <option value="hidden">{{ $t('admin.artistForm.hidden') }}</option>
            </select>
          </label>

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

          <div class="grid gap-3 sm:grid-cols-2">
            <button
              type="submit"
              class="min-h-12 rounded-2xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isSaving || isUploadingBanner || isUploadingProfile"
            >
              {{ submitLabel }}
            </button>
            <a
              :href="listHref"
              class="grid min-h-12 place-items-center rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10"
            >
              Cancelar
            </a>
          </div>
        </div>
      </form>
    </article>

    <Teleport to="body">
      <div
        v-if="memberModalOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6"
        @click.self="closeMemberModal"
      >
        <div class="flex h-[min(52rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl shadow-fuchsia-950/40">
          <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
            <div>
              <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Seleccionar artistas</p>
              <p class="mt-1 text-base font-bold text-slate-300">{{ selectedMembers.length }} en esta banda</p>
            </div>
            <button
              type="button"
              class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl font-black text-slate-200"
              @click="closeMemberModal"
            >
              ×
            </button>
          </div>
          <div class="px-6 pt-5 sm:px-8">
            <input
              v-model="memberSearch"
              type="search"
              placeholder="Buscar artista"
              class="min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none placeholder:text-slate-500 focus:border-fuchsia-300/50"
            />
          </div>
          <div class="mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-6 pb-5 sm:grid-cols-2 sm:px-8">
            <div
              v-for="member in selectableMembers"
              :key="member.id"
              class="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3"
            >
              <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/10 text-sm font-black">
                <img v-if="memberPhoto(member)" :src="memberPhoto(member)" :alt="member.name" class="size-full object-cover" />
                <span v-else>{{ member.name?.charAt(0) || 'A' }}</span>
              </span>
              <span class="min-w-0 flex-1 truncate text-base font-black">{{ member.name }}</span>
              <button
                type="button"
                class="shrink-0 rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-xs font-black uppercase tracking-wide"
                @click="addMember(member.id)"
              >
                Seleccionar
              </button>
            </div>
            <p v-if="!selectableMembers.length" class="py-10 text-center text-base font-bold text-slate-400 sm:col-span-2">
              No hay artistas para mostrar.
            </p>
          </div>
          <div class="border-t border-white/10 px-6 py-5 sm:px-8">
            <button
              type="button"
              class="min-h-14 w-full rounded-full bg-white text-base font-black uppercase tracking-wide text-slate-950"
              @click="closeMemberModal"
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="bandModalOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6"
        @click.self="closeBandModal"
      >
        <div class="flex h-[min(52rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl shadow-fuchsia-950/40">
          <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
            <div>
              <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Seleccionar banda</p>
              <p class="mt-1 text-base font-bold text-slate-300">{{ selectedBands.length }} vinculadas</p>
            </div>
            <button
              type="button"
              class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl font-black text-slate-200"
              @click="closeBandModal"
            >
              ×
            </button>
          </div>
          <div class="px-6 pt-5 sm:px-8">
            <input
              v-model="bandSearch"
              type="search"
              placeholder="Buscar banda"
              class="min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none placeholder:text-slate-500 focus:border-fuchsia-300/50"
            />
          </div>
          <div class="mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-6 pb-5 sm:grid-cols-2 sm:px-8">
            <div
              v-for="band in selectableBands"
              :key="band.id"
              class="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3"
            >
              <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/10 text-sm font-black">
                <img v-if="memberPhoto(band)" :src="memberPhoto(band)" :alt="band.name" class="size-full object-cover" />
                <span v-else>{{ band.name?.charAt(0) || 'B' }}</span>
              </span>
              <span class="min-w-0 flex-1 truncate text-base font-black">{{ band.name }}</span>
              <button
                type="button"
                class="shrink-0 rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-xs font-black uppercase tracking-wide"
                @click="addBand(band.id)"
              >
                Seleccionar
              </button>
            </div>
            <p v-if="!selectableBands.length" class="py-10 text-center text-base font-bold text-slate-400 sm:col-span-2">
              No hay bandas para mostrar.
            </p>
          </div>
          <div class="border-t border-white/10 px-6 py-5 sm:px-8">
            <button
              type="button"
              class="min-h-14 w-full rounded-full bg-white text-base font-black uppercase tracking-wide text-slate-950"
              @click="closeBandModal"
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="songModalOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6"
        @click.self="closeSongModal"
      >
        <form
          class="grid max-h-[92vh] w-[min(64rem,96vw)] overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl lg:grid-cols-[16rem_1fr]"
          @submit.prevent="addSong"
        >
          <div class="border-b border-white/10 bg-fuchsia-400/5 p-6 lg:border-b-0 lg:border-r">
            <p class="text-xs font-black uppercase tracking-[0.22em] text-fuchsia-200">Portada</p>
            <label class="mt-4 grid min-h-56 cursor-pointer place-items-center overflow-hidden rounded-3xl border border-dashed border-fuchsia-300/40 bg-slate-950/60">
              <img v-if="songForm.coverUrl" :src="songForm.coverUrl" alt="Portada" class="size-full object-cover" />
              <span v-else class="px-6 text-center text-xs font-black uppercase tracking-wide text-fuchsia-100">
                {{ isUploadingSong ? 'Subiendo...' : 'Elegir portada' }}
              </span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                class="sr-only"
                :disabled="isUploadingSong"
                @change="(event) => { const [file] = event.target.files || []; uploadSongCover(file); event.target.value = '' }"
              />
            </label>
          </div>
          <div class="flex min-h-0 flex-col">
            <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5">
              <div>
                <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Agregar canción</p>
                <p class="mt-1 text-sm font-bold text-slate-400">Queda en este perfil.</p>
              </div>
              <button
                type="button"
                class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl font-black text-slate-200"
                @click="closeSongModal"
              >
                ×
              </button>
            </div>
            <div class="grid gap-4 px-6 py-6">
              <label class="block">
                <span class="text-xs font-bold uppercase tracking-widest text-slate-400">Título</span>
                <input
                  v-model="songForm.title"
                  type="text"
                  class="mt-2 min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none placeholder:text-slate-500 focus:border-fuchsia-300/50"
                  placeholder="Título de la canción"
                />
              </label>
              <p v-if="errorMessage" class="rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-100">
                {{ errorMessage }}
              </p>
            </div>
            <div class="mt-auto border-t border-white/10 px-6 py-5">
              <button
                type="submit"
                class="min-h-14 w-full rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 text-base font-black uppercase tracking-wide text-white disabled:opacity-60"
                :disabled="isSavingSong"
              >
                {{ isSavingSong ? 'Guardando...' : 'Agregar canción' }}
              </button>
            </div>
          </div>
        </form>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="albumModalOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6"
        @click.self="albumModalOpen = false"
      >
        <div class="flex h-[min(52rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl">
          <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
            <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Seleccionar álbum</p>
            <button type="button" class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl" @click="albumModalOpen = false">×</button>
          </div>
          <div class="px-6 pt-5 sm:px-8">
            <input v-model="albumSearch" type="search" placeholder="Buscar álbum" class="min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none focus:border-fuchsia-300/50" />
          </div>
          <div class="mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-6 pb-5 sm:grid-cols-2 sm:px-8">
            <button
              v-for="album in albumChoices"
              :key="album.id"
              type="button"
              class="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-left"
              @click="songAlbumId = album.id; albumModalOpen = false"
            >
              <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/10 text-sm font-black">
                <img v-if="album.coverUrl || album.image" :src="album.coverUrl || album.image" :alt="album.title" class="size-full object-cover" />
                <span v-else>{{ album.title?.charAt(0) || 'A' }}</span>
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-base font-black">{{ album.title }}</span>
                <span class="text-xs font-bold text-fuchsia-200">{{ album.artist?.name || 'Sin artista' }}</span>
              </span>
            </button>
            <p v-if="!albumChoices.length" class="text-sm font-bold text-slate-400">Todavía no hay álbumes. Créalo en la ficha del artista o de la banda.</p>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="songArtistModalOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-6"
        @click.self="songArtistModalOpen = false"
      >
        <div class="flex h-[min(52rem,92vh)] w-[min(72rem,96vw)] flex-col overflow-hidden rounded-[2rem] border border-fuchsia-300/25 bg-[#090b19] text-white shadow-2xl">
          <div class="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-5 sm:px-8">
            <p class="text-sm font-black uppercase tracking-[0.22em] text-fuchsia-200">Seleccionar artista</p>
            <button type="button" class="grid size-12 place-items-center rounded-full border border-white/10 bg-white/5 text-2xl" @click="songArtistModalOpen = false">×</button>
          </div>
          <div class="px-6 pt-5 sm:px-8">
            <input v-model="songArtistSearch" type="search" placeholder="Buscar artista o banda" class="min-h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-base text-white outline-none focus:border-fuchsia-300/50" />
          </div>
          <div class="mt-4 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-6 pb-5 sm:grid-cols-2 sm:px-8">
            <button
              v-for="artist in songOwnerChoices"
              :key="artist.id"
              type="button"
              class="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-left"
              @click="songArtistId = artist.id; songArtistModalOpen = false"
            >
              <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/10 text-sm font-black">
                <img v-if="memberPhoto(artist)" :src="memberPhoto(artist)" :alt="artist.name" class="size-full object-cover" />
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
