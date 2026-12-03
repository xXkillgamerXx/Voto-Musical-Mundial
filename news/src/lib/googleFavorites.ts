const SCRIPT_SRC = 'https://news.google.com/swg/js/v1/publisher.js'

type PreferredSourceApi = {
  init: (opts?: { theme?: 'light' | 'dark'; lang?: string }) => void
  addPreferredSource: () => void
}

type PreferredSourceQueue = {
  push: (...cbs: Array<(api: PreferredSourceApi) => void>) => void
  ready?: () => Promise<PreferredSourceApi>
  api?: PreferredSourceApi
}

declare global {
  interface Window {
    PREFERRED_SOURCE?: PreferredSourceQueue | Array<(api: PreferredSourceApi) => void>
  }
}

let loading: Promise<PreferredSourceApi> | null = null

function currentTheme(): 'light' | 'dark' {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

export function loadGoogleFavorites(): Promise<PreferredSourceApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('window unavailable'))
  }

  const existing = window.PREFERRED_SOURCE
  if (existing && !Array.isArray(existing)) {
    if (existing.api) return Promise.resolve(existing.api)
    if (existing.ready) return existing.ready()
  }

  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const queue = (window.PREFERRED_SOURCE = window.PREFERRED_SOURCE || []) as Array<
        (api: PreferredSourceApi) => void
      >
      queue.push((api) => resolve(api))

      if (!document.querySelector(`script[src="${SCRIPT_SRC}"]`)) {
        const script = document.createElement('script')
        script.async = true
        script.src = SCRIPT_SRC
        script.setAttribute('preferred-sources-control', 'manual')
        script.onerror = () => {
          loading = null
          reject(new Error('Failed to load Google favorites script'))
        }
        document.head.appendChild(script)
      }
    })
  }

  return loading
}

export async function mountGoogleFavoritesButtons(opts?: {
  theme?: 'light' | 'dark'
  lang?: string
}): Promise<void> {
  const api = await loadGoogleFavorites()
  api.init({
    theme: opts?.theme || currentTheme(),
    ...(opts?.lang ? { lang: opts.lang } : {}),
  })
}
