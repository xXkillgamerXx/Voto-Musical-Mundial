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
import {
  getSocialIconPath,
  getSocialPreset,
  SOCIAL_ICON_PRESETS,
  socialItemsFromPayload,
  socialItemsToPayload,
  type AuthorSocialItem,
  type AuthorSocialsPayload,
  type SocialIconKey,
} from '../lib/socialIcons'

type Author = {
  id: string
  name: string
  email?: string
  slug?: string
  bio?: string
  shortBio?: string
  jobTitle?: string
  photoUrl?: string
  website?: string
  socials?: AuthorSocialsPayload
  sameAs?: string[]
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
const form = ref({
  name: '',
  slug: '',
  bio: '',
  shortBio: '',
  jobTitle: '',
  website: '',
  photoUrl: '',
  linkedUserId: '',
  socialItems: [] as AuthorSocialItem[],
})
const socialModalOpen = ref(false)
const socialEditIndex = ref<number | null>(null)
const socialDraft = ref<{ icon: SocialIconKey; label: string; url: string }>({
  icon: 'instagram',
  label: 'Instagram',
  url: '',
})
const socialDraftError = ref('')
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
  closeSocialModal()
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
  closeSocialModal()
  form.value = {
    name: author.name || '',
    slug: author.slug || '',
    bio: author.bio || '',
    shortBio: author.shortBio || '',
    jobTitle: author.jobTitle || '',
    website: author.website || '',
    photoUrl: author.photoUrl || '',
    linkedUserId: author.linkedUserId || '',
    socialItems: socialItemsFromPayload(author.socials),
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
  closeSocialModal()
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
  closeSocialModal()
  closeTransfer()
  closeDelete()
  form.value = {
    name: '',
    slug: '',
    bio: '',
    shortBio: '',
    jobTitle: '',
    website: '',
    photoUrl: '',
    linkedUserId: '',
    socialItems: [],
  }
  linkedAccount.value = null
}

const openAddSocial = () => {
  socialEditIndex.value = null
  socialDraftError.value = ''
  socialDraft.value = { icon: 'instagram', label: 'Instagram', url: '' }
  socialModalOpen.value = true
}

const openEditSocial = (index: number) => {
  const item = form.value.socialItems[index]
  if (!item) return
  socialEditIndex.value = index
  socialDraftError.value = ''
  socialDraft.value = { icon: item.icon, label: item.label, url: item.url }
  socialModalOpen.value = true
}

const closeSocialModal = () => {
  socialModalOpen.value = false
  socialEditIndex.value = null
  socialDraftError.value = ''
}

const pickSocialIcon = (key: SocialIconKey) => {
  const prevPreset = getSocialPreset(socialDraft.value.icon)
  const nextPreset = getSocialPreset(key)
  const currentLabel = socialDraft.value.label.trim()
  const shouldUpdateLabel = !currentLabel || currentLabel === prevPreset.label || currentLabel === 'X'
  socialDraft.value.icon = key
  if (shouldUpdateLabel) socialDraft.value.label = nextPreset.key === 'x' ? 'X' : nextPreset.label
}

const confirmSocialModal = () => {
  let url = socialDraft.value.url.trim()
  if (!url) {
    socialDraftError.value = 'Pega el enlace de la red social.'
    return
  }
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`
  try {
    const parsed = new URL(url)
    if (!parsed.hostname || !parsed.hostname.includes('.')) throw new Error('invalid')
  } catch {
    socialDraftError.value = 'Escribe una URL válida (por ejemplo https://instagram.com/usuario).'
    return
  }
  const preset = getSocialPreset(socialDraft.value.icon)
  const label = socialDraft.value.label.trim().slice(0, 40) || (preset.key === 'x' ? 'X' : preset.label)
  const nextItem: AuthorSocialItem = { icon: preset.key, label, url }
  if (socialEditIndex.value !== null && form.value.socialItems[socialEditIndex.value]) {
    form.value.socialItems.splice(socialEditIndex.value, 1, nextItem)
  } else {
    form.value.socialItems.push(nextItem)
  }
  closeSocialModal()
}

const removeSocial = (index: number) => {
  form.value.socialItems.splice(index, 1)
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
      shortBio: form.value.shortBio,
      jobTitle: form.value.jobTitle,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: socialItemsToPayload(form.value.socialItems),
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
      slug: form.value.slug,
      bio: form.value.bio,
      shortBio: form.value.shortBio,
      jobTitle: form.value.jobTitle,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: socialItemsToPayload(form.value.socialItems),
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
      slug: form.value.slug,
      bio: form.value.bio,
      shortBio: form.value.shortBio,
      jobTitle: form.value.jobTitle,
      website: form.value.website,
      photoUrl: form.value.photoUrl,
      socials: socialItemsToPayload(form.value.socialItems),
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
        <template v-if="locale === 'en'">Ej. <code>/author/en/derwynsjose</code> está en English.</template>
        <template v-else>Ej. <code>/author/es/derwyns-diaz</code> está en Español.</template>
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
            <small>{{ author.href || `/author/${locale}/${author.slug}` }}</small>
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
          <span>Slug (URL del perfil)</span>
          <input
            v-model="form.slug"
            type="text"
            maxlength="60"
            autocomplete="off"
            spellcheck="false"
            placeholder="jordan-alvarez"
          />
          <small class="na-help">
            URL pública: <code>/author/{{ locale }}/{{ form.slug || 'slug' }}</code>. Solo minúsculas, números y guiones.
            El slug es por idioma: para que español e inglés compartan URL, usa el mismo en ambos.
          </small>
        </label>
        <label class="na-field">
          <span>Cargo (jobTitle)</span>
          <input
            v-model="form.jobTitle"
            type="text"
            maxlength="120"
            placeholder="Senior Entertainment Writer"
          />
          <small class="na-help">Sale en el JSON-LD Person de cada nota. Ej. Editor, Redactor, Correspondent.</small>
        </label>
        <label class="na-field">
          <span>Bio corta (E-E-A-T, máx. 300)</span>
          <textarea v-model="form.shortBio" rows="3" maxlength="300"></textarea>
          <small class="na-help">Descripción corta para schema.org Person.description. Si está vacía, se usa un recorte de la bio.</small>
        </label>
        <label class="na-field">
          <span>Bio</span>
          <textarea v-model="form.bio" rows="5" maxlength="2000"></textarea>
        </label>
        <label class="na-field">
          <span>Sitio personal</span>
          <input v-model="form.website" type="url" maxlength="300" placeholder="https://" />
        </label>
      </div>

      <div class="na-authors-section">
        <div class="na-authors-section-head">
          <strong>Redes / sameAs</strong>
          <button class="na-btn solid" type="button" @click="openAddSocial">+ Agregar red social</button>
        </div>
        <p class="na-help">
          LinkedIn, X, Instagram, Muck Rack u otras. Estas URLs alimentan Person.sameAs en notas y en la página del autor.
        </p>
        <p v-if="!form.socialItems.length" class="na-help">
          Aún no hay redes sociales. Pulsa “+ Agregar red social” para añadir una.
        </p>
        <ul v-else class="na-social-list">
          <li v-for="(item, index) in form.socialItems" :key="`${item.icon}-${index}`" class="na-social-row">
            <span class="na-social-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" :d="getSocialIconPath(item.icon)" />
              </svg>
            </span>
            <div class="na-social-copy">
              <b>{{ item.label }}</b>
              <small>{{ item.url }}</small>
            </div>
            <div class="na-social-btns">
              <button class="na-btn" type="button" @click="openEditSocial(index)">Editar</button>
              <button class="na-btn danger" type="button" @click="removeSocial(index)">Quitar</button>
            </div>
          </li>
        </ul>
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
          <button class="na-btn solid" type="button" @click="openAddSocial">+ Agregar red social</button>
        </div>
        <p v-if="!form.socialItems.length" class="na-help">
          Aún no hay redes sociales. Pulsa “+ Agregar red social” para añadir una.
        </p>
        <ul v-else class="na-social-list">
          <li v-for="(item, index) in form.socialItems" :key="`${item.icon}-${index}`" class="na-social-row">
            <span class="na-social-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" :d="getSocialIconPath(item.icon)" />
              </svg>
            </span>
            <div class="na-social-copy">
              <b>{{ item.label }}</b>
              <small>{{ item.url }}</small>
            </div>
            <div class="na-social-btns">
              <button class="na-btn" type="button" @click="openEditSocial(index)">Editar</button>
              <button class="na-btn danger" type="button" @click="removeSocial(index)">Quitar</button>
            </div>
          </li>
        </ul>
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
    <div v-if="socialModalOpen" class="na-modal" @click.self="closeSocialModal">
      <div class="na-modal-card na-social-modal" role="dialog" aria-modal="true" aria-labelledby="na-social-title">
        <div class="na-modal-head">
          <h2 id="na-social-title">{{ socialEditIndex !== null ? 'Editar red social' : 'Agregar red social' }}</h2>
          <button class="na-modal-close" type="button" aria-label="Cerrar" @click="closeSocialModal">×</button>
        </div>
        <div class="na-social-picker-wrap">
          <span class="na-social-picker-label">Elige el icono</span>
          <div class="na-social-picker" role="radiogroup" aria-label="Icono de red social">
            <button
              v-for="preset in SOCIAL_ICON_PRESETS"
              :key="preset.key"
              type="button"
              class="na-social-pick"
              :class="{ on: socialDraft.icon === preset.key }"
              @click="pickSocialIcon(preset.key)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" :d="preset.path" />
              </svg>
              <span>{{ preset.key === 'x' ? 'X' : preset.label }}</span>
            </button>
          </div>
        </div>
        <label class="na-field">
          <span>Nombre visible</span>
          <input v-model="socialDraft.label" type="text" maxlength="40" placeholder="Ej. Instagram" />
        </label>
        <label class="na-field">
          <span>Enlace (URL)</span>
          <input
            v-model="socialDraft.url"
            type="url"
            maxlength="300"
            :placeholder="getSocialPreset(socialDraft.icon).placeholder"
            @keydown.enter.prevent="confirmSocialModal"
          />
        </label>
        <p v-if="socialDraftError" class="na-error">{{ socialDraftError }}</p>
        <div class="na-form-actions" style="margin-top: 8px">
          <button class="na-btn" type="button" @click="closeSocialModal">Cancelar</button>
          <button class="na-btn solid" type="button" @click="confirmSocialModal">
            {{ socialEditIndex !== null ? 'Guardar cambio' : 'Agregar red' }}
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

<style scoped>
.na-social-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.na-social-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--input);
}
.na-social-icon {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  background: var(--card);
  border: 1px solid var(--line);
  color: var(--ink);
}
.na-social-icon svg {
  width: 16px;
  height: 16px;
}
.na-social-copy {
  min-width: 0;
  flex: 1;
  display: grid;
  gap: 2px;
}
.na-social-copy b {
  font-size: 13px;
  color: var(--ink);
}
.na-social-copy small {
  font-size: 12px;
  color: var(--sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.na-social-btns {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.na-social-modal {
  width: min(560px, 100%);
  display: grid;
  gap: 14px;
}
.na-social-picker-wrap {
  display: grid;
  gap: 8px;
}
.na-social-picker-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--sub);
}
.na-social-picker {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.na-social-pick {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 6px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--input);
  color: var(--ink);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.na-social-pick svg {
  width: 18px;
  height: 18px;
}
.na-social-pick:hover {
  border-color: var(--blue);
}
.na-social-pick.on {
  border-color: var(--blue);
  background: color-mix(in srgb, var(--blue) 16%, var(--card));
  color: var(--blue);
}
@media (max-width: 560px) {
  .na-social-picker {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
