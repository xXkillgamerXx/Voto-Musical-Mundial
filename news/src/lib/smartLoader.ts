import { onUnmounted, ref, watch, type Ref } from 'vue'

/**
 * Only show a loading skeleton if loading actually takes longer than `delayMs`.
 * Fast responses (cache / fast API) paint directly without a pointless loader flash.
 */
export function useDelayedLoading(loading: Ref<boolean>, delayMs = 380): Ref<boolean> {
  const visible = ref(false)
  let timer: ReturnType<typeof setTimeout> | null = null

  const clear = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  watch(
    loading,
    (active) => {
      clear()
      if (!active) {
        visible.value = false
        return
      }
      timer = setTimeout(() => {
        timer = null
        if (loading.value) visible.value = true
      }, delayMs)
    },
    { immediate: true },
  )

  onUnmounted(clear)
  return visible
}

export function readLocalCache<T>(key: string, maxAgeMs: number): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { ts?: number; data?: T }
    if (!parsed || typeof parsed.ts !== 'number' || parsed.data === undefined) return null
    if (Date.now() - parsed.ts > maxAgeMs) return null
    return parsed.data
  } catch {
    return null
  }
}

export function writeLocalCache<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }))
  } catch {
    // Ignore quota / private-mode errors
  }
}

export function removeLocalCache(key: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage errors
  }
}

const memoryCache = new Map<string, { ts: number; data: unknown }>()
const MAX_MEMORY_ENTRIES = 24

export function readMemoryCache<T>(key: string, maxAgeMs: number): T | null {
  const entry = memoryCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.ts > maxAgeMs) {
    memoryCache.delete(key)
    return null
  }
  return entry.data as T
}

export function writeMemoryCache<T>(key: string, data: T): void {
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value
    if (oldest !== undefined) memoryCache.delete(oldest)
  }
  memoryCache.set(key, { ts: Date.now(), data })
}
