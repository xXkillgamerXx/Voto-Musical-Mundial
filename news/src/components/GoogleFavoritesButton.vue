<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { mountGoogleFavoritesButtons } from '../lib/googleFavorites'

const props = defineProps<{ locale?: string }>()

const host = ref<HTMLElement | null>(null)
const ready = ref(false)

const resolveTheme = (): 'light' | 'dark' =>
  document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'

const resolveLang = () => (props.locale === 'es' ? 'es' : 'en')

const renderButton = async () => {
  await nextTick()
  const el = host.value
  if (!el) return

  const theme = resolveTheme()
  const lang = resolveLang()
  ready.value = false
  el.replaceChildren()
  el.removeAttribute('data-initialized')
  el.setAttribute('google-add-preferred-source-btn', '')
  el.setAttribute('data-theme', theme)
  el.setAttribute('data-lang', lang)

  try {
    await mountGoogleFavoritesButtons({ theme, lang })
    ready.value = el.hasAttribute('data-initialized') || el.childElementCount > 0
  } catch {
    ready.value = false
  }
}

onMounted(renderButton)
watch(() => props.locale, renderButton)
</script>

<template>
  <div class="google-favorites-wrap">
    <div ref="host"></div>
    <a
      v-if="!ready"
      class="google-favorites-fallback"
      href="https://www.google.com/preferences/favorites?q=musicmundial.com"
      target="_blank"
      rel="noopener noreferrer"
    >
      {{ locale === 'es' ? 'Añadir a favoritos' : 'Add to favorites' }}
    </a>
  </div>
</template>
