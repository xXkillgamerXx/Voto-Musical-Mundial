import { createI18n } from 'vue-i18n'
import en from './locales/en'
import es from './locales/es'
import { localeFromPath, syncLocalizedLocation } from '../utils/localizedRoutes'

export const DEFAULT_LOCALE = 'en'
export const LOCALE_STORAGE_KEY = 'vmm-locale'

export const availableLocales = [
  { code: 'en', labelKey: 'common.language.english' },
  { code: 'es', labelKey: 'common.language.spanish' },
]

const getStoredLocale = () => {
  if (typeof window === 'undefined') {
    return DEFAULT_LOCALE
  }

  // 1. Explicit ?lang=es|en (e.g. arriving from News header/footer in ES or EN)
  try {
    const url = new URL(window.location.href)
    const queryLang = String(url.searchParams.get('lang') || '').trim().toLowerCase()
    if (availableLocales.some((locale) => locale.code === queryLang)) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, queryLang)
      url.searchParams.delete('lang')
      const cleanUrl = `${url.pathname}${url.search}${url.hash}`
      window.history.replaceState({}, '', cleanUrl)
      return queryLang
    }
  } catch {
    // ignore URL parse issues
  }

  // 2. Explicit localized URL (/votacion/..., /votaciones vs /poll/..., /polls)
  const fromPath = localeFromPath(window.location.pathname)
  if (fromPath && availableLocales.some((locale) => locale.code === fromPath)) {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, fromPath)
    return fromPath
  }

  const storedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY)

  return availableLocales.some((locale) => locale.code === storedLocale)
    ? storedLocale
    : DEFAULT_LOCALE
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: getStoredLocale(),
  fallbackLocale: DEFAULT_LOCALE,
  messages: {
    es,
    en,
  },
})

export const setLocale = (locale) => {
  if (!availableLocales.some((item) => item.code === locale)) {
    return
  }

  i18n.global.locale.value = locale
  window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  document.documentElement.lang = locale
  syncLocalizedLocation(locale)
}

export const translate = (...args) => i18n.global.t(...args)

document.documentElement.lang = i18n.global.locale.value
