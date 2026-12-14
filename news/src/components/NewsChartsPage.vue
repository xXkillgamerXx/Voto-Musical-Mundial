<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { t } from '../lib/copy'
import { markNewsSpaReady } from '../lib/ssrHandoff'
import { CHART_BOARD_FROM_SLUG, CHART_BOARD_IDS, chartBoardSlug } from '../lib/news'
import { applyNewsSeo } from '../lib/seo'
import { withLocale } from '../lib/locale'

type ChartTrack = Record<string, any>

type ChartPack = {
  date?: string | null
  week?: string | null
  scrapedAt?: string | null
  count?: number
  note?: string
  country?: string | null
  code?: string | null
  chart?: string | null
  tracks: ChartTrack[]
}

type ChartsData = {
  daily: ChartPack
  listeners: ChartPack
  latest: ChartPack
  trending: ChartPack
  insights: ChartPack
  radio: ChartPack
}

type CountryMeta = { code: string; country: string; date?: string | null; count?: number }

type BoardColumn =
  | 'move'
  | 'days'
  | 'peak'
  | 'streams'
  | 'streamsPlus'
  | 'spins'
  | 'audience'
  | 'listeners'
  | 'views'
  | 'likes'
  | 'countries'
  | 'market'
  | 'last'

type Board = {
  id: string
  kicker: string
  title: string
  description: string
  banner: string
  family: 'spotify' | 'youtube' | 'radio'
  hasCountry?: boolean
  hasWeek?: boolean
  wide?: boolean
  roundThumb?: boolean
  columns: BoardColumn[]
  pack: ChartPack
  metric: (track: ChartTrack) => number
  artist: (track: ChartTrack) => string
  titleOf: (track: ChartTrack) => string
  sub: (track: ChartTrack) => string
  positionOf?: (track: ChartTrack, index: number) => number
}

const props = defineProps<{ locale?: string; board?: string }>()
const loc = computed(() => (props.locale === 'es' ? 'es' : 'en'))
const loading = ref(true)
const countryLoading = ref(false)
const error = ref('')
const data = ref<ChartsData | null>(null)
const normalizeBoard = (value?: string | null) =>
  value && CHART_BOARD_IDS.has(value) ? value : 'radio'
const activeBoard = ref(normalizeBoard(props.board))
const countryCode = ref('global')
const countryPack = ref<ChartPack | null>(null)
const countryError = ref('')
const countryOpen = ref(false)
const countryQuery = ref('')
const availableCountries = ref<CountryMeta[]>([])
const packedCountries = ref<CountryMeta[]>([])
const countryCache = new Map<string, ChartPack>()
const chartsSlot = globalThis as { __mmCharts?: { at: number; data: ChartsData } }
const CHARTS_MEMORY_MS = 5 * 60 * 1000
const BOARD_PACK_KEY: Record<string, keyof ChartsData> = {
  radio: 'radio',
  spotify: 'daily',
  listeners: 'listeners',
  youtube: 'latest',
  trending: 'trending',
  countries: 'insights',
}
const emptyCharts = (): ChartsData => ({
  daily: { tracks: [] },
  listeners: { tracks: [] },
  latest: { tracks: [] },
  trending: { tracks: [] },
  insights: { tracks: [] },
  radio: { tracks: [] },
})
const countryBtn = ref<HTMLElement | null>(null)
const selectedWeek = ref('')
const INITIAL_SIZE = 12
const PAGE_SIZE = 8
const visibleCount = ref(INITIAL_SIZE)
/** Filled covers for tracks that arrived without coverUrl (Radio / gaps). */
const coverOverrides = ref<Record<string, string>>({})
const coverLookupDone = new Set<string>()
let onHashChange: (() => void) | null = null

const eqBars = Array.from({ length: 48 }, (_, i) => ({
  h: `${18 + Math.round((Math.sin(i * 0.45) + 1) * 25 + ((i * 17) % 28))}px`,
  d: `${0.7 + ((i * 13) % 18) / 10}s`,
  delay: `${-((i * 7) % 30) / 10}s`,
}))

const fmt = computed(() => new Intl.NumberFormat(loc.value === 'es' ? 'es' : 'en-US'))
const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthsEs = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

const niceDate = (iso?: string | null) => {
  if (!iso) return t(loc.value, 'chartsUpdated')
  const parts = String(iso).slice(0, 10).split('-').map(Number)
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return String(iso)
  const months = loc.value === 'es' ? monthsEs : monthsEn
  return `${months[parts[1] - 1]} ${parts[2]}, ${parts[0]}`
}

const niceDateTime = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return niceDate(iso)
  return new Intl.DateTimeFormat(loc.value === 'es' ? 'es' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(d)
}

const formatWeekLabel = (week?: string | null, dateIso?: string | null) => {
  if (!week) return dateIso ? niceDate(dateIso) : '—'
  const year = dateIso ? String(dateIso).slice(0, 4) : ''
  const cleaned = week.replace(/\s*-\s*/g, ' – ')
  if (year && !cleaned.includes(year)) return `${cleaned}, ${year}`
  return cleaned
}

const signed = (n: number) => {
  if (n > 0) return `+${fmt.value.format(n)}`
  if (n < 0) return `−${fmt.value.format(Math.abs(n))}`
  return '0'
}

const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '')

const pctOf = (change: number, base: number) => {
  if (!base || !Number.isFinite(base) || !Number.isFinite(change)) return ''
  const pct = (change / base) * 100
  const abs = Math.abs(pct)
  const shown = abs >= 10 ? abs.toFixed(0) : abs.toFixed(1)
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : ''
  return `${sign}${shown}%`
}

const metricDelta = (change: number, previous: number) => {
  const pct = pctOf(change, previous)
  if (!pct) return { text: signed(change), tone: tone(change) }
  return { text: `${signed(change)} (${pct})`, tone: tone(change) }
}

const parseMove = (change?: string | null) => {
  if (change == null || change === '') return { kind: 'none' as const, value: 0 }
  const raw = String(change).trim()
  if (raw === '=') return { kind: 'hold' as const, value: 0 }
  if (raw === 'NEW') return { kind: 'new' as const, value: 0 }
  if (raw === 'RE') return { kind: 're' as const, value: 0 }
  const n = Number.parseInt(raw, 10)
  if (Number.isNaN(n) || n === 0) return { kind: 'hold' as const, value: 0 }
  return { kind: n > 0 ? ('up' as const) : ('down' as const), value: n }
}

const lastWeekPos = (position: number, change?: string | null) => {
  const move = parseMove(change)
  if (move.kind === 'new' || move.kind === 're' || move.kind === 'none') return null
  if (move.kind === 'hold') return position
  return position + move.value
}

const moveDisplay = (change?: string | null) => {
  const move = parseMove(change)
  if (move.kind === 'none') return { label: '—', tone: '', icon: 'flat' as const }
  if (move.kind === 'hold') return { label: '=', tone: '', icon: 'flat' as const }
  if (move.kind === 'new') return { label: t(loc.value, 'chartsNew'), tone: 'up', icon: 'new' as const }
  if (move.kind === 're') return { label: t(loc.value, 'chartsReEntry'), tone: 'up', icon: 'new' as const }
  const label = move.value > 0 ? `+${move.value}` : String(move.value).replace('-', '−')
  return {
    label,
    tone: move.kind === 'up' ? 'up' : 'down',
    icon: move.kind === 'up' ? ('up' as const) : ('down' as const),
  }
}

const coverKeyOf = (track?: ChartTrack | null) => {
  if (!track) return ''
  if (track.trackId) return `t:${track.trackId}`
  if (track.videoId) return `v:${track.videoId}`
  if (track.artistId) return `a:${track.artistId}`
  const artist = String(track.artist || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const title = String(track.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return artist || title ? `k:${artist}|${title}` : ''
}

const coverOf = (track?: ChartTrack | null, large = false) => {
  if (!track) return ''
  const key = coverKeyOf(track)
  let url = ''
  if (track.coverUrl) url = String(track.coverUrl)
  else if (key && coverOverrides.value[key]) url = coverOverrides.value[key]
  else if (track.videoId) url = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`
  if (!url) return ''
  if (large) {
    url = url
      .replace('ab67616100005174', 'ab6761610000e5eb')
      .replace('ab67616d00001e02', 'ab67616d0000b273')
      .replace('/hqdefault.jpg', '/maxresdefault.jpg')
  }
  return url
}

const rememberCover = (key: string, url: string) => {
  if (!key || !url || coverOverrides.value[key]) return
  coverOverrides.value = { ...coverOverrides.value, [key]: url }
}

const seedCoversFromPacks = () => {
  const pack = data.value
  if (!pack) return
  const map = new Map<string, string>()
  const remember = (track: ChartTrack) => {
    const url = String(track.coverUrl || '')
    if (!url) return
    const key = coverKeyOf(track)
    if (key) map.set(key, url)
    const artist = String(track.artist || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
    if (artist) map.set(`artist:${artist}`, url)
    const title = String(track.title || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
    if (title) map.set(`title:${title}`, url)
  }
  for (const section of [pack.daily, pack.listeners, pack.latest, pack.trending, pack.insights, pack.radio, countryPack.value]) {
    for (const track of section?.tracks || []) remember(track)
  }
  for (const section of [pack.radio, pack.daily, pack.listeners, pack.latest, pack.trending, pack.insights, countryPack.value]) {
    for (const track of section?.tracks || []) {
      if (track.coverUrl || track.videoId) continue
      const key = coverKeyOf(track)
      if (!key || coverOverrides.value[key]) continue
      const artist = String(track.artist || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
      const title = String(track.title || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
      const hit =
        map.get(key) ||
        (title ? map.get(`title:${title}`) : '') ||
        (artist ? map.get(`artist:${artist}`) : '')
      if (hit) rememberCover(key, hit)
    }
  }
}

const lookupItunesCover = async (track: ChartTrack) => {
  const key = coverKeyOf(track)
  if (!key || coverLookupDone.has(key) || coverOf(track)) return
  coverLookupDone.add(key)
  const term = `${track.artist || ''} ${track.title || ''}`.trim()
  if (!term) return
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`,
    )
    if (!res.ok) return
    const json = await res.json()
    const art = String(json?.results?.[0]?.artworkUrl100 || '')
    if (!art) return
    rememberCover(key, art.replace('100x100bb', '300x300bb'))
  } catch {
    /* best-effort */
  }
}

const enrichMissingCovers = async () => {
  seedCoversFromPacks()
  const missing: ChartTrack[] = []
  const pack = data.value
  if (!pack) return
  for (const section of [pack.radio, pack.daily, pack.listeners, pack.latest, pack.trending, pack.insights, countryPack.value]) {
    for (const track of section?.tracks || []) {
      if (!coverOf(track)) missing.push(track)
    }
  }
  // Limit live lookups so Charts stays snappy.
  for (const track of missing.slice(0, 30)) {
    await lookupItunesCover(track)
  }
}

const linkOf = (track?: ChartTrack | null) => {
  if (!track) return ''
  if (track.trackId) return `https://open.spotify.com/track/${track.trackId}`
  if (track.artistId) return `https://open.spotify.com/artist/${track.artistId}`
  if (track.videoId) return `https://www.youtube.com/watch?v=${track.videoId}`
  return ''
}

const positionOf = (board: Board, track: ChartTrack, index: number) =>
  board.positionOf ? board.positionOf(track, index) : Number(track.position || index + 1)

const rankClass = (n: number) => (n === 1 ? 'top1' : n === 2 ? 'top2' : n === 3 ? 'top3' : '')

const activeDailyPack = computed<ChartPack>(() => {
  if (!data.value) return { tracks: [] }
  if (countryCode.value === 'global') return data.value.daily
  return countryPack.value || { tracks: [], code: countryCode.value }
})

const radioHasSpins = (pack?: ChartPack | null) =>
  Boolean((pack?.tracks || []).some((track) => track.spins != null && track.spins !== ''))

const boards = computed<Board[]>(() => {
  const pack = data.value
  if (!pack) return []
  const radioSpins = radioHasSpins(pack.radio)
  return [
    {
      id: 'radio',
      kicker: t(loc.value, 'chartsKickerRadio'),
      title: t(loc.value, 'chartsRadio'),
      description: t(loc.value, 'chartsRadioDesc'),
      banner: t(loc.value, 'chartsBannerRadio'),
      family: 'radio',
      hasWeek: true,
      // Show real fields: spins when All Access is present, otherwise kworb days/peak
      columns: radioSpins
        ? ['spins', 'audience', 'last']
        : ['days', 'peak', 'audience', 'last'],
      pack: pack.radio,
      metric: (track) =>
        radioSpins ? Number(track.spins || 0) : Number(track.audience || 0),
      artist: (track) => track.artist,
      titleOf: (track) => track.title,
      sub: () => '',
    },
    {
      id: 'spotify',
      kicker: t(loc.value, 'chartsKickerSpotify'),
      title: t(loc.value, 'chartsSpotifyDaily'),
      description: t(loc.value, 'chartsSpotifyDailyDesc'),
      banner: t(loc.value, 'chartsBannerSpotify'),
      family: 'spotify',
      hasCountry: true,
      columns: ['days', 'peak', 'streams', 'streamsPlus'],
      pack: activeDailyPack.value,
      metric: (track) => Number(track.streams || 0),
      artist: (track) => track.artist,
      titleOf: (track) => track.title,
      sub: (track) =>
        track.with?.length
          ? `${t(loc.value, 'chartsWith')} ${track.with.map((item: { name: string }) => item.name).join(', ')}`
          : '',
    },
    {
      id: 'listeners',
      kicker: t(loc.value, 'chartsKickerSpotify'),
      title: t(loc.value, 'chartsListeners'),
      description: t(loc.value, 'chartsListenersDesc'),
      banner: t(loc.value, 'chartsBannerSpotify'),
      family: 'spotify',
      roundThumb: true,
      columns: ['move', 'listeners', 'last'],
      pack: pack.listeners,
      metric: (track) => Number(track.listeners || 0),
      artist: () => t(loc.value, 'chartsArtist'),
      titleOf: (track) => track.artist,
      sub: () => '',
    },
    {
      id: 'youtube',
      kicker: t(loc.value, 'chartsKickerYoutube'),
      title: t(loc.value, 'chartsYoutubeViews'),
      description: t(loc.value, 'chartsYoutubeViewsDesc'),
      banner: t(loc.value, 'chartsBannerYoutube'),
      family: 'youtube',
      wide: true,
      columns: ['move', 'views', 'likes', 'last'],
      pack: pack.latest,
      metric: (track) => Number(track.views || 0),
      artist: () => '',
      titleOf: (track) => track.title,
      sub: () => '',
    },
    {
      id: 'trending',
      kicker: t(loc.value, 'chartsKickerYoutube'),
      title: t(loc.value, 'chartsTrending'),
      description: t(loc.value, 'chartsTrendingDesc'),
      banner: t(loc.value, 'chartsBannerYoutube'),
      family: 'youtube',
      wide: true,
      columns: ['move', 'countries', 'last'],
      pack: pack.trending,
      metric: (track) => Number(track.charts || 0),
      artist: () => '',
      titleOf: (track) => track.title,
      sub: (track) => track.highlights || '',
    },
    {
      id: 'countries',
      kicker: t(loc.value, 'chartsKickerYoutube'),
      title: t(loc.value, 'chartsByCountry'),
      description: t(loc.value, 'chartsByCountryDesc'),
      banner: t(loc.value, 'chartsBannerYoutube'),
      family: 'youtube',
      columns: ['market'],
      pack: pack.insights,
      metric: (track) => Number(track.marketSize || 0),
      artist: (track) => track.country,
      titleOf: (track) => `${track.artist} — ${track.title}`,
      sub: () => '',
      positionOf: (_track, index) => index + 1,
    },
  ]
})

const currentBoard = computed(() => {
  const board = boards.value.find((b) => b.id === activeBoard.value) || boards.value[0]
  if (!board) return board
  if (board.id === 'spotify' && countryCode.value !== 'global') {
    return {
      ...board,
      title: currentCountryLabel.value,
    }
  }
  return board
})

const weekOptions = computed(() => {
  const board = currentBoard.value
  if (!board?.hasWeek) return []
  const week = formatWeekLabel(board.pack.week, board.pack.date)
  if (!week || week === '—') return []
  return [{ id: week, label: week }]
})

const dateOptions = computed(() => {
  const board = currentBoard.value
  if (!board || board.hasWeek) return []
  const date = board.pack.date
  if (!date) return []
  return [{ id: String(date).slice(0, 10), label: niceDate(date) }]
})

watch(
  () => [currentBoard.value?.id, currentBoard.value?.pack.week, currentBoard.value?.pack.date],
  () => {
    if (currentBoard.value?.hasWeek) {
      selectedWeek.value = weekOptions.value[0]?.id || ''
    } else {
      selectedWeek.value = dateOptions.value[0]?.id || ''
    }
  },
  { immediate: true },
)

const updatedLabel = computed(() => {
  const pack = currentBoard.value?.pack
  if (!pack) return ''
  const when = pack.scrapedAt ? niceDateTime(pack.scrapedAt) : pack.date ? niceDate(pack.date) : t(loc.value, 'chartsUpdated')
  return `${t(loc.value, 'chartsUpdatedAt')}: ${when}`
})

const allTracks = computed(() => currentBoard.value?.pack.tracks || [])
const heroTrack = computed(() => allTracks.value[0] || null)
const tableTracks = computed(() => allTracks.value.slice(1, visibleCount.value))
const hasMoreTracks = computed(() => allTracks.value.length > visibleCount.value)
const showingLabel = computed(() => {
  const total = allTracks.value.length
  const shown = Math.min(visibleCount.value, total)
  return `${t(loc.value, 'chartsShowing')} ${shown} ${t(loc.value, 'chartsOf')} ${total}`
})

const resetVisible = () => {
  visibleCount.value = INITIAL_SIZE
}

const loadMore = () => {
  visibleCount.value = Math.min(visibleCount.value + PAGE_SIZE, allTracks.value.length)
}

const flagSrc = (code?: string | null) => {
  const raw = String(code || '').trim().toLowerCase()
  if (!raw || raw === 'global' || raw.length !== 2) return ''
  return `https://flagcdn.com/20x15/${raw}.png`
}

const currentCountryLabel = computed(() => {
  if (countryCode.value === 'global') return t(loc.value, 'chartsGlobal')
  const hit =
    packedCountries.value.find((c) => c.code.toLowerCase() === countryCode.value) ||
    availableCountries.value.find((c) => c.code.toLowerCase() === countryCode.value)
  return hit?.country || countryCode.value.toUpperCase()
})

const currentCountryFlag = computed(() => flagSrc(countryCode.value))

const filteredCountries = computed(() => {
  const q = countryQuery.value.trim().toLowerCase()
  const map = new Map<string, CountryMeta>()
  for (const c of availableCountries.value) map.set(c.code.toLowerCase(), c)
  for (const c of packedCountries.value) map.set(c.code.toLowerCase(), c)
  const list = [...map.values()].sort((a, b) => a.country.localeCompare(b.country, loc.value === 'es' ? 'es' : 'en'))
  if (!q) return list
  return list.filter(
    (c) => c.country.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
  )
})

const streamsDelta = (track: ChartTrack) => {
  const change = Number(track.streamsChange || 0)
  const prev = Number(track.streams || 0) - change
  return metricDelta(change, prev)
}

const listenersDelta = (track: ChartTrack) => {
  const change = Number(track.listenersChange || 0)
  const prev = Number(track.listeners || 0) - change
  return metricDelta(change, prev)
}

const spinsDelta = (track: ChartTrack) => {
  if (track.spins == null || track.spins === '') return { text: '', tone: '' }
  const change = Number(track.spinsChange || 0)
  const prev = Number(track.spinsLastWeek != null ? track.spinsLastWeek : Number(track.spins || 0) - change)
  return metricDelta(change, prev)
}

const spinsValue = (track: ChartTrack) =>
  track.spins == null || track.spins === '' ? '—' : fmt.value.format(Number(track.spins) || 0)

const audienceDelta = (track: ChartTrack) => {
  if (track.audience == null) return { text: '—', tone: '' }
  const change = Number(track.audienceChange || 0)
  const prev = Number(track.audience) - change
  const abs = change === 0 ? '0' : `${change > 0 ? '+' : '−'}${Math.abs(change).toFixed(2)}M`
  const pct = pctOf(change, prev)
  return { text: pct ? `${abs} (${pct})` : abs, tone: tone(change) }
}

const audienceValue = (track: ChartTrack) =>
  track.audience != null ? `${Number(track.audience).toFixed(2)}M` : '—'

const heroStats = (board: Board, track: ChartTrack) => {
  const pos = positionOf(board, track, 0)
  const move = moveDisplay(track.change)
  const last = lastWeekPos(pos, track.change)
  const lastLabel = last == null ? (parseMove(track.change).kind === 'new' ? t(loc.value, 'chartsNew') : '—') : `#${String(last).padStart(2, '0')}`

  if (board.id === 'radio') {
    const aud = audienceDelta(track)
    const hasSpins = track.spins != null && track.spins !== ''
    if (hasSpins) {
      const spins = spinsDelta(track)
      return [
        { label: t(loc.value, 'chartsSpins'), value: spinsValue(track), delta: spins.text, tone: spins.tone },
        { label: t(loc.value, 'chartsAudience'), value: audienceValue(track), delta: aud.text, tone: aud.tone },
        { label: t(loc.value, 'chartsLastWeek'), value: lastLabel, delta: '', tone: '' },
        { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
      ]
    }
    return [
      { label: t(loc.value, 'chartsDays'), value: track.days != null ? fmt.value.format(track.days) : '—', delta: '', tone: '' },
      { label: t(loc.value, 'chartsPk'), value: peakLabel(track), delta: '', tone: '' },
      { label: t(loc.value, 'chartsAudience'), value: audienceValue(track), delta: aud.text, tone: aud.tone },
      { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
    ]
  }
  if (board.id === 'spotify') {
    const streams = streamsDelta(track)
    return [
      { label: t(loc.value, 'chartsStreams'), value: fmt.value.format(track.streams || 0), delta: streams.text, tone: streams.tone },
      { label: t(loc.value, 'chartsLastWeek'), value: lastLabel, delta: '', tone: '' },
      { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
    ]
  }
  if (board.id === 'listeners') {
    const d = listenersDelta(track)
    return [
      { label: t(loc.value, 'chartsListeners'), value: fmt.value.format(track.listeners || 0), delta: d.text, tone: d.tone },
      { label: t(loc.value, 'chartsPeak'), value: fmt.value.format(track.peakListeners || 0), delta: '', tone: '' },
      { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
    ]
  }
  if (board.id === 'youtube') {
    return [
      { label: t(loc.value, 'chartsViews'), value: fmt.value.format(track.views || 0), delta: '', tone: '' },
      { label: t(loc.value, 'chartsLikes'), value: fmt.value.format(track.likes || 0), delta: '', tone: '' },
      { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
    ]
  }
  if (board.id === 'trending') {
    return [
      { label: t(loc.value, 'chartsCountries'), value: String(track.charts || '—'), delta: '', tone: '' },
      { label: t(loc.value, 'chartsLead'), value: String(track.highlights || '').split(',')[0] || '—', delta: '', tone: '' },
      { label: t(loc.value, 'chartsMove'), value: move.label, delta: '', tone: move.tone, icon: move.icon },
    ]
  }
  return [
    { label: t(loc.value, 'chartsMarket'), value: `${track.marketSize ?? '—'}%`, delta: '', tone: '' },
    { label: t(loc.value, 'chartsCountry'), value: track.country || '—', delta: '', tone: '' },
    { label: t(loc.value, 'chartsWeek'), value: 'No. 1', delta: '', tone: '' },
  ]
}

const colLabel = (col: BoardColumn) => {
  const map: Record<BoardColumn, string> = {
    move: t(loc.value, 'chartsMove'),
    days: t(loc.value, 'chartsDays'),
    peak: t(loc.value, 'chartsPk'),
    streams: t(loc.value, 'chartsStreams'),
    streamsPlus: t(loc.value, 'chartsStreamsPlus'),
    spins: t(loc.value, 'chartsSpins'),
    audience: t(loc.value, 'chartsAudience'),
    listeners: t(loc.value, 'chartsListeners'),
    views: t(loc.value, 'chartsViews'),
    likes: t(loc.value, 'chartsLikes'),
    countries: t(loc.value, 'chartsCountries'),
    market: t(loc.value, 'chartsMarket'),
    last: t(loc.value, 'chartsLastWeek'),
  }
  return map[col]
}

const peakLabel = (track: ChartTrack) => {
  const peak = track.peak
  if (peak == null || peak === '') return '—'
  const times = Number(track.timesAtPeak || 0)
  if (times > 0) return `${peak} (x${times})`
  return String(peak)
}

const streamsPlusText = (track: ChartTrack) => {
  const n = Number(track.streamsChange || 0)
  if (!Number.isFinite(n) || n === 0) return '—'
  const sign = n > 0 ? '+' : ''
  return `${sign}${fmt.value.format(n)}`
}

const chartsPath = (boardId: string) =>
  withLocale(`/charts/${chartBoardSlug(boardId)}/`, loc.value).replace(/\?.*$/, '')

const syncUrl = (mode: 'replace' | 'push' = 'replace') => {
  const url = new URL(window.location.href)
  const slug = chartBoardSlug(activeBoard.value)
  url.pathname = chartsPath(activeBoard.value).replace(/\/+$/, '') || `/charts/${slug}`
  // Prefer clean trailing-slash style: /charts/radio/
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  url.hash = ''
  if (activeBoard.value === 'spotify' && countryCode.value !== 'global') {
    url.searchParams.set('country', countryCode.value.toUpperCase())
  } else {
    url.searchParams.delete('country')
  }
  const next = `${url.pathname}${url.search}`
  const current = `${window.location.pathname}${window.location.search}`
  if (next === current) return
  if (mode === 'push') history.pushState(null, '', next)
  else history.replaceState(null, '', next)
}

const readUrlState = () => {
  const url = new URL(window.location.href)
  // Legacy support: /charts#radio → /charts/radio/
  const hash = url.hash.replace(/^#/, '')
  const pathSlug = url.pathname
    .split('/')
    .filter(Boolean)
    .filter((p) => p !== 'es' && p !== 'en' && p !== 'charts')
    .pop()
  if (hash && CHART_BOARD_IDS.has(hash)) activeBoard.value = hash
  else if (pathSlug && CHART_BOARD_FROM_SLUG[pathSlug]) activeBoard.value = CHART_BOARD_FROM_SLUG[pathSlug]
  else activeBoard.value = normalizeBoard(props.board)
  const country = (url.searchParams.get('country') || 'global').toLowerCase()
  countryCode.value = country === 'global' || country === '' ? 'global' : country
}

const loadCountry = async (code: string) => {
  countryError.value = ''
  if (code === 'global') {
    countryPack.value = null
    return
  }
  if (countryCache.has(code)) {
    countryPack.value = countryCache.get(code) || null
    void enrichMissingCovers()
    return
  }
  countryLoading.value = true
  try {
    let pack: ChartPack | null = null
    try {
      const apiRes = await fetch(`/api/charts/spotify/${code}`, { cache: 'no-store' })
      if (apiRes.ok) {
        const json = (await apiRes.json()) as ChartPack
        if (json?.tracks?.length) pack = json
      }
    } catch {
      /* static fallback */
    }
    if (!pack) {
      const res = await fetch(`/charts/spotify/${code}-daily.json`, { cache: 'no-store' })
      const ctype = res.headers.get('content-type') || ''
      if (!res.ok || !ctype.includes('json')) throw new Error('missing')
      pack = (await res.json()) as ChartPack
    }
    if (!pack.tracks?.length) throw new Error('empty')
    countryCache.set(code, pack)
    countryPack.value = pack
    if (!packedCountries.value.some((c) => c.code.toLowerCase() === code)) {
      packedCountries.value = [
        ...packedCountries.value,
        { code, country: pack.country || code.toUpperCase(), date: pack.date, count: pack.count },
      ]
    }
    void enrichMissingCovers()
  } catch {
    countryPack.value = null
    countryError.value = t(loc.value, 'chartsNoCountryData')
  } finally {
    countryLoading.value = false
  }
}

const CHART_SEO: Record<string, { en: string; es: string; descEn: string; descEs: string }> = {
  radio: {
    en: 'US Radio Airplay Chart – Most Played Songs This Week | Music Mundial',
    es: 'Ranking Radio EE. UU. – Canciones más tocadas esta semana | Music Mundial',
    descEn: 'US Radio Airplay Chart: most played songs on US radio this week (spins and audience) on Music Mundial.',
    descEs: 'Ranking de radio en EE. UU.: descubre las canciones más tocadas esta semana (spins y audiencia) en Music Mundial.',
  },
  spotify: {
    en: 'Spotify Global Daily Chart – Most Streamed Songs Today | Music Mundial',
    es: 'Spotify Global Diario – Canciones más escuchadas hoy | Music Mundial',
    descEn: 'Spotify Global Daily Chart: the most streamed songs worldwide today on Spotify, updated daily on Music Mundial.',
    descEs: 'Ranking diario global de Spotify: descubre las canciones más escuchadas hoy en todo el mundo en Music Mundial.',
  },
  listeners: {
    en: 'Spotify Monthly Listeners Chart – Top Artists Right Now | Music Mundial',
    es: 'Oyentes mensuales de Spotify – Top artistas ahora | Music Mundial',
    descEn: 'Spotify Monthly Listeners Chart: top artists with the most monthly listeners right now on Spotify.',
    descEs: 'Ranking de oyentes mensuales de Spotify: los artistas con más oyentes ahora mismo en Music Mundial.',
  },
  youtube: {
    en: 'YouTube Most Viewed Videos – Last 24 Hours | Music Mundial',
    es: 'YouTube Videos más vistos – Últimas 24 horas | Music Mundial',
    descEn: 'YouTube Most Viewed Videos in the last 24 hours: top music videos ranked by daily views on Music Mundial.',
    descEs: 'Videos más vistos en YouTube en las últimas 24 horas: el ranking diario de videos musicales en Music Mundial.',
  },
  trending: {
    en: 'YouTube Trending Worldwide – Top Videos Right Now | Music Mundial',
    es: 'YouTube Tendencias mundiales – Top videos ahora | Music Mundial',
    descEn: 'YouTube Trending Worldwide: the top trending music videos globally right now on Music Mundial.',
    descEs: 'Tendencias mundiales de YouTube: los videos musicales en tendencia ahora mismo en Music Mundial.',
  },
  countries: {
    en: 'YouTube No. 1 Videos by Country – Top Song Per Country | Music Mundial',
    es: 'YouTube Nº 1 por país – Canción top de cada país | Music Mundial',
    descEn: 'YouTube No. 1 Videos by Country: the top #1 song in every country right now on Music Mundial.',
    descEs: 'Nº 1 de YouTube por país: la canción número uno en cada país ahora mismo en Music Mundial.',
  },
}

const syncChartSeo = () => {
  const board = boards.value.find((item) => item.id === activeBoard.value) || boards.value[0]
  const locale = loc.value === 'es' ? 'es' : 'en'
  const pack = CHART_SEO[activeBoard.value]
  const seoTitle =
    (pack ? pack[locale] : '') ||
    (board ? `${board.title} — Music Mundial` : `${t(loc.value, 'navCharts')} — Music Mundial`)
  const seoDescription =
    (pack ? (locale === 'es' ? pack.descEs : pack.descEn) : '') ||
    board?.description ||
    t(loc.value, 'chartsBlurb')
  const slug = chartBoardSlug(activeBoard.value)
  applyNewsSeo({
    type: 'website',
    locale: loc.value,
    title: seoTitle,
    exactTitle: Boolean(pack),
    shareTitle: seoTitle,
    description: seoDescription,
    path: chartsPath(activeBoard.value),
    image: coverOf(data.value?.daily?.tracks?.[0]) || '/images/portada-1600x900.jpg',
    imageAlt: seoTitle,
    hreflangEn: `/charts/${slug}/`,
    hreflangEs: `/es/charts/${slug}/`,
  })
}

const selectBoard = (id: string) => {
  activeBoard.value = normalizeBoard(id)
  countryOpen.value = false
  resetVisible()
  syncUrl('push')
  syncChartSeo()
}

const selectCountry = async (code: string) => {
  countryCode.value = code
  countryOpen.value = false
  countryQuery.value = ''
  resetVisible()
  await loadCountry(code)
  syncUrl()
}

const onDocClick = (event: MouseEvent) => {
  if (!countryOpen.value) return
  const target = event.target as Node
  if (countryBtn.value && !countryBtn.value.contains(target)) {
    const menu = document.getElementById('charts-country-menu')
    if (menu && menu.contains(target)) return
    countryOpen.value = false
  }
}

onMounted(async () => {
  loading.value = true
  error.value = ''
  const remembered = chartsSlot.__mmCharts
  if (remembered && Date.now() - remembered.at < CHARTS_MEMORY_MS && remembered.data?.radio?.tracks?.length) {
    data.value = remembered.data
    loading.value = false
  }
  const countriesPromise = (async () => {
    try {
      let meta: any = null
      try {
        const apiCountries = await fetch('/api/charts/spotify/countries')
        if (apiCountries.ok) meta = await apiCountries.json()
      } catch {
        /* static fallback */
      }
      if (!meta) {
        const countriesRes = await fetch('/charts/spotify/countries.json')
        const ctype = countriesRes.headers.get('content-type') || ''
        if (countriesRes.ok && ctype.includes('json')) meta = await countriesRes.json()
      }
      if (meta) {
        availableCountries.value = meta.available || []
        packedCountries.value = meta.packed || []
      }
    } catch {
      // Country list is only for the Spotify board.
    }
  })()
  try {
    let chartsJson: ChartsData | null = remembered?.data?.daily?.tracks?.length ? remembered.data : null
    if (!chartsJson) {
      const packKey = BOARD_PACK_KEY[activeBoard.value] || 'radio'
      let settled = false
      void fetch(`/api/charts/board/${packKey}`)
        .then(async (boardRes) => {
          if (settled || !boardRes.ok || data.value?.daily?.tracks?.length) return
          const pack = (await boardRes.json()) as ChartPack
          if (settled || !pack?.tracks?.length || data.value?.daily?.tracks?.length) return
          const shell = emptyCharts()
          shell[packKey] = pack
          data.value = shell
          loading.value = false
        })
        .catch(() => undefined)
      try {
        const apiRes = await fetch('/api/charts/data')
        if (apiRes.ok) {
          const json = await apiRes.json()
          if (json?.daily?.tracks?.length) chartsJson = json
        }
      } catch {
        /* fall back below */
      }
      if (!chartsJson) {
        const chartsRes = await fetch('/charts/data.json')
        if (!chartsRes.ok) throw new Error('missing')
        chartsJson = await chartsRes.json()
      }
      settled = true
    }
    if (!chartsJson?.daily?.tracks) throw new Error('invalid')
    data.value = chartsJson
    chartsSlot.__mmCharts = { at: Date.now(), data: chartsJson }
    loading.value = false
    readUrlState()
    syncUrl('replace')
    syncChartSeo()
    void loadCountry(countryCode.value)
    void enrichMissingCovers()
    void countriesPromise
  } catch {
    error.value = t(loc.value, 'chartsMissing')
  } finally {
    loading.value = false
    markNewsSpaReady()
  }
  onHashChange = () => {
    readUrlState()
    syncUrl('replace')
    syncChartSeo()
    void loadCountry(countryCode.value)
  }
  window.addEventListener('hashchange', onHashChange)
  window.addEventListener('popstate', onHashChange)
  document.addEventListener('click', onDocClick)
})

onUnmounted(() => {
  if (onHashChange) {
    window.removeEventListener('hashchange', onHashChange)
    window.removeEventListener('popstate', onHashChange)
  }
  document.removeEventListener('click', onDocClick)
})

watch(
  () => props.board,
  (board) => {
    const next = normalizeBoard(board)
    if (next !== activeBoard.value) {
      activeBoard.value = next
      resetVisible()
    }
  },
)
</script>

<template>
  <main class="charts-page">
    <section class="charts-hero dark-section">
      <div class="kpop-bg" aria-hidden="true">
        <span class="glow"></span>
        <span class="glow two"></span>
        <svg class="sound-waves" viewBox="0 0 1440 560" preserveAspectRatio="none">
          <path class="wave" d="M-100 190 C110 20 220 410 410 190 S680 20 840 200 S1120 400 1530 145" />
          <path class="wave" d="M-100 250 C160 450 230 30 440 250 S670 470 890 245 S1220 30 1540 275" />
          <path class="wave" d="M-100 330 C90 145 270 490 465 330 S725 180 900 340 S1240 520 1530 300" />
        </svg>
        <div class="equalizer">
          <i v-for="(bar, i) in eqBars" :key="i" :style="{ '--h': bar.h, '--d': bar.d, '--delay': bar.delay }"></i>
        </div>
      </div>
      <div class="charts-hero-inner">
        <p class="charts-kicker">Music Mundial</p>
        <h1>{{ t(loc, 'navCharts') }}</h1>
        <p class="charts-blurb">{{ currentBoard?.banner || t(loc, 'chartsBlurb') }}</p>
      </div>
    </section>

    <div class="container">
      <p v-if="loading" class="charts-status">{{ t(loc, 'chartsLoading') }}</p>
      <p v-else-if="error" class="charts-status is-error">{{ error }}</p>
      <template v-else-if="currentBoard">
        <nav class="jump" aria-label="Charts">
          <button
            v-for="board in boards"
            :key="board.id"
            type="button"
            :class="{ on: activeBoard === board.id }"
            @click="selectBoard(board.id)"
          >
            <span class="jump-kicker">{{ board.kicker }}</span>
            <span class="jump-title">{{ board.title }}</span>
          </button>
        </nav>

        <section class="board" :id="currentBoard.id">
          <div class="board-toolbar">
            <div class="board-title-block">
              <div class="board-title-row">
                <h2>{{ currentBoard.title }}</h2>
                <span class="info-dot" :title="currentBoard.description" :aria-label="t(loc, 'chartsInfoAria')">i</span>
              </div>
              <p class="board-desc">{{ currentBoard.description }}</p>
            </div>

            <div class="board-controls">
              <div v-if="currentBoard.hasCountry" class="country-wrap" ref="countryBtn">
                <button
                  type="button"
                  class="control-btn country-btn"
                  :aria-expanded="countryOpen"
                  @click.stop="countryOpen = !countryOpen"
                >
                  <img v-if="currentCountryFlag" class="flag-img" :src="currentCountryFlag" alt="" width="20" height="15">
                  <svg v-else class="ctrl-ico" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
                    <path d="M3 12h18M12 3c2.5 2.8 3.8 5.8 3.8 9s-1.3 6.2-3.8 9c-2.5-2.8-3.8-5.8-3.8-9S9.5 5.8 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" />
                  </svg>
                  <span>{{ currentCountryLabel }}</span>
                  <span class="caret" aria-hidden="true">▾</span>
                </button>
                <div v-if="countryOpen" id="charts-country-menu" class="country-menu" @click.stop>
                  <input
                    v-model="countryQuery"
                    class="country-search"
                    type="search"
                    :placeholder="t(loc, 'chartsSearchCountry')"
                  >
                  <div class="country-list">
                    <button
                      v-if="!countryQuery.trim() || t(loc, 'chartsGlobal').toLowerCase().includes(countryQuery.trim().toLowerCase())"
                      type="button"
                      class="country-item"
                      :class="{ on: countryCode === 'global' }"
                      @click="selectCountry('global')"
                    >
                      <span class="country-left">
                        <svg class="ctrl-ico" viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
                          <path d="M3 12h18M12 3c2.5 2.8 3.8 5.8 3.8 9s-1.3 6.2-3.8 9c-2.5-2.8-3.8-5.8-3.8-9S9.5 5.8 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" />
                        </svg>
                        <span>{{ t(loc, 'chartsGlobal') }}</span>
                      </span>
                      <span v-if="countryCode === 'global'" class="check">✓</span>
                    </button>
                    <button
                      v-for="c in filteredCountries"
                      :key="c.code"
                      type="button"
                      class="country-item"
                      :class="{ on: countryCode === c.code.toLowerCase() }"
                      @click="selectCountry(c.code.toLowerCase())"
                    >
                      <span class="country-left">
                        <img class="flag-img" :src="flagSrc(c.code)" :alt="c.code" width="20" height="15" loading="lazy">
                        <span>{{ c.country }}</span>
                      </span>
                      <span v-if="countryCode === c.code.toLowerCase()" class="check">✓</span>
                      <span v-else class="code">{{ c.code.toUpperCase() }}</span>
                    </button>
                    <p v-if="!filteredCountries.length && countryQuery.trim()" class="country-empty">{{ t(loc, 'chartsNoCountryData') }}</p>
                  </div>
                </div>
              </div>

              <label v-if="currentBoard.hasWeek && weekOptions.length" class="control-btn date-btn">
                <svg class="ctrl-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
                  <path d="M8 3.5v3M16 3.5v3M3.5 10h17" fill="none" stroke="currentColor" stroke-width="1.8" />
                </svg>
                <span class="date-label">{{ t(loc, 'chartsChartWeek') }}:</span>
                <select v-model="selectedWeek">
                  <option v-for="opt in weekOptions" :key="opt.id" :value="opt.id">{{ opt.label }}</option>
                </select>
              </label>
              <label v-else-if="dateOptions.length" class="control-btn date-btn">
                <svg class="ctrl-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
                  <path d="M8 3.5v3M16 3.5v3M3.5 10h17" fill="none" stroke="currentColor" stroke-width="1.8" />
                </svg>
                <select v-model="selectedWeek">
                  <option v-for="opt in dateOptions" :key="opt.id" :value="opt.id">{{ opt.label }}</option>
                </select>
              </label>

              <p class="updated"><i></i>{{ updatedLabel }}</p>
            </div>
          </div>

          <p v-if="countryLoading" class="charts-status slim">{{ t(loc, 'chartsLoading') }}</p>
          <p v-else-if="currentBoard.hasCountry && countryError" class="charts-status slim is-error">{{ countryError }}</p>

          <template v-else-if="heroTrack">
            <component
              :is="linkOf(heroTrack) ? 'a' : 'article'"
              class="hero-card medal-gold"
              :class="{ wide: currentBoard.wide, linked: !!linkOf(heroTrack) }"
              :href="linkOf(heroTrack) || undefined"
              :target="linkOf(heroTrack) ? '_blank' : undefined"
              :rel="linkOf(heroTrack) ? 'noopener noreferrer' : undefined"
            >
              <div class="hero-cover" :class="{ wide: currentBoard.wide, round: currentBoard.roundThumb }">
                <img
                  v-if="coverOf(heroTrack, true)"
                  :src="coverOf(heroTrack, true)"
                  :alt="currentBoard.titleOf(heroTrack)"
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                >
                <div class="hero-cover-fallback" v-else aria-hidden="true">01</div>
                <div class="hero-badge">
                  <span>#01</span>
                </div>
              </div>

              <div class="hero-body">
                <p v-if="currentBoard.artist(heroTrack)" class="hero-kicker">{{ currentBoard.artist(heroTrack) }}</p>
                <h3>{{ currentBoard.titleOf(heroTrack) }}</h3>
                <p v-if="currentBoard.sub(heroTrack)" class="hero-credit">{{ currentBoard.sub(heroTrack) }}</p>
                <div class="stats" :class="`cols-${heroStats(currentBoard, heroTrack).length}`">
                  <div v-for="(stat, i) in heroStats(currentBoard, heroTrack)" :key="i" class="stat">
                    <label>{{ stat.label }}</label>
                    <b :class="stat.tone">
                      <i v-if="stat.icon === 'up'" class="tri up" aria-hidden="true" />
                      <i v-else-if="stat.icon === 'down'" class="tri down" aria-hidden="true" />
                      {{ stat.value }}
                    </b>
                    <em v-if="stat.delta" :class="stat.tone">{{ stat.delta }}</em>
                  </div>
                </div>
              </div>
            </component>

            <div
              class="chart-table"
              role="table"
              :style="{ '--cols': String(currentBoard.columns.length) }"
            >
              <div class="chart-head" role="row">
                <span class="c-rank" role="columnheader">#</span>
                <span class="c-song" role="columnheader">{{ t(loc, 'chartsSongArtist') }}</span>
                <span
                  v-for="col in currentBoard.columns"
                  :key="col"
                  class="c-metric"
                  :class="`c-${col}`"
                  role="columnheader"
                >{{ colLabel(col) }}</span>
              </div>

              <component
                :is="linkOf(track) ? 'a' : 'div'"
                v-for="(track, index) in tableTracks"
                :key="`${currentBoard.id}-${index}`"
                class="chart-row"
                :class="rankClass(positionOf(currentBoard, track, index + 1))"
                role="row"
                :href="linkOf(track) || undefined"
                :target="linkOf(track) ? '_blank' : undefined"
                :rel="linkOf(track) ? 'noopener noreferrer' : undefined"
              >
                <div class="row-scroll">
                  <span class="c-rank" role="cell">
                    <b :class="rankClass(positionOf(currentBoard, track, index + 1))">
                      {{ positionOf(currentBoard, track, index + 1) }}
                    </b>
                    <span class="rank-move" :class="moveDisplay(track.change).tone">
                      {{ moveDisplay(track.change).label || '=' }}
                    </span>
                  </span>
                  <span class="c-song" role="cell">
                    <span
                      class="row-thumb"
                      :class="[
                        { wide: currentBoard.wide, round: currentBoard.roundThumb },
                        rankClass(positionOf(currentBoard, track, index + 1)),
                      ]"
                    >
                      <img
                        v-if="coverOf(track)"
                        :src="coverOf(track)"
                        :alt="currentBoard.titleOf(track)"
                        loading="lazy"
                        decoding="async"
                        referrerpolicy="no-referrer"
                      >
                      <span v-else class="row-thumb-fallback">{{ positionOf(currentBoard, track, index + 1) }}</span>
                    </span>
                    <span class="row-copy">
                      <p class="title">{{ currentBoard.titleOf(track) }}</p>
                      <p v-if="currentBoard.artist(track) && currentBoard.id !== 'listeners'" class="artist">{{ currentBoard.artist(track) }}</p>
                      <p v-if="currentBoard.sub(track)" class="sub">{{ currentBoard.sub(track) }}</p>
                    </span>
                  </span>

                  <template v-for="col in currentBoard.columns" :key="`${index}-${col}`">
                    <span
                      v-if="col === 'move'"
                      class="c-metric c-move"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <span class="move" :class="moveDisplay(track.change).tone">
                        <i v-if="moveDisplay(track.change).icon === 'up'" class="tri up" />
                        <i v-else-if="moveDisplay(track.change).icon === 'down'" class="tri down" />
                        <i v-else class="dash">—</i>
                        <b v-if="moveDisplay(track.change).icon !== 'flat'">{{ moveDisplay(track.change).label }}</b>
                      </span>
                    </span>
                    <span
                      v-else-if="col === 'days'"
                      class="c-metric c-days"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ track.days != null ? fmt.format(track.days) : '—' }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'peak'"
                      class="c-metric c-peak"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ peakLabel(track) }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'streams'"
                      class="c-metric c-streams"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ fmt.format(track.streams || 0) }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'streamsPlus'"
                      class="c-metric c-streamsPlus"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong :class="streamsDelta(track).tone">{{ streamsPlusText(track) }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'listeners'"
                      class="c-metric c-listeners"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ fmt.format(track.listeners || 0) }}</strong>
                      <em :class="listenersDelta(track).tone">{{ listenersDelta(track).text }}</em>
                    </span>
                    <span
                      v-else-if="col === 'spins'"
                      class="c-metric c-spins"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ spinsValue(track) }}</strong>
                      <em v-if="spinsDelta(track).text" :class="spinsDelta(track).tone">{{ spinsDelta(track).text }}</em>
                    </span>
                    <span
                      v-else-if="col === 'audience'"
                      class="c-metric c-audience"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ audienceValue(track) }}</strong>
                      <em :class="audienceDelta(track).tone">{{ audienceDelta(track).text }}</em>
                    </span>
                    <span
                      v-else-if="col === 'views'"
                      class="c-metric c-views"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ fmt.format(track.views || 0) }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'likes'"
                      class="c-metric c-likes"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ fmt.format(track.likes || 0) }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'countries'"
                      class="c-metric c-countries"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ track.charts || '—' }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'market'"
                      class="c-metric c-market"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>{{ track.marketSize != null ? `${track.marketSize}%` : '—' }}</strong>
                    </span>
                    <span
                      v-else-if="col === 'last'"
                      class="c-metric c-last"
                      role="cell"
                      :data-label="colLabel(col)"
                    >
                      <strong>
                        <template v-if="lastWeekPos(positionOf(currentBoard, track, index + 1), track.change) != null">
                          #{{ String(lastWeekPos(positionOf(currentBoard, track, index + 1), track.change)).padStart(2, '0') }}
                        </template>
                        <template v-else>—</template>
                      </strong>
                    </span>
                  </template>
                </div>
              </component>
            </div>

            <div class="load-more-wrap">
              <p class="showing">{{ showingLabel }}</p>
              <button
                v-if="hasMoreTracks"
                type="button"
                class="load-more-btn"
                @click="loadMore"
              >
                {{ t(loc, 'chartsLoadMore') }}
              </button>
            </div>
          </template>
        </section>
      </template>
    </div>
  </main>
</template>

<style scoped>
.charts-page { padding-bottom: 56px; }
.charts-hero {
  position: relative;
  overflow: hidden;
  min-height: 280px;
  display: flex;
  align-items: end;
  margin-top: 0;
  padding: 28px 0 34px;
  border-bottom: 0;
}
.charts-hero.dark-section {
  margin-top: 0;
  padding: 28px 0 34px;
}
.charts-hero-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
  padding: 0 24px;
}
.charts-kicker {
  margin: 0 0 8px;
  color: #8eb0ff;
  font: 800 11px/1 'Manrope', sans-serif;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.charts-hero h1 {
  margin: 0;
  color: #fff;
  font: 800 42px/1 'Manrope', sans-serif;
  letter-spacing: -1.1px;
}
.charts-blurb {
  margin: 10px 0 0;
  max-width: 52ch;
  color: rgba(220, 230, 255, 0.74);
  font-size: 15px;
  line-height: 1.45;
}
.charts-status {
  margin: 24px 0;
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  color: var(--sub);
}
.charts-status.slim { margin: 0 0 16px; padding: 12px 14px; }
.charts-status.is-error { color: #c62828; }

.jump {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 14px 0 18px;
  padding: 0;
}
.jump button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line);
  background: var(--card);
  border-radius: 999px;
  padding: 8px 12px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.jump-kicker {
  color: var(--blue);
  font: 800 10px/1 'Manrope', sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}
.jump-title {
  color: var(--ink);
  font: 750 12.5px/1.15 'Manrope', sans-serif;
}
.jump button:hover {
  border-color: color-mix(in srgb, var(--blue) 40%, var(--line));
  background: var(--hover);
}
.jump button.on {
  background: color-mix(in srgb, var(--blue) 14%, var(--card));
  border-color: var(--blue);
}
.jump button.on .jump-kicker,
.jump button.on .jump-title { color: var(--blue); }

.board { margin-top: 4px; }
.board-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: end;
  gap: 16px;
  margin-bottom: 18px;
}
.board-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.board-title-block h2 {
  margin: 0;
  font: 800 28px/1.1 'Manrope', sans-serif;
  letter-spacing: -0.55px;
}
.info-dot {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--line);
  display: inline-grid;
  place-items: center;
  font: 800 11px/1 'Manrope', sans-serif;
  color: var(--sub);
  cursor: help;
}
.board-desc {
  margin: 6px 0 0;
  color: var(--sub);
  font-size: 14px;
}
.board-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  justify-content: flex-end;
}
.control-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--card);
  color: var(--ink);
  font: 750 13px/1 'Manrope', sans-serif;
  cursor: pointer;
}
.control-btn select {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  margin: 0;
  outline: none;
  cursor: pointer;
}
.date-btn { cursor: default; }
.date-label { color: var(--sub); font-weight: 700; }
.country-wrap { position: relative; }
.ctrl-ico {
  width: 15px;
  height: 15px;
  flex: none;
  color: var(--sub);
}
.flag-img {
  width: 20px;
  height: 15px;
  flex: none;
  object-fit: cover;
  border-radius: 2px;
  border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}
.country-left {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.country-btn .caret { color: var(--sub); font-size: 11px; }
.country-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  width: min(320px, 82vw);
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  box-shadow: var(--shadow);
}
.country-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ink);
  font: 650 13.5px/1.2 'Manrope', sans-serif;
  text-align: left;
  cursor: pointer;
}
.country-item:hover,
.country-item.on { background: color-mix(in srgb, var(--blue) 10%, var(--card)); }
.country-item .code { color: var(--sub); font-size: 11px; font-weight: 800; }
.country-item .check { color: var(--blue); font-weight: 800; }
.country-search {
  width: 100%;
  margin-bottom: 6px;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--off);
  color: var(--ink);
  font: 650 13px/1 'Manrope', sans-serif;
}
.country-list {
  max-height: 320px;
  overflow: auto;
}
.country-empty {
  margin: 10px;
  color: var(--sub);
  font-size: 12.5px;
}
.updated {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--sub);
  font-size: 12.5px;
  white-space: nowrap;
}
.updated > i {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #1f9d57;
  box-shadow: 0 0 0 3px rgba(31, 157, 87, 0.16);
}

.hero-card {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 22px;
  align-items: stretch;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--card);
  box-shadow: var(--shadow);
}
.hero-card.wide { grid-template-columns: minmax(260px, 320px) minmax(0, 1fr); }
.hero-card.medal-gold {
  border: 1.5px solid #e2b63a;
  box-shadow:
    0 0 0 1px rgba(226, 182, 58, 0.18),
    0 12px 28px rgba(226, 182, 58, 0.1),
    var(--shadow);
  background:
    linear-gradient(135deg, rgba(226, 182, 58, 0.1), transparent 42%),
    var(--card);
}
.hero-card.medal-gold .hero-cover {
  border-color: #e2b63a;
}
.hero-card.medal-gold .hero-badge > span {
  background: linear-gradient(135deg, #f6d860, #c9961a);
  color: #2a1d00;
}
.hero-cover {
  position: relative;
  width: 100%;
  min-height: 240px;
  aspect-ratio: 1;
  border-radius: 14px;
  overflow: hidden;
  background: var(--off);
  border: 1px solid var(--line);
  flex: none;
}
.hero-cover.wide {
  min-height: 180px;
  aspect-ratio: 16 / 10;
}
.hero-cover.round { border-radius: 999px; }
.hero-cover img,
.row-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.hero-cover-fallback,
.row-thumb-fallback {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  font: 800 28px/1 'Manrope', sans-serif;
  color: var(--blue);
  background: linear-gradient(145deg, color-mix(in srgb, var(--blue) 16%, var(--off)), var(--off));
}
.hero-badge {
  position: absolute;
  left: 10px;
  bottom: 10px;
}
.hero-badge > span {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(10, 16, 28, 0.78);
  color: #fff;
  font: 800 12px/1 'Manrope', sans-serif;
  letter-spacing: 0.04em;
}
.hero-kicker {
  margin: 0;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--sub);
}
.hero-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.hero-body h3 {
  margin: 6px 0 0;
  font: 800 28px/1.15 'Manrope', sans-serif;
  letter-spacing: -0.5px;
}
.hero-credit { margin: 8px 0 0; color: var(--sub); font-size: 14px; }
.hero-card.linked {
  text-decoration: none;
  color: inherit;
  cursor: pointer;
}
.hero-card.linked:hover h3 { color: var(--blue); }

.stats {
  margin-top: 16px;
  display: grid;
  gap: 10px;
}
.stats.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.stats.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.stat {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: color-mix(in srgb, var(--blue) 4%, var(--off));
  padding: 12px 14px;
}
.stat label {
  display: block;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--sub);
}
.stat b {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font: 800 22px/1 'Manrope', sans-serif;
  letter-spacing: -0.4px;
}
.stat em {
  display: block;
  margin-top: 5px;
  font: 700 12px/1.2 'Manrope', sans-serif;
  font-style: normal;
  color: var(--sub);
}
.stat b.up, .stat em.up, .move.up, .c-metric em.up { color: #0f8a4b; }
.stat b.down, .stat em.down, .move.down, .c-metric em.down { color: #c62828; }
html[data-theme='dark'] .stat b.up,
html[data-theme='dark'] .stat em.up,
html[data-theme='dark'] .move.up,
html[data-theme='dark'] .c-metric em.up { color: #3dd68c; }
html[data-theme='dark'] .stat b.down,
html[data-theme='dark'] .stat em.down,
html[data-theme='dark'] .move.down,
html[data-theme='dark'] .c-metric em.down { color: #ff7b7b; }

.tri {
  width: 0;
  height: 0;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  display: inline-block;
}
.tri.up { border-bottom: 8px solid currentColor; }
.tri.down { border-top: 8px solid currentColor; }

.chart-table {
  --cols: 3;
  margin-top: 14px;
  display: grid;
  gap: 10px;
  background: transparent;
  border: 0;
  overflow: visible;
}
.chart-head {
  display: none;
}
.chart-row {
  display: block;
  color: inherit;
  text-decoration: none;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--card);
  overflow: hidden;
}
.chart-row:hover { background: color-mix(in srgb, var(--blue) 5%, var(--card)); }
/* Mobile-first: rank + song on top, metrics in a 2-col strip below */
.chart-row .row-scroll {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 10px 8px;
  min-width: 0;
  padding: 12px;
  overflow: visible;
}
.chart-row .c-rank {
  flex: 0 0 44px;
}
.chart-row .c-song {
  flex: 1 1 calc(100% - 56px);
  min-width: 0;
}
.chart-row .row-scroll > .c-metric {
  flex: 1 1 calc(50% - 8px);
  min-width: calc(50% - 8px);
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--off);
}
.c-rank {
  display: grid;
  justify-items: center;
  gap: 6px;
}
.c-rank b {
  display: inline-grid;
  place-items: center;
  min-width: 36px;
  height: 36px;
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--off);
  font: 800 15px/1 'Manrope', sans-serif;
  color: var(--ink);
}
.rank-move {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  background: #eef1f6;
  color: #64748b;
  font: 800 11px/1 'Manrope', sans-serif;
}
.rank-move.up {
  background: #e8f8ef;
  color: #14804a;
}
.rank-move.down {
  background: #fdecee;
  color: #c6283a;
}
.c-rank b.top2 {
  color: #4b5563;
  background: linear-gradient(145deg, #f7f8fa, #d5d9e0);
  border: 2px solid #a8b0bc;
}
.c-rank b.top3 {
  color: #8a4a12;
  background: linear-gradient(145deg, #ffe4c8, #e0a06a);
  border: 2px solid #c67a3a;
}
.chart-row.top2 {
  box-shadow: inset 3px 0 0 #a8b0bc;
  background:
    linear-gradient(90deg, rgba(184, 192, 204, 0.18), transparent 42%),
    var(--card);
}
.chart-row.top2 .row-thumb { border-color: #a8b0bc; }
.chart-row.top3 {
  box-shadow: inset 3px 0 0 #c67a3a;
  background:
    linear-gradient(90deg, rgba(198, 122, 58, 0.16), transparent 42%),
    var(--card);
}
.chart-row.top3 .row-thumb { border-color: #c67a3a; }
html[data-theme='dark'] .c-rank b.top2 {
  color: #e8edf5;
  background: linear-gradient(145deg, #3a4456, #243044);
  border-color: #c0c8d4;
}
html[data-theme='dark'] .c-rank b.top3 {
  color: #ffc090;
  background: linear-gradient(145deg, #5a3418, #3a2416);
  border-color: #d4894a;
}
html[data-theme='dark'] .chart-row.top2 {
  border-color: #c0c8d4;
  background:
    linear-gradient(135deg, rgba(192, 200, 212, 0.12), transparent 46%),
    var(--card);
}
html[data-theme='dark'] .chart-row.top3 {
  border-color: #d4894a;
  background:
    linear-gradient(135deg, rgba(212, 137, 74, 0.12), transparent 46%),
    var(--card);
}
.c-song {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.row-thumb {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  overflow: hidden;
  flex: none;
  background: var(--off);
  border: 1px solid var(--line);
}
.row-thumb.wide {
  width: 72px;
  height: 42px;
}
.row-thumb.round { border-radius: 999px; }
.row-copy { min-width: 0; }
.row-copy .artist {
  margin: 3px 0 0;
  color: var(--blue);
  font: 750 13px/1.25 'Manrope', sans-serif;
}
.row-copy .sub {
  margin: 2px 0 0;
  color: var(--sub);
  font-size: 12px;
}
.row-copy .title {
  margin: 0;
  font: 800 15px/1.25 'Manrope', sans-serif;
  letter-spacing: -0.2px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.c-metric {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.c-metric::before {
  content: attr(data-label);
  color: var(--blue);
  font: 800 10px/1 'Manrope', sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.c-metric strong {
  font: 800 13px/1.15 'Manrope', sans-serif;
  letter-spacing: -0.2px;
}
.c-metric em {
  font: 700 12px/1.2 'Manrope', sans-serif;
  font-style: normal;
  color: var(--sub);
}
.c-metric strong.up { color: #14804a; }
.c-metric strong.down { color: #c6283a; }
.move {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: 800 13px/1 'Manrope', sans-serif;
}
.move .dash { color: var(--sub); font-style: normal; }

.load-more-wrap {
  margin-top: 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}
.load-more-wrap .showing {
  margin: 0;
  color: var(--sub);
  font-size: 13px;
}
.load-more-btn {
  min-height: 42px;
  padding: 0 18px;
  border: 1px solid var(--blue);
  border-radius: 999px;
  background: color-mix(in srgb, var(--blue) 12%, var(--card));
  color: var(--blue);
  font: 800 13.5px/1 'Manrope', sans-serif;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.15s ease;
}
.load-more-btn:hover {
  background: color-mix(in srgb, var(--blue) 20%, var(--card));
  transform: translateY(-1px);
}

@media (max-width: 900px) {
  .charts-hero {
    min-height: 240px;
    padding: 22px 0 26px;
  }
  .charts-hero h1 { font-size: 34px; }
  .board-toolbar {
    align-items: start;
    flex-direction: column;
  }
  .board-controls {
    justify-content: flex-start;
    width: 100%;
    flex-wrap: wrap;
  }
  .board-controls .control-btn,
  .board-controls .date-btn {
    flex: 1 1 auto;
    min-width: 0;
  }
  .updated { width: 100%; }
  .hero-card,
  .hero-card.wide {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .hero-cover,
  .hero-cover.wide {
    width: 100%;
    max-width: none;
    min-height: 220px;
    aspect-ratio: 1;
  }
  .hero-cover.wide { aspect-ratio: 16 / 10; min-height: 160px; }
  .hero-body h3 { font-size: 24px; }
  .stats.cols-3,
  .stats.cols-4 { grid-template-columns: 1fr 1fr; }
}

/* Desktop / wide: single horizontal row */
@media (min-width: 901px) {
  .chart-row .row-scroll {
    display: grid;
    grid-template-columns: 48px minmax(0, 1.5fr) repeat(var(--cols, 4), minmax(72px, 0.7fr));
    gap: 10px 12px;
    align-items: center;
    padding: 12px 14px;
  }
  .chart-row .c-rank,
  .chart-row .c-song {
    flex: none;
  }
  .chart-row .row-scroll > .c-metric {
    flex: none;
    min-width: 0;
    margin: 0;
    padding: 0 0 0 10px;
    border: 0;
    border-left: 1px solid var(--line);
    border-radius: 0;
    background: transparent;
  }
  .c-metric strong { font-size: 14px; }
}
</style>
