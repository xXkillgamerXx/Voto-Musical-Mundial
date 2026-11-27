<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  copyAdminNewsAuthorToLocale,
  createAdminNewsAuthor,
  deleteAdminNewsAuthor,
  getAdminNewsAuthors,
  getAdminUsers,
  transferAdminNewsAuthorPosts,
  updateAdminNewsAuthor,
  uploadAdminImage,
} from '../../../src/services/api/adminApi'
import { writeAuthorPreview } from '../lib/authorPreview'
import { compressImageFile } from '../lib/compressImage'

type AuthorSocials = {
  x?: string
  instagram?: string
  tiktok?: string
  youtube?: string
  facebook?: string
  linkedin?: string
}

const emptySocials = (): Required<AuthorSocials> => ({
  x: '',
  instagram: '',
  tiktok: '',
  youtube: '',
  facebook: '',
  linkedin: '',
})

type Author = {
  id: string
  name: string
  email?: string
  slug?: string
  bio?: string
  photoUrl?: string
  website?: string
  socials?: AuthorSocials
  postCount?: number
  href?: string
  linkedUserId?: string
}

type Account = {
  id: string
  displayName?: string
  username?: string
  email?: string
  photoUrl?: string
}

const items = ref<Author[]>([])
const locale = ref<'es' | 'en'>('es')
const q = ref('')
const loading = ref(true)
const saving = ref(false)
const uploadingPhoto = ref(false)
const errorMessage = ref('')
const notice = ref('')
const selected = ref<Author | null>(null)
const creating = ref(false)
const copyingLocale = ref(false)
const copiedTargetLocale = ref<'es' | 'en' | null>(null)
const form = ref({ name: '', bio: '', website: '', photoUrl: '', linkedUserId: '', socials: emptySocials() })
const linkedAccount = ref<Account | null>(null)
const vmmModalOpen = ref(false)
const userQuery = ref('')
const userHits = ref<Account[]>([])
const searchingUsers = ref(false)
const photoInput = ref<HTMLInputElement | null>(null)
const transferOpen = ref(false)
const transferQuery = ref('')
const transferTarget = ref<Author | null>(null)
const transferring = ref(false)
const deleteOpen = ref(false)
const deleting = ref(false)
const listNotice = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null

const transferCandidates = computed(() => {
  const current = selected.value?.id
  const term = transferQuery.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (item.id === current) return false
    if (!term) return true
    return `${item.name} ${item.email || ''} ${item.slug || ''}`.toLowerCase().includes(term)
  })
})

const accountLabel = (user?: Account | null) =>
  user?.displayName || user?.username || user?.email || 'Cuenta'

const load = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    const rows = await getAdminNewsAuthors(locale.value, q.value)
    items.value = Array.isArray(rows) ? rows : []
    if (selected.value) {
      const next = items.value.find((item) => item.id === selected.value?.id)
      if (next) pick(next)
      else selected.value = null
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudieron cargar los autores.'
    items.value = []
  } finally {
    loading.value = false
  }
}

const setLocale = (next: 'es' | 'en') => {
  if (locale.value === next) return
  locale.value = next
  selected.value = null
  closeVmmModal()
  closeTransfer()
  closeDelete()
  listNotice.value = ''
  load()
}

const pick = (author: Author) => {
  selected.value = author
  creating.value = false
  notice.value = ''
  copiedTargetLocale.value = null
  closeVmmModal()
  form.value = {
    name: author.name || '',
    bio: author.bio || '',
    website: author.website || '',
    photoUrl: author.photoUrl || '',
    linkedUserId: author.linkedUserId || '',
    socials: {
      x: author.socials?.x || '',
      instagram: author.socials?.instagram || '',
      tiktok: author.socials?.tiktok || '',
      youtube: author.socials?.youtube || '',
      facebook: author.socials?.facebook || '',
      linkedin: author.socials?.linkedin || '',
    },
  }
  linkedAccount.value = author.linkedUserId
    ? { id: author.linkedUserId, displayName: `Cuenta ${author.linkedUserId}` }
    : null
}

const closeEditor = () => {
  selected.value = null
  creating.value = false
  copiedTargetLocale.value = null
  closeVmmModal()
  closeTransfer()
  closeDelete()
}

const openCreate = () => {
  selected.value = null
  creating.value = true
  copiedTargetLocale.value = null
  notice.value = ''
  errorMessage.value = ''
  listNotice.value = ''
  closeVmmModal()
  closeTransfer()
  closeDelete()
  form.value = { name: '', bio: '', website: '', photoUrl: '', linkedUserId: '', socials: emptySocials() }
  linkedAccount.value = null
}

const createAuthor = async () => {
  if (saving.value) return
  const name = form.value.name.trim()
  if (!name) {
    errorMessage.value = 'Escribe el nombre público del autor.'
    return
  }
  saving.value = true
  errorMessage.value = ''
  try {
    const created = await createAdminNewsAuthor({
      locale: locale.value,
      name,
      bio: form.value.bio,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: form.value.socials,
      linkedUserId: form.value.linkedUserId || null,
    })
    creating.value = false
    listNotice.value = `Autor "${name}" creado.`
    await load()
    const next = items.value.find((item) => item.id === String(created?.id))
    if (next) pick(next)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo crear el autor.'
  } finally {
    saving.value = false
  }
}

const copyToOtherLocale = async () => {
  if (!selected.value || copyingLocale.value) return
  const target: 'es' | 'en' = locale.value === 'es' ? 'en' : 'es'
  copyingLocale.value = true
  errorMessage.value = ''
  notice.value = ''
  copiedTargetLocale.value = null
  try {
    // Save current edits first so the other language gets the latest bio/photo/socials.
    await updateAdminNewsAuthor(selected.value.id, {
      locale: locale.value,
      name: form.value.name,
      bio: form.value.bio,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: form.value.socials,
      linkedUserId: form.value.linkedUserId || null,
    })
    const result = await copyAdminNewsAuthorToLocale(selected.value.id, {
      locale: locale.value,
      targetLocale: target,
    })
    const label = target === 'en' ? 'English' : 'Español'
    notice.value =
      result?.action === 'updated'
        ? `Autor sincronizado en la web de ${label}.`
        : `Autor añadido a la web de ${label}.`
    copiedTargetLocale.value = target
    await load()
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : 'No se pudo añadir el autor al otro idioma.'
  } finally {
    copyingLocale.value = false
  }
}

const openTransfer = () => {
  if (!selected.value || !Number(selected.value.postCount || 0)) return
  transferQuery.value = ''
  transferTarget.value = null
  transferOpen.value = true
}

const closeTransfer = () => {
  if (transferring.value) return
  transferOpen.value = false
  transferTarget.value = null
  transferQuery.value = ''
}

const transferPosts = async () => {
  if (!selected.value || !transferTarget.value || transferring.value) return
  transferring.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const result = await transferAdminNewsAuthorPosts(selected.value.id, {
      locale: locale.value,
      toAuthorId: transferTarget.value.id,
    })
    const moved = Number(result?.moved || 0)
    const toName = result?.toName || transferTarget.value.name
    transferOpen.value = false
    transferTarget.value = null
    await load()
    notice.value = `${moved.toLocaleString('es')} noticias pasaron a ${toName}.`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudieron transferir las noticias.'
  } finally {
    transferring.value = false
  }
}

const openDelete = () => {
  if (!selected.value || Number(selected.value.postCount || 0) > 0) return
  deleteOpen.value = true
}

const closeDelete = () => {
  if (deleting.value) return
  deleteOpen.value = false
}

const removeAuthor = async () => {
  if (!selected.value || deleting.value) return
  deleting.value = true
  errorMessage.value = ''
  try {
    const name = selected.value.name
    await deleteAdminNewsAuthor(selected.value.id, locale.value)
    deleteOpen.value = false
    selected.value = null
    listNotice.value = `Autor "${name}" eliminado.`
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo eliminar el autor.'
    deleteOpen.value = false
  } finally {
    deleting.value = false
  }
}

const openVmmModal = () => {
  vmmModalOpen.value = true
  userQuery.value = ''
  userHits.value = []
}

const closeVmmModal = () => {
  vmmModalOpen.value = false
  userQuery.value = ''
  userHits.value = []
  searchingUsers.value = false
}

const searchUsers = async (query: string) => {
  const value = query.trim()
  if (value.length < 2) {
    userHits.value = []
    return
  }
  searchingUsers.value = true
  try {
    const payload = await getAdminUsers({ page: 1, limit: 12, search: value })
    if (userQuery.value.trim() !== value) return
    userHits.value = (payload.items || []).map((user: Record<string, any>) => ({
      id: String(user.id),
      displayName: user.displayName || '',
      username: user.username || '',
      email: user.email || '',
      photoUrl: user.photoUrl || user.photoURL || '',
    }))
  } catch {
    userHits.value = []
  } finally {
    searchingUsers.value = false
  }
}

const linkAccount = (user: Account) => {
  form.value.linkedUserId = user.id
  linkedAccount.value = user
  if (!form.value.name.trim()) form.value.name = accountLabel(user)
  if (!form.value.photoUrl.trim() && user.photoUrl) form.value.photoUrl = user.photoUrl
  closeVmmModal()
}

const unlinkAccount = () => {
  form.value.linkedUserId = ''
  linkedAccount.value = null
}

const viewAsAuthor = () => {
  if (!selected.value || !form.value.linkedUserId) return
  writeAuthorPreview({
    authorId: String(selected.value.id),
    authorName: form.value.name || selected.value.name || 'Autor',
    authorSlug: selected.value.slug || '',
    linkedUserId: form.value.linkedUserId,
    locale: locale.value,
    accountLabel: accountLabel(linkedAccount.value),
  })
  window.location.assign('/es/admin/noticias')
}

const onPhotoPick = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const [file] = input.files || []
  if (!file) return
  uploadingPhoto.value = true
  errorMessage.value = ''
  try {
    const optimized = await compressImageFile(file, { maxEdge: 800, targetBytes: 120_000 })
    const uploaded = await uploadAdminImage('news-file', optimized)
    form.value.photoUrl = uploaded.path || uploaded.url || form.value.photoUrl
  } catch {
    errorMessage.value = 'No se pudo subir la foto.'
  } finally {
    uploadingPhoto.value = false
    input.value = ''
  }
}

const save = async () => {
  if (!selected.value) return
  saving.value = true
  errorMessage.value = ''
  notice.value = ''
  try {
    const saved = await updateAdminNewsAuthor(selected.value.id, {
      locale: locale.value,
      name: form.value.name,
      bio: form.value.bio,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: form.value.socials,
      linkedUserId: form.value.linkedUserId || null,
    })
    notice.value = 'Autor actualizado.'
    selected.value = {
      ...selected.value,
      ...saved,
      linkedUserId: saved.linkedUserId || form.value.linkedUserId || '',
      photoUrl: saved.photoUrl || form.value.photoUrl,
    }
    form.value.linkedUserId = selected.value.linkedUserId || ''
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'No se pudo guardar el autor.'
  } finally {
    saving.value = false
  }
}

watch(userQuery, (value) => {
  if (!vmmModalOpen.value) return
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => searchUsers(value), 280)
})

onMounted(load)
onUnmounted(() => {
  if (searchTimer) clearTimeout(searchTimer)
})
</script>

<template>
  <section class="na-authors" :class="{ 'has-editor': Boolean(selected) || creating }">
    <div class="na-authors-main">
      <div class="na-lang-tabs" role="tablist" aria-label="Idioma de autores">
        <button type="button" role="tab" :aria-selected="locale === 'es'" :class="{ on: locale === 'es' }" @click="setLocale('es')">
          <strong>Español</strong>
          <span>Autores ES</span>
        </button>
        <button type="button" role="tab" :aria-selected="locale === 'en'" :class="{ on: locale === 'en' }" @click="setLocale('en')">
          <strong>English</strong>
          <span>Authors EN</span>
        </button>
      </div>
      <div class="na-toolbar">
        <input v-model="q" class="na-search" type="search" placeholder="Buscar autor" @keydown.enter="load" />
        <button class="na-btn" type="button" @click="load">Buscar</button>
        <button class="na-btn solid" type="button" @click="openCreate">Nuevo autor</button>
      </div>
      <p class="na-help">
        Autores de esta lengua.
        <template v-if="locale === 'en'">Ej. <code>/author/derwynsjose</code> está en English.</template>
        <template v-else>Ej. <code>/es/author/derwyns-diaz</code> está en Español.</template>
      </p>
      <p v-if="listNotice" class="na-count">{{ listNotice }}</p>
      <p v-if="errorMessage && !selected" class="na-error">{{ errorMessage }}</p>
      <p v-else-if="loading" class="na-empty">Cargando autores…</p>
      <p v-else-if="!items.length" class="na-empty">No hay autores en {{ locale === 'en' ? 'English' : 'Español' }}.</p>
      <div v-else class="na-author-grid">
        <button
          v-for="author in items"
          :key="author.id"
          type="button"
          class="na-author-card"
          :class="{ on: selected?.id === author.id }"
          @click="pick(author)"
        >
          <img v-if="author.photoUrl" class="na-author-card-photo" :src="author.photoUrl" alt="" />
          <span v-else class="na-author-card-photo ph">{{ (author.name || 'A').slice(0, 1) }}</span>
          <div class="na-author-card-body">
            <h3>{{ author.name }}</h3>
            <small>{{ author.href || `/${locale === 'en' ? '' : 'es/'}author/${author.slug}` }}</small>
            <div class="na-author-card-meta">
              <span class="na-chip">{{ Number(author.postCount || 0).toLocaleString('es') }} notas</span>
              <span class="na-chip" :class="{ on: Boolean(author.linkedUserId) }">
                {{ author.linkedUserId ? 'VMM' : 'Sin VMM' }}
              </span>
            </div>
          </div>
        </button>
      </div>
    </div>

    <form v-if="selected" class="na-card na-form na-authors-editor" @submit.prevent="save">
      <div class="na-authors-editor-top">
        <div class="na-authors-editor-id">
          <b>{{ selected.name }}</b>
          <small>{{ selected.href }}</small>
        </div>
        <button class="na-btn na-authors-close" type="button" @click="closeEditor">Cerrar</button>
      </div>

      <div class="na-authors-section">
        <div class="na-author-photo-box">
          <img v-if="form.photoUrl" :src="form.photoUrl" :alt="form.name || 'Foto'" />
          <span v-else class="ph">{{ (form.name || 'A').slice(0, 1) }}</span>
          <div class="na-author-photo-copy">
            <strong>Foto del autor</strong>
            <span>Se muestra en el perfil y en las noticias.</span>
            <div class="na-author-photo-actions">
              <button class="na-btn solid" type="button" :disabled="uploadingPhoto" @click="photoInput?.click()">
                {{ uploadingPhoto ? 'Subiendo…' : form.photoUrl ? 'Cambiar' : 'Elegir foto' }}
              </button>
              <button v-if="form.photoUrl" class="na-btn" type="button" @click="form.photoUrl = ''">Quitar</button>
            </div>
          </div>
          <input
            ref="photoInput"
            class="na-hidden-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            @change="onPhotoPick"
          />
        </div>

        <label class="na-field">
          <span>Nombre público</span>
          <input v-model="form.name" type="text" maxlength="250" />
        </label>
        <label class="na-field">
          <span>Bio</span>
          <textarea v-model="form.bio" rows="5" maxlength="2000"></textarea>
        </label>
        <label class="na-field">
          <span>Web</span>
          <input v-model="form.website" type="url" maxlength="300" placeholder="https://" />
        </label>
      </div>

      <div class="na-authors-section">
        <div class="na-authors-section-head">
          <strong>Redes sociales</strong>
        </div>
        <p class="na-help">Se muestran en el perfil del autor. Pega la URL completa (https://…).</p>
        <label class="na-field">
          <span>X (Twitter)</span>
          <input v-model="form.socials.x" type="url" maxlength="300" placeholder="https://x.com/usuario" />
        </label>
        <label class="na-field">
          <span>Instagram</span>
          <input v-model="form.socials.instagram" type="url" maxlength="300" placeholder="https://instagram.com/usuario" />
        </label>
        <label class="na-field">
          <span>TikTok</span>
          <input v-model="form.socials.tiktok" type="url" maxlength="300" placeholder="https://tiktok.com/@usuario" />
        </label>
        <label class="na-field">
          <span>YouTube</span>
          <input v-model="form.socials.youtube" type="url" maxlength="300" placeholder="https://youtube.com/@canal" />
        </label>
        <label class="na-field">
          <span>Facebook</span>
          <input v-model="form.socials.facebook" type="url" maxlength="300" placeholder="https://facebook.com/pagina" />
        </label>
        <label class="na-field">
          <span>LinkedIn</span>
          <input v-model="form.socials.linkedin" type="url" maxlength="300" placeholder="https://linkedin.com/in/usuario" />
        </label>
      </div>

      <div class="na-authors-section na-authors-vmm">
        <div class="na-authors-section-head">
          <strong>Cuenta Music Mundial</strong>
          <span class="na-chip" :class="{ on: Boolean(form.linkedUserId) }">
            {{ form.linkedUserId ? 'Vinculada' : 'Sin vínculo' }}
          </span>
        </div>
        <p class="na-help">
          Login para redactar. La noticia firma con el nombre del autor de arriba, no con el de la cuenta.
        </p>
        <div v-if="form.linkedUserId" class="na-author-chip na-vmm-linked">
          <img v-if="linkedAccount?.photoUrl" :src="linkedAccount.photoUrl" alt="" />
          <span v-else class="ph">V</span>
          <div>
            <b>{{ accountLabel(linkedAccount) }}</b>
            <small>{{ linkedAccount?.email || `ID ${form.linkedUserId}` }}</small>
          </div>
        </div>
        <div class="na-author-photo-actions na-authors-vmm-actions">
          <button class="na-btn solid" type="button" @click="openVmmModal">
            {{ form.linkedUserId ? 'Cambiar cuenta' : 'Vincular cuenta' }}
          </button>
          <button v-if="form.linkedUserId" class="na-btn" type="button" @click="unlinkAccount">Quitar vínculo</button>
          <button
            v-if="form.linkedUserId"
            class="na-btn"
            type="button"
            title="Ver el panel solo con Noticias, como esa cuenta"
            @click="viewAsAuthor"
          >
            Ver como redactor
          </button>
        </div>
      </div>

      <div class="na-authors-section">
        <div class="na-authors-section-head">
          <strong>Web en {{ locale === 'es' ? 'English' : 'Español' }}</strong>
        </div>
        <p class="na-help">
          Este autor está en {{ locale === 'es' ? 'Español' : 'English' }}. Añádelo o sincroniza su foto, bio, redes y cuenta VMM en la web de {{ locale === 'es' ? 'English' : 'Español' }} con un clic.
        </p>
        <div class="na-author-photo-actions">
          <button
            class="na-btn solid"
            type="button"
            :disabled="copyingLocale || saving"
            @click="copyToOtherLocale"
          >
            {{
              copyingLocale
                ? 'Copiando…'
                : locale === 'es'
                  ? 'Añadir a la web de English'
                  : 'Añadir a la web de Español'
            }}
          </button>
          <button
            v-if="copiedTargetLocale"
            class="na-btn"
            type="button"
            @click="setLocale(copiedTargetLocale)"
          >
            Ir a {{ copiedTargetLocale === 'en' ? 'English' : 'Español' }}
          </button>
        </div>
      </div>

      <div class="na-authors-section">
        <div class="na-authors-section-head">
          <strong>Noticias de este autor</strong>
          <span class="na-chip">{{ Number(selected.postCount || 0).toLocaleString('es') }} notas</span>
        </div>
        <p class="na-help">
          Si no tiene noticias, puedes eliminarlo. Si tiene, primero transfiérelas a otro autor.
        </p>
        <div class="na-author-photo-actions">
          <button
            class="na-btn"
            type="button"
            :disabled="!Number(selected.postCount || 0) || transferring"
            @click="openTransfer"
          >
            Transferir noticias
          </button>
          <button
            class="na-btn danger"
            type="button"
            :disabled="Number(selected.postCount || 0) > 0 || deleting"
            @click="openDelete"
          >
            Eliminar autor
          </button>
        </div>
      </div>

      <div class="na-authors-footer">
        <button class="na-btn solid" type="submit" :disabled="saving">{{ saving ? 'Guardando…' : 'Guardar' }}</button>
        <a v-if="selected.href" class="na-btn" :href="selected.href" target="_blank" rel="noopener">Ver perfil</a>
      </div>
      <p v-if="notice" class="na-count">{{ notice }}</p>
      <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
    </form>

    <form v-else-if="creating" class="na-card na-form na-authors-editor" @submit.prevent="createAuthor">
      <div class="na-authors-editor-top">
        <div class="na-authors-editor-id">
          <b>Nuevo autor</b>
          <small>Se crea en {{ locale === 'en' ? 'English' : 'Español' }}</small>
        </div>
        <button class="na-btn na-authors-close" type="button" @click="closeEditor">Cancelar</button>
      </div>

      <div class="na-authors-section">
        <div class="na-author-photo-box">
          <img v-if="form.photoUrl" :src="form.photoUrl" :alt="form.name || 'Foto'" />
          <span v-else class="ph">{{ (form.name || 'A').slice(0, 1) }}</span>
          <div class="na-author-photo-copy">
            <strong>Foto del autor</strong>
            <span>Se muestra en el perfil y en las noticias.</span>
            <div class="na-author-photo-actions">
              <button class="na-btn solid" type="button" :disabled="uploadingPhoto" @click="photoInput?.click()">
                {{ uploadingPhoto ? 'Subiendo…' : form.photoUrl ? 'Cambiar' : 'Elegir foto' }}
              </button>
              <button v-if="form.photoUrl" class="na-btn" type="button" @click="form.photoUrl = ''">Quitar</button>
            </div>
          </div>
          <input
            ref="photoInput"
            class="na-hidden-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            @change="onPhotoPick"
          />
        </div>

        <label class="na-field">
          <span>Nombre público</span>
          <input v-model="form.name" type="text" maxlength="250" required />
        </label>
        <label class="na-field">
          <span>Bio</span>
          <textarea v-model="form.bio" rows="5" maxlength="2000"></textarea>
        </label>
        <label class="na-field">
          <span>Web</span>
          <input v-model="form.website" type="url" maxlength="300" placeholder="https://" />
        </label>
      </div>

      <div class="na-authors-section">
        <div class="na-authors-section-head">
          <strong>Redes sociales (opcional)</strong>
        </div>
        <label class="na-field">
          <span>X (Twitter)</span>
          <input v-model="form.socials.x" type="url" maxlength="300" placeholder="https://x.com/usuario" />
        </label>
        <label class="na-field">
          <span>Instagram</span>
          <input v-model="form.socials.instagram" type="url" maxlength="300" placeholder="https://instagram.com/usuario" />
        </label>
        <label class="na-field">
          <span>TikTok</span>
          <input v-model="form.socials.tiktok" type="url" maxlength="300" placeholder="https://tiktok.com/@usuario" />
        </label>
        <label class="na-field">
          <span>YouTube</span>
          <input v-model="form.socials.youtube" type="url" maxlength="300" placeholder="https://youtube.com/@canal" />
        </label>
        <label class="na-field">
          <span>Facebook</span>
          <input v-model="form.socials.facebook" type="url" maxlength="300" placeholder="https://facebook.com/pagina" />
        </label>
        <label class="na-field">
          <span>LinkedIn</span>
          <input v-model="form.socials.linkedin" type="url" maxlength="300" placeholder="https://linkedin.com/in/usuario" />
        </label>
      </div>

      <div class="na-authors-section na-authors-vmm">
        <div class="na-authors-section-head">
          <strong>Cuenta Music Mundial (opcional)</strong>
          <span class="na-chip" :class="{ on: Boolean(form.linkedUserId) }">
            {{ form.linkedUserId ? 'Vinculada' : 'Sin vínculo' }}
          </span>
        </div>
        <div v-if="form.linkedUserId" class="na-author-chip na-vmm-linked">
          <img v-if="linkedAccount?.photoUrl" :src="linkedAccount.photoUrl" alt="" />
          <span v-else class="ph">V</span>
          <div>
            <b>{{ accountLabel(linkedAccount) }}</b>
            <small>{{ linkedAccount?.email || `ID ${form.linkedUserId}` }}</small>
          </div>
        </div>
        <div class="na-author-photo-actions na-authors-vmm-actions">
          <button class="na-btn solid" type="button" @click="openVmmModal">
            {{ form.linkedUserId ? 'Cambiar cuenta' : 'Vincular cuenta' }}
          </button>
          <button v-if="form.linkedUserId" class="na-btn" type="button" @click="unlinkAccount">Quitar vínculo</button>
        </div>
      </div>

      <div class="na-authors-footer">
        <button class="na-btn solid" type="submit" :disabled="saving">{{ saving ? 'Creando…' : 'Crear autor' }}</button>
      </div>
      <p v-if="errorMessage" class="na-error">{{ errorMessage }}</p>
    </form>

    <div v-if="vmmModalOpen" class="na-modal" @click.self="closeVmmModal">
      <div class="na-modal-card na-vmm-modal" role="dialog" aria-modal="true" aria-labelledby="na-vmm-title">
        <div class="na-modal-head">
          <h2 id="na-vmm-title">Buscar cuenta VMM</h2>
          <button class="na-modal-close" type="button" aria-label="Cerrar" @click="closeVmmModal">×</button>
        </div>
        <p class="na-help">Elige la cuenta de login. El nombre público del autor no se cambia.</p>
        <input
          v-model="userQuery"
          class="na-search"
          type="search"
          placeholder="Buscar cuenta…"
          autocomplete="off"
          autofocus
        />
        <p v-if="searchingUsers" class="na-help">Buscando…</p>
        <p v-else-if="userQuery.trim().length >= 2 && !userHits.length" class="na-empty">Sin resultados.</p>
        <div v-else-if="userHits.length" class="na-vmm-hits">
          <button v-for="hit in userHits" :key="hit.id" type="button" @click="linkAccount(hit)">
            <img v-if="hit.photoUrl" :src="hit.photoUrl" alt="" />
            <span v-else class="ph">{{ accountLabel(hit).slice(0, 1) }}</span>
            <span>
              <b>{{ accountLabel(hit) }}</b>
              <small>{{ hit.email || (hit.username ? `@${hit.username}` : `ID ${hit.id}`) }}</small>
            </span>
          </button>
        </div>
      </div>
    </div>
    <div v-if="transferOpen && selected" class="na-modal" @click.self="closeTransfer">
      <div class="na-modal-card na-author-picker" role="dialog" aria-modal="true" aria-labelledby="na-transfer-title">
        <div class="na-modal-head">
          <h2 id="na-transfer-title">Transferir noticias</h2>
          <button class="na-modal-close" type="button" aria-label="Cerrar" :disabled="transferring" @click="closeTransfer">×</button>
        </div>
        <p class="na-help">
          {{ Number(selected.postCount || 0).toLocaleString('es') }} noticias de <b>{{ selected.name }}</b>
          pasarán al autor que elijas.
          Solo se pueden pasar a autores del mismo idioma ({{ locale === 'en' ? 'English' : 'Español' }}).
        </p>
        <input v-model="transferQuery" class="na-author-search" type="search" placeholder="Buscar autor de destino…" />
        <p v-if="!transferCandidates.length" class="na-help">No hay otro autor que coincida.</p>
        <div v-else class="na-author-grid">
          <button
            v-for="author in transferCandidates"
            :key="author.id"
            type="button"
            class="na-author-card"
            :class="{ on: transferTarget?.id === author.id }"
            :disabled="transferring"
            @click="transferTarget = author"
          >
            <img v-if="author.photoUrl" class="na-author-card-photo" :src="author.photoUrl" alt="" />
            <span v-else class="na-author-card-photo ph">{{ (author.name || 'A').slice(0, 1) }}</span>
            <div class="na-author-card-body">
              <h3>{{ author.name }}</h3>
              <small>{{ author.email || 'Sin correo' }}</small>
              <div class="na-author-card-meta">
                <span class="na-chip">{{ Number(author.postCount || 0).toLocaleString('es') }} notas</span>
              </div>
            </div>
          </button>
        </div>
        <div class="na-form-actions" style="margin-top: 14px">
          <button class="na-btn" type="button" :disabled="transferring" @click="closeTransfer">Cancelar</button>
          <button class="na-btn solid" type="button" :disabled="!transferTarget || transferring" @click="transferPosts">
            {{
              transferring
                ? 'Transfiriendo…'
                : transferTarget
                  ? `Pasar a ${transferTarget.name}`
                  : 'Elige un autor'
            }}
          </button>
        </div>
      </div>
    </div>
    <div v-if="deleteOpen && selected" class="na-modal" @click.self="closeDelete">
      <div class="na-modal-card" role="dialog" aria-modal="true" aria-labelledby="na-delete-author-title">
        <h3 id="na-delete-author-title">¿Eliminar a {{ selected.name }}?</h3>
        <p>No tiene noticias. Se borra el autor de esta lengua. La cuenta de Music Mundial, si está vinculada, no se borra.</p>
        <div class="na-form-actions" style="margin-top: 8px">
          <button type="button" class="na-btn" :disabled="deleting" @click="closeDelete">Cancelar</button>
          <button type="button" class="na-btn danger" :disabled="deleting" @click="removeAuthor">
            {{ deleting ? 'Eliminando…' : 'Sí, eliminar autor' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
