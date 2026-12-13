<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AdminCommentBotPanel from './AdminCommentBotPanel.vue'
import AdminBotCampaignsHistory from './AdminBotCampaignsHistory.vue'
import {
  adjustAdminContestantVotes,
  cancelAdminBotCampaign,
  closeAdminPoll,
  createAdminBotCampaign,
  createAdminContestant,
  createAdminRound,
  deleteAdminRound,
  finishAdminRound,
  generateAdminVersus,
  getAdminArtists,
  getAdminBotCampaign,
  getAdminBotCampaigns,
  getAdminMetrics,
  getAdminRounds,
  launchAdminRound,
  updateAdminRound,
} from '../../services/api/adminApi'
import { getPoll, getPollResults } from '../../services/api/pollsApi'
import { subscribePollRealtime } from '../../services/api/realtimeApi'
import {
  mergeContestantsWithPublicResults,
  startPublicResultsAggregator,
  subscribePublicResults,
} from '../../services/pollResults'
import { translate } from '../../i18n'

const props = defineProps({
  pollId: {
    type: String,
    required: true,
  },
})

const db = null

const buildRoundPayload = (round, extra = {}) => {
  const { contestants: _contestants, artist: _artist, ...rest } = round || {}
  return { ...rest, ...extra }
}

const poll = ref(null)
const artists = ref([])
const contestants = ref([])
const rounds = ref([])
const activeRoundContestants = ref([])
const recentActivity = ref([])
const publicResults = ref(null)
const selectedRoundId = ref('')
const winnersToAdvance = ref(2)
const manualVoteAmounts = ref({})
const adjustingVoteContestantId = ref('')
const botCampaigns = ref([])
const isBotCampaignModalOpen = ref(false)
const botCampaignContestant = ref(null)
const botCampaignForm = ref({
  amount: 100,
  botsCount: 25,
  durationMinutes: 10,
})
const botCampaignNamePreview = ref([])
const botCampaignModalError = ref('')
const isStartingBotCampaign = ref(false)
const cancellingBotCampaignId = ref('')
const botCampaignDetail = ref(null)
const isBotCampaignDetailOpen = ref(false)
const isLoadingBotCampaignDetail = ref(false)
const monitorBootError = ref('')
let botCampaignsTimer = null
let botCampaignDetailTimer = null
const commentBotPanelRef = ref(null)
const campaignHistoryRef = ref(null)

const hasRunningBotCampaigns = () =>
  (botCampaigns.value || []).some(
    (campaign) => campaign.status === 'running' || campaign.status === 'paused',
  )

const runningBotCampaigns = computed(() =>
  (botCampaigns.value || []).filter(
    (campaign) => campaign.status === 'running' || campaign.status === 'paused',
  ),
)

const SAMPLE_BOT_FIRST = [
  'Army', 'Blink', 'Stay', 'Once', 'Midzy', 'Atiny', 'Carat', 'Sofi', 'Dani', 'Nova', 'Kai', 'Mina',
]
const SAMPLE_BOT_SECOND = [
  'Fan', 'Lover', 'Wave', 'Heart', 'Dream', 'Light', 'Sky', 'Glow', 'Beat', 'Vibe', 'Spark', 'Bloom',
]
const SAMPLE_BOT_SUFFIX = ['07', '13', '99', 'x', 'xo', 'latam', 'vip']

const refreshBotNamePreview = (botsCount = botCampaignForm.value.botsCount) => {
  const count = Math.min(8, Math.max(3, Math.trunc(Number(botsCount) || 5)))
  const names = new Set()
  let guard = 0
  while (names.size < count && guard < 80) {
    guard += 1
    const a = SAMPLE_BOT_FIRST[Math.floor(Math.random() * SAMPLE_BOT_FIRST.length)]
    const b = SAMPLE_BOT_SECOND[Math.floor(Math.random() * SAMPLE_BOT_SECOND.length)]
    const s = SAMPLE_BOT_SUFFIX[Math.floor(Math.random() * SAMPLE_BOT_SUFFIX.length)]
    names.add(Math.random() > 0.5 ? `${a}${b}${s}` : `${a}_${b}`)
  }
  botCampaignNamePreview.value = [...names]
}
const roundForm = ref({
  title: '',
  titleEn: '',
  type: 'list',
  endAt: '',
})
const isFinishPollModalOpen = ref(false)
const isRoundModalOpen = ref(false)
const isCreatingRound = ref(false)
const roundToDelete = ref(null)
const isDeletingRound = ref(false)
const opponentMatchToFix = ref(null)
const opponentSearch = ref('')
const isAddingOpponent = ref('')
const isFillingMissingWinners = ref(false)
const roundEndAtInput = ref(null)
const errorMessage = ref('')
const successMessage = ref('')
const guidedLoading = ref(null)
const isClosingPoll = ref(false)
let unsubscribeRealtime = null
let lastListenedRoundId = ''
let realtimeRefreshThrottle = 0
let resultsSoftRefreshSeq = 0
let voteDeltaFlushTimer = null
const pendingVoteDeltas = []

const currentResultsTotal = () =>
  (publicResults.value?.results || []).reduce(
    (sum, row) => sum + Number(row.totalVotes || 0),
    0,
  )

const applyPublicResultsSafely = (results, { allowDecrease = false } = {}) => {
  const nextRows = Array.isArray(results?.results) ? results.results : []
  const incomingRoundId = results?.roundId != null && results?.roundId !== ''
    ? String(results.roundId)
    : ''
  const currentRoundId = activeRound.value?.id ? String(activeRound.value.id) : ''

  if (incomingRoundId && currentRoundId && incomingRoundId !== currentRoundId) {
    return false
  }

  // Never blank the ranking with an empty/partial payload while we already have data.
  if (!nextRows.length && publicResults.value?.results?.length) {
    return false
  }

  const cachedRoundId = publicResults.value?.roundId != null && publicResults.value?.roundId !== ''
    ? String(publicResults.value.roundId)
    : ''
  const roundChanged = Boolean(cachedRoundId && incomingRoundId && cachedRoundId !== incomingRoundId)
  const isDraftRound = activeRound.value?.status === 'draft'

  if (
    !allowDecrease &&
    !roundChanged &&
    !isDraftRound &&
    publicResults.value?.results?.length &&
    nextRows.length
  ) {
    const currentTotal = currentResultsTotal()
    const nextTotal = nextRows.reduce((sum, row) => sum + Number(row.totalVotes || 0), 0)
    // Bot campaigns can make API snapshots lag; ignore big downward jumps that look like a wipe.
    if (currentTotal > 20 && nextTotal < currentTotal * 0.7) {
      return false
    }
  }

  publicResults.value = results
  return true
}

const softRefreshPublicResults = async ({ force = false } = {}) => {
  if (!activeRound.value?.id) {
    return
  }

  // While bot campaigns run, live vote_delta already moves the ranking.
  // Extra API refreshes fight those updates and make the panel flicker/blank.
  if (!force && hasRunningBotCampaigns()) {
    return
  }

  const seq = ++resultsSoftRefreshSeq
  try {
    const results = await getPollResults({
      pollId: props.pollId,
      roundId: activeRound.value.id,
    })
    if (seq !== resultsSoftRefreshSeq) {
      return
    }
    applyPublicResultsSafely(results, { allowDecrease: force })
  } catch {
    // Keep current ranking if soft refresh fails.
  }
}

const applyVoteDeltaLocally = (payload) => {
  const artistId = String(payload.artistId || '')
  const contestantId = String(payload.contestantId || '')
  const amount = Math.max(1, Number(payload.amount || 1))
  const payloadRoundId = payload.roundId ? String(payload.roundId) : ''
  const currentRoundId = activeRound.value?.id ? String(activeRound.value.id) : ''
  if (payloadRoundId && currentRoundId && payloadRoundId !== currentRoundId) {
    return
  }
  if (!amount || (!artistId && !contestantId)) return

  if (publicResults.value?.results?.length) {
    publicResults.value = {
      ...publicResults.value,
      results: publicResults.value.results.map((row) => {
        const sameArtist = artistId && String(row.artistId) === artistId
        const sameContestant = contestantId && String(row.contestantId || row.id) === contestantId
        if (!sameArtist && !sameContestant) {
          return row
        }
        return {
          ...row,
          votes: Number(row.votes || 0) + amount,
          totalVotes: Number(row.totalVotes || 0) + amount,
        }
      }),
    }
  }

  if (activeRoundContestants.value.length) {
    activeRoundContestants.value = activeRoundContestants.value.map((contestant) => {
      const sameArtist = artistId && String(contestant.artistId) === artistId
      const sameContestant = contestantId && String(contestant.id) === contestantId
      if (!sameArtist && !sameContestant) {
        return contestant
      }
      return {
        ...contestant,
        votes: Number(contestant.votes || 0) + amount,
        totalVotes: Number(contestant.totalVotes || 0) + amount,
      }
    })
  }
}

const flushPendingVoteDeltas = () => {
  voteDeltaFlushTimer = null
  if (!pendingVoteDeltas.length) {
    return
  }

  // Keep the UI responsive under bot floods: fold ranking deltas, show a short activity sample.
  const batch = pendingVoteDeltas.splice(0, pendingVoteDeltas.length)
  const rankingDelta = new Map()

  for (const payload of batch) {
    const key = `${payload.contestantId || ''}:${payload.artistId || ''}`
    const amount = Math.max(1, Number(payload.amount || 1))
    const current = rankingDelta.get(key) || {
      contestantId: payload.contestantId,
      artistId: payload.artistId,
      amount: 0,
    }
    current.amount += amount
    rankingDelta.set(key, current)
  }

  for (const delta of rankingDelta.values()) {
    applyVoteDeltaLocally(delta)
  }

  const activitySample = batch.slice(-12).reverse().map((payload) => {
    const createdAt = toValidDate(payload.createdAt) || new Date()
    return {
      id: `live-${createdAt.getTime()}-${payload.userDisplayName || 'fan'}-${Math.random()}`,
      roundId: payload.roundId || null,
      artistId: payload.artistId,
      userId: payload.userId || `fan:${payload.userDisplayName || 'fan'}`,
      userDisplayName: payload.userDisplayName || translate('admin.monitor.userFallback'),
      userPhotoURL: payload.userPhotoUrl || null,
      amount: Number(payload.amount || 1),
      createdAt: {
        toMillis: () => createdAt.getTime(),
      },
    }
  })

  recentActivity.value = [...activitySample, ...recentActivity.value].slice(0, 40)
}

const queueVoteDelta = (payload) => {
  if (!payload) return
  const payloadRoundId = payload.roundId ? String(payload.roundId) : ''
  const currentRoundId = activeRound.value?.id ? String(activeRound.value.id) : ''
  if (payloadRoundId && currentRoundId && payloadRoundId !== currentRoundId) {
    return
  }
  // Soften bot floods: keep only the newest events.
  pendingVoteDeltas.push(payload)
  if (pendingVoteDeltas.length > 80) {
    pendingVoteDeltas.splice(0, pendingVoteDeltas.length - 80)
  }
  if (voteDeltaFlushTimer) {
    return
  }
  voteDeltaFlushTimer = window.setTimeout(flushPendingVoteDeltas, 1200)
}
let metricsTimer = null
const serverMetrics = ref(null)
let unsubscribePoll = null
let unsubscribeContestants = null
let unsubscribeRounds = null
let unsubscribeActiveRoundContestants = null
let unsubscribePublicResults = null
let stopResultsAggregator = null

const getArtist = (artistId) => artists.value.find((artist) => artist.id === artistId)
const getArtistImage = (artist) =>
  artist?.image || artist?.imageUrl || artist?.photo || artist?.photoURL || artist?.foto || artist?.photoUrl || artist?.metadata?.image || artist?.metadata?.imageUrl || artist?.metadata?.photoUrl || artist?.metadata?.banner || artist?.banner || ''
const getArtistGroup = (artist) => artist?.group || artist?.fandom || artist?.metadata?.group || ''

const getUserName = (user) => user?.displayName || user?.username || user?.name || user?.email || translate('admin.monitor.userFallback')
const getUserAvatar = (user) => user?.photoURL || user?.avatar || user?.image || ''

const rankedContestants = computed(() =>
  contestants.value
    .map((contestant) => {
      const totalVotes = Number(
        contestant.totalVotes ??
          Number(contestant.votes || 0) + Number(contestant.manualVotes || 0),
      )
      return {
        ...contestant,
        artist: getArtist(contestant.artistId),
        totalVotes,
      }
    })
    .sort((current, next) => next.totalVotes - current.totalVotes),
)

const activeRound = computed(() =>
  rounds.value.find((round) => round.id === selectedRoundId.value)
    || rounds.value.find((round) => round.id === poll.value?.activeRoundId)
    || rounds.value.find((round) => round.status === 'live')
    || rounds.value[0]
    || null,
)

const activeRoundIndex = computed(() =>
  rounds.value.findIndex((round) => round.id === activeRound.value?.id),
)

const nextRound = computed(() => {
  if (activeRoundIndex.value < 0) {
    return null
  }

  return rounds.value[activeRoundIndex.value + 1] || null
})

const isNextRoundLocked = computed(() =>
  Boolean(nextRound.value && nextRound.value.status !== 'draft'),
)

// Regla: una fase solo se puede lanzar si TODAS las fases anteriores estan cerradas con ganadores.
const canLaunchRound = (round) => {
  const index = rounds.value.findIndex((item) => item.id === round.id)
  if (index <= 0) {
    return true
  }

  for (let i = 0; i < index; i += 1) {
    const previous = rounds.value[i]
    const winnerIds = previous.winnerIds || previous.config?.winnerIds || []
    if (previous.status !== 'closed' || !winnerIds.length) {
      return false
    }
  }

  return true
}

const activeRoundArtistIds = computed(() =>
  new Set(activeRoundContestants.value.map((contestant) => contestant.artistId)),
)

const activeRoundVotes = computed(() => {
  if (!activeRound.value) return []
  return recentActivity.value.filter((vote) =>
    vote.roundId ? vote.roundId === activeRound.value.id : activeRoundArtistIds.value.has(vote.artistId),
  )
})

const activeRoundRanking = computed(() =>
  mergeContestantsWithPublicResults(activeRoundContestants.value, publicResults.value)
    .map((contestant) => {
      const totalVotes = Math.max(0, Number(contestant.totalVotes || 0))

      return {
        ...contestant,
        artist: getArtist(contestant.artistId),
        totalVotes,
      }
    })
    .sort((current, next) => next.totalVotes - current.totalVotes),
)

const isActiveRoundVersus = computed(() => activeRound.value?.type === 'versus')

const activeRoundVersusMatches = computed(() => {
  const roundId = activeRound.value?.id || 'round'
  const contestants = mergeContestantsWithPublicResults(activeRoundContestants.value, publicResults.value)
    .map((contestant) => ({
      ...contestant,
      artist: getArtist(contestant.artistId) || contestant.artist,
      totalVotes: Math.max(0, Number(contestant.totalVotes || 0)),
      matchGroup: Number(contestant.matchGroup || 0),
      matchOrder: Number(contestant.matchOrder || 0),
      order: Number(contestant.order || 0),
    }))
    .sort((current, next) => {
      const groupDiff = current.matchGroup - next.matchGroup
      if (groupDiff) return groupDiff
      const orderDiff = current.matchOrder - next.matchOrder
      if (orderDiff) return orderDiff
      return current.order - next.order
    })

  const grouped = contestants.reduce((groups, contestant) => {
    if (!contestant.matchGroup) {
      return groups
    }
    const group = groups.get(contestant.matchGroup) || []
    group.push(contestant)
    groups.set(contestant.matchGroup, group)
    return groups
  }, new Map())

  const toMatch = (groupNumber, pair) => {
    const votes = pair.map((contestant) => Math.max(0, Number(contestant.totalVotes || 0)))
    const totalVotes = votes.reduce((sum, value) => sum + value, 0)
    const percents = votes.map((value) => (totalVotes ? (value / totalVotes) * 100 : 0))
    const leadVotes = Math.max(0, ...votes)
    return {
      id: `${roundId}-${groupNumber}`,
      groupNumber,
      title: translate('polls.detail.duelTitle', { number: groupNumber }),
      totalVotes,
      split: pair.length === 2
        ? { left: percents[0] || 0, right: percents[1] || 0 }
        : null,
      contestants: pair.map((contestant, index) => ({
        ...contestant,
        matchTotalVotes: totalVotes,
        matchPercent: percents[index] || 0,
        matchPercentLabel: `${(percents[index] || 0).toFixed(2)}%`,
        isMatchLeader: totalVotes > 0 && votes[index] === leadVotes,
      })),
    }
  }

  if (grouped.size) {
    return [...grouped.entries()]
      .sort(([currentGroup], [nextGroup]) => currentGroup - nextGroup)
      .map(([groupNumber, pair]) => toMatch(groupNumber, pair))
  }

  const matches = []
  for (let index = 0; index < contestants.length; index += 2) {
    matches.push(toMatch(Math.floor(index / 2) + 1, contestants.slice(index, index + 2)))
  }
  return matches
})

const versusMatchWinners = computed(() =>
  activeRoundVersusMatches.value
    .map((match) => {
      const contestants = [...(match.contestants || [])]
      if (!contestants.length) {
        return null
      }

      return contestants.sort(
        (current, next) => Number(next.totalVotes || 0) - Number(current.totalVotes || 0),
      )[0]
    })
    .filter(Boolean),
)

const canFixVersusPairs = computed(() => activeRound.value?.status === 'draft')

const incompleteVersusMatches = computed(() =>
  activeRoundVersusMatches.value.filter((match) => match.contestants.length === 1),
)

const previousActiveRound = computed(() => {
  if (activeRoundIndex.value <= 0) {
    return null
  }

  return rounds.value[activeRoundIndex.value - 1] || null
})

const previousWinnerIdsForActive = computed(() =>
  (previousActiveRound.value?.winnerIds || previousActiveRound.value?.config?.winnerIds || []).map(String),
)

const presentArtistIds = computed(
  () => new Set(activeRoundContestants.value.map((contestant) => String(contestant.artistId))),
)

const missingPreviousWinners = computed(() =>
  previousWinnerIdsForActive.value
    .filter((artistId) => !presentArtistIds.value.has(artistId))
    .map((artistId) => getArtist(artistId) || artists.value.find((artist) => String(artist.id) === artistId))
    .filter(Boolean),
)

const opponentPickerArtists = computed(() => {
  const query = opponentSearch.value.trim().toLowerCase()
  const preferredIds = new Set(missingPreviousWinners.value.map((artist) => String(artist.id)))
  const preferred = missingPreviousWinners.value
  const rest = artists.value.filter(
    (artist) => !presentArtistIds.value.has(String(artist.id)) && !preferredIds.has(String(artist.id)),
  )
  const list = [...preferred, ...rest]

  if (!query) {
    return list.slice(0, preferred.length ? 40 : 30)
  }

  return list
    .filter((artist) => {
      const name = String(artist.name || '').toLowerCase()
      const group = String(artist.group || artist.fandom || '').toLowerCase()
      return name.includes(query) || group.includes(query)
    })
    .slice(0, 40)
})

const totalActiveRoundVotes = computed(() =>
  activeRoundRanking.value.reduce(
    (total, contestant) => total + Number(contestant.totalVotes || 0),
    0,
  ),
)

const recentRoundVotes = computed(() =>
  activeRoundVotes.value
    .slice()
    .sort((current, next) => (next.createdAt?.toMillis?.() || 0) - (current.createdAt?.toMillis?.() || 0))
    .slice(0, 12)
    .map((vote) => ({
      ...vote,
      artist: getArtist(vote.artistId),
      user: {
        id: vote.userId,
        displayName: vote.userDisplayName,
        photoURL: vote.userPhotoURL,
      },
    })),
)

const userVoteLeaders = computed(() => {
  const totals = new Map()

  activeRoundVotes.value.forEach((vote) => {
    const current = totals.get(vote.userId) || {
      userId: vote.userId,
      amount: 0,
      user: {
        id: vote.userId,
        displayName: vote.userDisplayName,
        photoURL: vote.userPhotoURL,
      },
    }

    current.amount += Number(vote.amount || 1)
    totals.set(vote.userId, current)
  })

  return [...totals.values()].sort((current, next) => next.amount - current.amount).slice(0, 8)
})

const launchableRound = computed(() =>
  rounds.value.find(
    (round) => round.status !== 'live' && round.status !== 'closed' && canLaunchRound(round),
  ) || null,
)

// Paso guiado: dice en que estado esta la votacion y cual es la accion principal a hacer ahora.
const guidedStep = computed(() => {
  const status = poll.value?.status || 'draft'

  if (status === 'closed') {
    return {
      label: 'Votación cerrada',
      hint: 'Esta votación terminó. Los resultados ya están publicados.',
      tone: 'slate',
      actionLabel: '',
      action: null,
    }
  }

  if (status === 'live') {
    return {
      label: 'En vivo',
      hint: `Fase activa: "${activeRound.value?.title || '—'}". Los usuarios están votando en tiempo real.`,
      tone: 'emerald',
      actionLabel: `Finalizar fase y avanzar top ${winnersToAdvance.value}`,
      action: 'finish',
    }
  }

  if (status === 'selecting_winners') {
    if (launchableRound.value) {
      return {
        label: 'Ganadores elegidos',
        hint: `Listo. Ahora lanza la siguiente fase: "${launchableRound.value.title}".`,
        tone: 'cyan',
        actionLabel: `Lanzar ${launchableRound.value.title}`,
        action: 'launch',
      }
    }

    return {
      label: 'Eligiendo ganadores',
      hint: 'Los usuarios están esperando. Cuando no haya más fases, cierra la votación.',
      tone: 'amber',
      actionLabel: 'Cerrar votación',
      action: 'close',
    }
  }

  // Borrador
  if (!rounds.value.length) {
    return {
      label: 'Borrador',
      hint: 'Crea la primera fase para empezar la votación.',
      tone: 'cyan',
      actionLabel: 'Crear fase',
      action: 'createRound',
    }
  }

  if (launchableRound.value) {
    return {
      label: 'Lista para iniciar',
      hint: `Lanza la fase "${launchableRound.value.title}" para que los usuarios voten.`,
      tone: 'cyan',
      actionLabel: `Lanzar ${launchableRound.value.title}`,
      action: 'launch',
    }
  }

  return {
    label: 'Pendiente',
    hint: 'Elige los ganadores de la fase anterior para habilitar la siguiente.',
    tone: 'amber',
    actionLabel: '',
    action: null,
  }
})

const guidedToneClass = computed(
  () =>
    ({
      emerald: 'border-emerald-300/30 from-emerald-500/15',
      cyan: 'border-cyan-300/30 from-cyan-500/15',
      amber: 'border-amber-300/30 from-amber-500/15',
      slate: 'border-white/15 from-white/5',
    })[guidedStep.value.tone] || 'border-white/15 from-white/5',
)

const guidedLoadingTitle = computed(() => guidedLoading.value?.title || 'Procesando accion')
const guidedLoadingHint = computed(() => guidedLoading.value?.hint || 'Estamos actualizando la votacion.')

const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))

const runGuidedAction = async () => {
  if (guidedLoading.value) {
    return
  }

  const step = guidedStep.value

  if (step.action === 'createRound') {
    isRoundModalOpen.value = true
    return
  }

  if (step.action === 'launch' && launchableRound.value) {
    guidedLoading.value = {
      title: 'Lanzando en vivo',
      hint: `Publicando "${launchableRound.value.title}" para los usuarios en tiempo real.`,
    }

    try {
      await Promise.all([
        updateRoundStatus(launchableRound.value, 'live'),
        sleep(900),
      ])
    } finally {
      guidedLoading.value = null
    }
    return
  }

  if (step.action === 'finish') {
    guidedLoading.value = {
      title: 'Finalizando fase',
      hint: 'Guardando ganadores y preparando el siguiente paso.',
    }

    try {
      await Promise.all([
        finishActiveRound(),
        sleep(900),
      ])
    } finally {
      guidedLoading.value = null
    }
    return
  }

  if (step.action === 'close') {
    isFinishPollModalOpen.value = true
  }
}

const formatUptime = (seconds) => {
  const total = Math.max(0, Math.floor(Number(seconds || 0)))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) {
    return `${h}h ${m}m`
  }
  return `${m}m`
}

const consumptionLevel = computed(() => {
  const rpm = Number(serverMetrics.value?.requestsPerMinute || 0)
  if (rpm < 200) {
    return { label: 'Bajo', tone: 'text-emerald-300' }
  }
  if (rpm < 1000) {
    return { label: 'Medio', tone: 'text-amber-300' }
  }
  return { label: 'Alto', tone: 'text-red-300' }
})

const loadServerMetrics = async () => {
  try {
    serverMetrics.value = await getAdminMetrics()
  } catch {
    // Silencioso: si falla, simplemente no se actualiza el panel de consumo.
  }
}

const toValidDate = (value) => {
  if (!value) return null
  const date = value?.toDate?.() || new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const toApiDate = (value) => {
  const date = toValidDate(value)
  return date ? date.toISOString() : null
}

const openDatePicker = (input) => {
  input?.focus()
  input?.showPicker?.()
}

const formatDate = (value) => {
  const date = toValidDate(value)
  return date
    ? new Intl.DateTimeFormat('es', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)
    : translate('polls.list.noDate')
}

const formatTime = (value) => {
  const date = toValidDate(value)
  return date
    ? new Intl.DateTimeFormat('es', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(date)
    : translate('common.status.ready')
}

const percentFor = (votes, total) => {
  if (!total) {
    return '0.00%'
  }

  return `${((votes / total) * 100).toFixed(2)}%`
}

const winnerCountOptions = computed(() => {
  const maxContestants = Math.max(activeRoundRanking.value.length, 1)
  return Array.from({ length: maxContestants }, (_, index) => index + 1)
})

const loadArtists = async () => {
  const rows = await getAdminArtists()
  artists.value = rows.map((artist) => ({
    ...(artist.metadata || {}),
    ...artist,
    id: String(artist.id),
  }))
}

const listenPoll = () => {
  getPoll(props.pollId)
    .then((row) => {
      const config = row?.config || {}
      poll.value = row ? {
        ...config,
        ...row,
        id: String(row.id),
        activeRoundId: config.activeRoundId || row.activeRoundId || '',
        year: Number(config.year || row.year || new Date().getFullYear()),
      } : null
    })
    .catch(() => {
      errorMessage.value = translate('admin.monitor.errors.listenPoll')
    })
}

const listenContestants = () => {
  getPoll(props.pollId)
    .then((row) => {
      contestants.value = (row?.contestants || [])
        .filter((contestant) => !contestant.roundId)
        .map((contestant) => ({
          ...(contestant.metadata || {}),
          ...contestant,
          id: String(contestant.id),
          artistId: String(contestant.artistId),
          totalVotes: Number(contestant.totalVotes ?? Number(contestant.votes || 0) + Number(contestant.manualVotes || 0)),
        }))
    })
    .catch(() => {
      errorMessage.value = translate('admin.monitor.errors.listenVotes')
    })
}

const listenRounds = () => {
  getAdminRounds(props.pollId)
    .then((roundRows) => {
      rounds.value = roundRows.map((round) => ({
        ...(round.config || {}),
        ...round,
        id: String(round.id),
        type: round.type === 'versus' ? 'versus' : 'list',
        endAt: round.endsAt || round.config?.endAt || round.config?.endsAt || '',
        winnerIds: round.config?.winnerIds || [],
        contestants: (round.contestants || []).map((contestant) => {
          const songId = contestant.songId ? String(contestant.songId) : ''
          const song = contestant.song
          const artist = song
            ? {
                ...(contestant.artist || {}),
                name: song.title,
                photoUrl: song.coverUrl || contestant.artist?.photoUrl,
                group: contestant.artist?.name || '',
                fandom: contestant.artist?.name || '',
              }
            : contestant.artist
          return {
            ...(contestant.metadata || {}),
            ...contestant,
            id: String(contestant.id),
            songId,
            artist,
            artistId: songId ? `song:${songId}` : String(contestant.artistId),
            matchGroup: Number(contestant.matchGroup || contestant.metadata?.matchGroup || 0),
            matchOrder: Number(contestant.matchOrder || contestant.metadata?.matchOrder || 0),
            order: Number(contestant.order || contestant.metadata?.order || 0),
            totalVotes: Number(contestant.totalVotes ?? Number(contestant.votes || 0) + Number(contestant.manualVotes || 0)),
          }
        }),
      }))

      if (!selectedRoundId.value || !rounds.value.some((round) => round.id === selectedRoundId.value)) {
        selectedRoundId.value = rounds.value.find((round) => round.status === 'live')?.id || rounds.value[0]?.id || ''
      }

      listenActiveRoundContestants()
      if (!stopResultsAggregator) {
        restartResultsAggregator()
      }
    })
    .catch(() => {
      errorMessage.value = translate('admin.monitor.errors.listenRounds')
    })
}

const selectRound = (roundId) => {
  selectedRoundId.value = roundId
  listenActiveRoundContestants({ force: true })
  restartResultsAggregator()
}

const listenActiveRoundContestants = ({ force = false } = {}) => {
  const roundId = activeRound.value?.id ? String(activeRound.value.id) : ''

  if (!force && roundId && roundId === lastListenedRoundId && unsubscribePublicResults) {
    return
  }

  unsubscribeActiveRoundContestants?.()
  unsubscribePublicResults?.()
  lastListenedRoundId = roundId

  if (!activeRound.value) {
    activeRoundContestants.value = []
    publicResults.value = null
    recentActivity.value = []
    return
  }

  publicResults.value = null
  recentActivity.value = []

  activeRoundContestants.value = (activeRound.value.contestants || []).map((contestant) => ({
    ...contestant,
    artistId: String(contestant.artistId),
    roundId: contestant.roundId ? String(contestant.roundId) : roundId,
    matchGroup: Number(contestant.matchGroup || 0),
    matchOrder: Number(contestant.matchOrder || 0),
    order: Number(contestant.order || 0),
  }))

  unsubscribePublicResults = subscribePublicResults(db, {
    pollId: props.pollId,
    roundId: activeRound.value.id,
    onData: (results) => {
      // While bots are active, ignore periodic API snapshots that lag and blank/flicker the UI.
      if (hasRunningBotCampaigns()) {
        return
      }
      applyPublicResultsSafely(results, {
        allowDecrease: activeRound.value?.status === 'draft',
      })
      if (!recentActivity.value.length && Array.isArray(results?.recentActivity)) {
        recentActivity.value = results.recentActivity
      }
    },
    onError: () => {
      errorMessage.value = translate('admin.monitor.errors.listenResults')
    },
  })
}

const restartResultsAggregator = () => {
  stopResultsAggregator?.()
  stopResultsAggregator = null

  if (!activeRound.value?.id) {
    return
  }

  stopResultsAggregator = startPublicResultsAggregator({
    db,
    pollId: props.pollId,
    getRound: () => activeRound.value,
    onError: () => {
      errorMessage.value = translate('admin.monitor.errors.aggregate')
    },
  })
}

const updateRoundStatus = async (round, status) => {
  errorMessage.value = ''
  successMessage.value = ''

  if (!round?.id) {
    errorMessage.value = translate('admin.monitor.errors.selectRound')
    return
  }

  try {
    if (status === 'live') {
      // Accion atomica de 1 clic: el backend cierra otras fases, fija la activa y valida
      // que las fases anteriores ya tengan ganadores elegidos.
      await launchAdminRound(props.pollId, round.id)
    } else {
      await updateAdminRound(props.pollId, round.id, buildRoundPayload(round, {
        type: round.type === 'versus' ? 'versus' : 'standard',
        status,
      }))
    }

    selectedRoundId.value = round.id
    successMessage.value = status === 'live' ? translate('admin.monitor.roundLaunched') : translate('admin.monitor.roundUpdated')
    listenPoll()
    listenRounds()
  } catch (error) {
    errorMessage.value = error?.message || translate('admin.monitor.errors.updateRound')
  }
}

const finishActiveRound = async () => {
  errorMessage.value = ''
  successMessage.value = ''

  if (!activeRound.value?.id) {
    errorMessage.value = translate('admin.monitor.errors.selectRound')
    return
  }

  if (isNextRoundLocked.value) {
    errorMessage.value = translate('admin.monitor.errors.nextRoundLocked')
    return
  }

  const winnerCount = isActiveRoundVersus.value
    ? versusMatchWinners.value.length
    : Number(winnersToAdvance.value || 1)
  const winners = isActiveRoundVersus.value
    ? versusMatchWinners.value
    : activeRoundRanking.value.slice(0, winnerCount)

  if (!winners.length) {
    errorMessage.value = translate('admin.monitor.errors.noWinners')
    return
  }

  const ownsLoading = !guidedLoading.value
  if (ownsLoading) {
    guidedLoading.value = {
      title: activeRound.value.status === 'closed' ? 'Guardando ganadores' : 'Finalizando fase',
      hint: activeRound.value.status === 'closed'
        ? 'Actualizando los ganadores seleccionados para esta ronda.'
        : 'Cerrando la ronda y enviando a los usuarios al conteo.',
    }
  }

  try {
    const winnerIds = winners.map((winner) => winner.artistId)

    await finishAdminRound(props.pollId, activeRound.value.id, {
      winnerIds,
      winnerCount,
    })

    successMessage.value = activeRound.value.status === 'closed'
      ? translate('admin.monitor.winnersUpdated', { count: winnerCount })
      : translate('admin.monitor.roundFinished', { count: winnerCount })
    listenPoll()
    listenRounds()
  } catch {
    errorMessage.value = translate('admin.monitor.errors.finishRound')
  } finally {
    if (ownsLoading) {
      await sleep(650)
      guidedLoading.value = null
    }
  }
}

const finishPoll = async () => {
  errorMessage.value = ''
  successMessage.value = ''
  isClosingPoll.value = true
  guidedLoading.value = {
    title: 'Cerrando votación',
    hint: 'Publicando el resultado final y cerrando el proceso para los usuarios.',
  }

  try {
    await Promise.all([
      closeAdminPoll(props.pollId),
      sleep(900),
    ])
    successMessage.value = translate('admin.monitor.statusUpdated')
    listenPoll()
  } catch (error) {
    errorMessage.value = error?.message || translate('admin.monitor.errors.updateStatus')
  } finally {
    guidedLoading.value = null
    isClosingPoll.value = false
    isFinishPollModalOpen.value = false
  }
}

const addManualVotes = async (contestant) => {
  errorMessage.value = ''
  successMessage.value = ''

  if (!activeRound.value?.id) {
    errorMessage.value = translate('admin.monitor.errors.selectRound')
    return
  }

  const rawAmount = manualVoteAmounts.value[contestant.id]
  const amount = Math.trunc(Number(rawAmount))

  if (!Number.isFinite(amount) || amount === 0) {
    errorMessage.value = translate('admin.monitor.errors.invalidManualVotes')
    return
  }

  const realVotes =
    Number(contestant.votes || 0) + Number(contestant.manualVotes || 0)
  if (amount < 0 && realVotes + amount < 0) {
    errorMessage.value = translate('admin.monitor.errors.negativeVotes')
    return
  }

  try {
    adjustingVoteContestantId.value = contestant.id
    await adjustAdminContestantVotes(props.pollId, contestant.id, amount)

    const artistId = String(contestant.artistId || '')
    if (publicResults.value?.results?.length) {
      publicResults.value = {
        ...publicResults.value,
        results: publicResults.value.results.map((row) => {
          const sameArtist = artistId && String(row.artistId) === artistId
          const sameContestant = String(row.contestantId || row.id) === String(contestant.id)
          if (!sameArtist && !sameContestant) {
            return row
          }
          return {
            ...row,
            votes: Number(row.votes || 0) + amount,
            totalVotes: Number(row.totalVotes || 0) + amount,
          }
        }),
      }
    }

    activeRoundContestants.value = activeRoundContestants.value.map((row) => {
      if (String(row.id) !== String(contestant.id)) {
        return row
      }
      return {
        ...row,
        manualVotes: Number(row.manualVotes || 0) + amount,
        totalVotes: Number(row.totalVotes || 0) + amount,
      }
    })

    manualVoteAmounts.value = {
      ...manualVoteAmounts.value,
      [contestant.id]: '',
    }
    successMessage.value = amount > 0
      ? translate('admin.monitor.manualVotesAdded', { count: amount })
      : translate('admin.monitor.manualVotesRemoved', { count: Math.abs(amount) })
    await softRefreshPublicResults({ force: true })
  } catch (error) {
    const raw = error?.message
    errorMessage.value = Array.isArray(raw)
      ? raw.join(' ')
      : (raw || translate('admin.monitor.errors.adjustVotes'))
  } finally {
    adjustingVoteContestantId.value = ''
  }
}

const botCampaignStatusLabel = (status) => {
  if (status === 'running') return translate('admin.monitor.botCampaignStatusRunning')
  if (status === 'cancelled') return translate('admin.monitor.botCampaignStatusCancelled')
  return translate('admin.monitor.botCampaignStatusDone')
}

const loadBotCampaigns = async () => {
  try {
    const rows = await getAdminBotCampaigns(props.pollId)
    const next = Array.isArray(rows)
      ? [...rows].sort((a, b) => {
          const rank = (status) => (status === 'running' || status === 'paused' ? 0 : 1)
          const byStatus = rank(a.status) - rank(b.status)
          if (byStatus !== 0) return byStatus
          return Number(b.id || 0) - Number(a.id || 0)
        })
      : []

    const signature = (list) =>
      list
        .map((row) =>
          [
            row.id,
            row.status,
            row.appliedAmount,
            row.totalAmount,
            row.percent,
            row.remainingAmount,
          ].join(':'),
        )
        .join('|')

    if (signature(botCampaigns.value) === signature(next)) {
      return
    }

    botCampaigns.value = next
  } catch {
    // Keep previous list if refresh fails.
  }
}

const formatBotCampaignEta = (campaign) => {
  const endsAt = toValidDate(campaign?.endsAt)
  const endsAtMs = endsAt ? endsAt.getTime() : 0
  const etaMs =
    campaign?.status === 'running' && endsAtMs
      ? Math.max(0, endsAtMs - Date.now())
      : Number(campaign?.etaMs || 0)
  const safeEtaMs = Number.isFinite(etaMs) ? etaMs : 0
  const minutes = Math.max(1, Math.ceil(safeEtaMs / 60000))
  return translate('admin.monitor.botCampaignEta', { minutes })
}

const openBotCampaignModal = (contestant) => {
  errorMessage.value = ''
  botCampaignModalError.value = ''
  botCampaignContestant.value = contestant
  const defaultAmount = Math.max(10, Number(manualVoteAmounts.value[contestant.id] || 100))
  const botsCount = Math.min(50, Math.max(5, Math.floor(defaultAmount / 4)))
  botCampaignForm.value = {
    amount: defaultAmount,
    botsCount,
    durationMinutes: 10,
  }
  refreshBotNamePreview(botsCount)
  isBotCampaignModalOpen.value = true
}

const openCommentBotForArtist = (contestant, match = null) => {
  const rivals = (match?.contestants || [])
    .filter((row) => String(row.id) !== String(contestant.id))
    .map((row) => row.artist?.name)
    .filter(Boolean)
  commentBotPanelRef.value?.openForArtist?.(contestant, {
    rivalArtistName: rivals.join(', '),
  })
}

const closeBotCampaignModal = () => {
  isBotCampaignModalOpen.value = false
  botCampaignContestant.value = null
  botCampaignModalError.value = ''
  isStartingBotCampaign.value = false
}

const startBotCampaign = async () => {
  const contestant = botCampaignContestant.value
  if (!contestant || isStartingBotCampaign.value) return

  botCampaignModalError.value = ''
  errorMessage.value = ''
  successMessage.value = ''

  const amount = Math.trunc(Number(botCampaignForm.value.amount))
  const botsCount = Math.trunc(Number(botCampaignForm.value.botsCount))
  const durationMinutes = Math.trunc(Number(botCampaignForm.value.durationMinutes))

  if (!Number.isFinite(amount) || amount < 1) {
    botCampaignModalError.value = translate('admin.monitor.errors.botCampaignAmount')
    return
  }
  if (!Number.isFinite(botsCount) || botsCount < 1) {
    botCampaignModalError.value = translate('admin.monitor.errors.botCampaignBots')
    return
  }
  if (!Number.isFinite(durationMinutes) || durationMinutes < 1) {
    botCampaignModalError.value = translate('admin.monitor.errors.botCampaignDuration')
    return
  }

  isStartingBotCampaign.value = true
  try {
    await createAdminBotCampaign(props.pollId, contestant.id, {
      amount,
      botsCount,
      durationMinutes,
    })
    // Close first so a follow-up refresh error cannot leave the modal stuck open.
    isBotCampaignModalOpen.value = false
    botCampaignContestant.value = null
    botCampaignModalError.value = ''
    successMessage.value = translate('admin.monitor.botCampaignStarted', {
      count: amount,
      minutes: durationMinutes,
    })
    await loadBotCampaigns()
    restartResultsAggregator()
    listenActiveRoundContestants({ force: true })
  } catch (error) {
    const raw = error?.message
    botCampaignModalError.value = Array.isArray(raw)
      ? raw.join(' ')
      : (raw || translate('admin.monitor.errors.botCampaignCreate'))
  } finally {
    isStartingBotCampaign.value = false
  }
}

const cancelBotCampaign = async (campaign) => {
  if (!campaign?.id) return
  const artist = campaign.artistName || translate('admin.common.artist')
  const ok = window.confirm(
    translate('admin.monitor.botCampaignStopConfirm', {
      artist,
      applied: campaign.appliedAmount || 0,
      total: campaign.totalAmount || 0,
    }),
  )
  if (!ok) return

  errorMessage.value = ''
  successMessage.value = ''
  try {
    cancellingBotCampaignId.value = campaign.id
    await cancelAdminBotCampaign(campaign.id)
    successMessage.value = translate('admin.monitor.botCampaignCancelled')
    await loadBotCampaigns()
    if (botCampaignDetail.value?.id === campaign.id) {
      await openBotCampaignDetail(campaign.id)
    }
  } catch (error) {
    const raw = error?.message
    errorMessage.value = Array.isArray(raw)
      ? raw.join(' ')
      : (raw || translate('admin.monitor.errors.botCampaignCancel'))
  } finally {
    cancellingBotCampaignId.value = ''
  }
}

const closeBotCampaignDetail = () => {
  isBotCampaignDetailOpen.value = false
  botCampaignDetail.value = null
  isLoadingBotCampaignDetail.value = false
  if (botCampaignDetailTimer) {
    window.clearInterval(botCampaignDetailTimer)
    botCampaignDetailTimer = null
  }
}

const openBotCampaignDetail = async (campaignOrId) => {
  const campaignId = typeof campaignOrId === 'object' ? campaignOrId?.id : campaignOrId
  if (!campaignId) return

  errorMessage.value = ''
  isBotCampaignDetailOpen.value = true
  isLoadingBotCampaignDetail.value = true
  try {
    botCampaignDetail.value = await getAdminBotCampaign(campaignId)
  } catch (error) {
    const raw = error?.message
    errorMessage.value = Array.isArray(raw)
      ? raw.join(' ')
      : (raw || translate('admin.monitor.errors.botCampaignDetail'))
    closeBotCampaignDetail()
    return
  } finally {
    isLoadingBotCampaignDetail.value = false
  }

  if (botCampaignDetailTimer) {
    window.clearInterval(botCampaignDetailTimer)
  }
  if (botCampaignDetail.value?.status === 'running' || botCampaignDetail.value?.status === 'paused') {
    botCampaignDetailTimer = window.setInterval(() => {
      getAdminBotCampaign(campaignId)
        .then((detail) => {
          botCampaignDetail.value = detail
          if (detail.status !== 'running' && detail.status !== 'paused') {
            window.clearInterval(botCampaignDetailTimer)
            botCampaignDetailTimer = null
          }
        })
        .catch(() => {})
    }, 4000)
  }
}

const createRound = async () => {
  errorMessage.value = ''
  successMessage.value = ''

  if (!roundForm.value.title.trim()) {
    errorMessage.value = translate('admin.monitor.errors.roundName')
    return
  }

  try {
    isCreatingRound.value = true
    const previousRound =
      rounds.value.filter((round) => round.status === 'closed').at(-1) ||
      rounds.value.at(-1) ||
      null
    const sourceWinnerIds = previousRound?.winnerIds || previousRound?.config?.winnerIds || []
    const endAt = toApiDate(roundForm.value.endAt)
    const round = await createAdminRound(props.pollId, {
      title: roundForm.value.title.trim(),
      titleEn: roundForm.value.titleEn.trim(),
      type: roundForm.value.type === 'versus' ? 'versus' : 'standard',
      endAt,
      endsAt: endAt,
      status: 'draft',
    })

    await Promise.all(
      sourceWinnerIds.map((artistId) =>
        createAdminContestant(props.pollId, {
          roundId: round.id,
          artistId,
          votes: 0,
          manualVotes: 0,
          totalVotes: 0,
          isWinner: false,
          winnerRank: null,
        }),
      ),
    )

    if (round.type === 'versus' && sourceWinnerIds.length) {
      await generateAdminVersus(props.pollId, round.id)
    }

    roundForm.value = {
      title: '',
      titleEn: '',
      type: 'list',
      endAt: '',
    }
    isRoundModalOpen.value = false
    successMessage.value = sourceWinnerIds.length
      ? translate('admin.monitor.roundCreatedWithWinners')
      : translate('admin.monitor.roundCreated')
    listenRounds()
  } catch {
    errorMessage.value = translate('admin.monitor.errors.createRound')
  } finally {
    isCreatingRound.value = false
  }
}

const openDeleteRoundModal = (round) => {
  if (round?.status !== 'draft') {
    errorMessage.value = 'Solo se puede eliminar una fase que aun no fue lanzada.'
    return
  }

  roundToDelete.value = round
}

const closeDeleteRoundModal = () => {
  if (isDeletingRound.value) {
    return
  }

  roundToDelete.value = null
}

const confirmDeleteRound = async () => {
  if (!roundToDelete.value?.id) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''
  isDeletingRound.value = true

  try {
    await deleteAdminRound(props.pollId, roundToDelete.value.id)

    if (selectedRoundId.value === roundToDelete.value.id) {
      selectedRoundId.value = ''
    }

    successMessage.value = 'Fase eliminada correctamente.'
    roundToDelete.value = null
    listenRounds()
  } catch (error) {
    errorMessage.value = error?.message || 'No se pudo eliminar la fase.'
  } finally {
    isDeletingRound.value = false
  }
}

const openAddOpponent = (match) => {
  errorMessage.value = ''
  successMessage.value = ''
  opponentMatchToFix.value = match
  opponentSearch.value = ''
}

const closeAddOpponent = () => {
  if (isAddingOpponent.value) {
    return
  }

  opponentMatchToFix.value = null
  opponentSearch.value = ''
}

const addOpponentToMatch = async (artist) => {
  const match = opponentMatchToFix.value
  if (!artist?.id || !match?.groupNumber || !activeRound.value?.id) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''
  isAddingOpponent.value = artist.id

  try {
    await createAdminContestant(props.pollId, {
      roundId: activeRound.value.id,
      artistId: artist.id,
      votes: 0,
      manualVotes: 0,
      matchGroup: match.groupNumber,
      matchOrder: 1,
      order: activeRoundContestants.value.length,
    })
    opponentMatchToFix.value = null
    opponentSearch.value = ''
    successMessage.value = translate('admin.monitor.opponentAdded')
    listenRounds()
  } catch {
    errorMessage.value = translate('admin.monitor.errors.addOpponent')
  } finally {
    isAddingOpponent.value = ''
  }
}

const fillMissingVersusWinners = async () => {
  if (!activeRound.value?.id || !missingPreviousWinners.value.length) {
    return
  }

  errorMessage.value = ''
  successMessage.value = ''
  isFillingMissingWinners.value = true

  try {
    const holes = incompleteVersusMatches.value.map((match) => match.groupNumber)
    let holeIndex = 0
    let nextGroup = Math.max(0, ...activeRoundVersusMatches.value.map((match) => Number(match.groupNumber || 0)), 0)
    const leftover = []

    for (const artist of missingPreviousWinners.value) {
      if (holeIndex < holes.length) {
        await createAdminContestant(props.pollId, {
          roundId: activeRound.value.id,
          artistId: artist.id,
          votes: 0,
          manualVotes: 0,
          matchGroup: holes[holeIndex],
          matchOrder: 1,
          order: activeRoundContestants.value.length + holeIndex + leftover.length,
        })
        holeIndex += 1
      } else {
        leftover.push(artist)
      }
    }

    for (let index = 0; index < leftover.length; index += 2) {
      nextGroup += 1
      await createAdminContestant(props.pollId, {
        roundId: activeRound.value.id,
        artistId: leftover[index].id,
        votes: 0,
        manualVotes: 0,
        matchGroup: nextGroup,
        matchOrder: 0,
        order: activeRoundContestants.value.length + holes.length + index,
      })
      if (leftover[index + 1]) {
        await createAdminContestant(props.pollId, {
          roundId: activeRound.value.id,
          artistId: leftover[index + 1].id,
          votes: 0,
          manualVotes: 0,
          matchGroup: nextGroup,
          matchOrder: 1,
          order: activeRoundContestants.value.length + holes.length + index + 1,
        })
      }
    }

    successMessage.value = translate('admin.monitor.winnersFilled')
    listenRounds()
  } catch {
    errorMessage.value = translate('admin.monitor.errors.fillWinners')
  } finally {
    isFillingMissingWinners.value = false
  }
}

const refreshStructureFromRealtime = () => {
  const nowMs = Date.now()
  if (nowMs - realtimeRefreshThrottle < 5000) {
    return
  }
  // Bot campaigns never change poll structure; ignore noisy state bursts while they run.
  if (hasRunningBotCampaigns()) {
    return
  }
  realtimeRefreshThrottle = nowMs
  listenPoll()
  listenRounds()
}

const refreshResultsFromRealtime = () => {
  // results_dirty fires on every bot micro-vote; skip while campaigns are running.
  if (hasRunningBotCampaigns()) {
    return
  }
  softRefreshPublicResults()
}

onMounted(async () => {
  monitorBootError.value = ''
  try {
    await loadArtists()
    listenPoll()
    listenContestants()
    listenRounds()

    unsubscribeRealtime = subscribePollRealtime(props.pollId, {
      onPollStateChanged: refreshStructureFromRealtime,
      onResultsDirty: refreshResultsFromRealtime,
      onVoteDelta: queueVoteDelta,
    })

    await loadBotCampaigns()
    botCampaignsTimer = window.setInterval(loadBotCampaigns, 10000)

    loadServerMetrics()
    metricsTimer = window.setInterval(loadServerMetrics, 30000)
  } catch (error) {
    monitorBootError.value =
      error?.message || translate('admin.monitor.loadError') || 'No se pudo cargar el monitor.'
  }
})

onUnmounted(() => {
  unsubscribePoll?.()
  unsubscribeContestants?.()
  unsubscribeRounds?.()
  unsubscribeActiveRoundContestants?.()
  unsubscribePublicResults?.()
  unsubscribeRealtime?.()
  stopResultsAggregator?.()
  window.clearInterval(metricsTimer)
  window.clearInterval(botCampaignsTimer)
  if (botCampaignDetailTimer) {
    window.clearInterval(botCampaignDetailTimer)
  }
  if (voteDeltaFlushTimer) {
    window.clearTimeout(voteDeltaFlushTimer)
  }
})
</script>

<template>
  <section class="space-y-6">
    <div>
      <div>
        <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">
          {{ $t('admin.monitor.panel') }}
        </p>
        <h2 class="mt-2 break-words text-2xl font-black text-white sm:text-3xl">
          {{ poll?.title || $t('admin.monitor.defaultPoll') }}
        </h2>
        <p class="mt-2 text-sm text-slate-400">
          {{ $t('admin.monitor.description') }}
        </p>
      </div>
    </div>

    <div
      v-if="monitorBootError"
      class="rounded-3xl border border-rose-400/30 bg-rose-500/10 px-5 py-4 text-sm font-bold text-rose-100"
    >
      {{ monitorBootError }}
    </div>

    <article
      class="relative overflow-hidden rounded-3xl border bg-linear-to-br to-[#0a0c1c] p-5 sm:p-6"
      :class="guidedToneClass"
    >
      <div class="pointer-events-none absolute -right-16 -top-16 size-44 rounded-full bg-white/5 blur-3xl"></div>
      <div
        v-if="guidedLoading"
        class="absolute inset-0 z-20 grid place-items-center bg-[#060817]/88 px-5 text-center backdrop-blur-md"
      >
        <div class="relative w-full max-w-md overflow-hidden rounded-4xl border border-cyan-300/25 bg-slate-950/85 p-6 shadow-2xl shadow-cyan-950/40">
          <div class="pointer-events-none absolute -left-16 -top-16 size-40 rounded-full bg-cyan-400/20 blur-3xl"></div>
          <div class="pointer-events-none absolute -bottom-20 right-0 size-48 rounded-full bg-fuchsia-400/20 blur-3xl"></div>
          <div class="relative">
            <div class="mx-auto grid size-20 place-items-center rounded-full border border-cyan-300/35 bg-cyan-400/10 text-3xl text-cyan-100 shadow-[0_0_60px_rgba(34,211,238,0.28)]">
              <i class="fa-solid fa-satellite-dish fa-beat" aria-hidden="true"></i>
            </div>
            <p class="mt-5 text-xs font-black uppercase tracking-[0.32em] text-cyan-200">
              Enviando señal
            </p>
            <h3 class="mt-2 text-3xl font-black text-white">
              {{ guidedLoadingTitle }}
            </h3>
            <p class="mx-auto mt-3 max-w-sm text-sm font-bold leading-6 text-slate-300">
              {{ guidedLoadingHint }}
            </p>
            <div class="mx-auto mt-5 h-2 max-w-xs overflow-hidden rounded-full bg-white/10">
              <div class="h-full w-1/2 animate-pulse rounded-full bg-linear-to-r from-cyan-300 via-fuchsia-300 to-violet-400"></div>
            </div>
          </div>
        </div>
      </div>
      <div class="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="min-w-0">
          <p class="text-xs font-black uppercase tracking-[0.28em] text-slate-300">
            Paso actual
          </p>
          <h3 class="mt-2 flex items-start gap-3 text-xl font-black text-white sm:items-center sm:text-2xl">
            <span class="grid size-9 shrink-0 place-items-center rounded-2xl border border-white/15 bg-black/30 text-base">
              <i
                class="fa-solid"
                :class="{
                  'fa-tower-broadcast text-emerald-300': guidedStep.tone === 'emerald',
                  'fa-rocket text-cyan-300': guidedStep.tone === 'cyan',
                  'fa-hourglass-half text-amber-300': guidedStep.tone === 'amber',
                  'fa-flag-checkered text-slate-300': guidedStep.tone === 'slate',
                }"
                aria-hidden="true"
              ></i>
            </span>
            <span class="min-w-0">{{ guidedStep.label }}</span>
          </h3>
          <p class="mt-2 max-w-2xl text-sm font-bold leading-6 text-slate-300">
            {{ guidedStep.hint }}
          </p>
        </div>

        <button
          v-if="guidedStep.action"
          type="button"
          class="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-6 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto sm:min-h-13"
          :disabled="Boolean(guidedLoading)"
          @click="runGuidedAction"
        >
          <i
            class="fa-solid"
            :class="guidedLoading ? 'fa-circle-notch fa-spin' : 'fa-bolt'"
            aria-hidden="true"
          ></i>
          {{ guidedLoading ? 'Procesando...' : guidedStep.actionLabel }}
        </button>
      </div>
    </article>

    <article class="relative overflow-hidden rounded-3xl border border-cyan-300/15 bg-[#0a0c1c]/80 p-5 sm:p-6">
      <div class="pointer-events-none absolute -right-16 -bottom-16 size-44 rounded-full bg-cyan-500/10 blur-3xl"></div>
      <div class="relative flex items-center justify-between gap-3">
        <div>
          <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">Consumo del servidor</p>
          <h3 class="mt-1 text-xl font-black text-white">Uso en vivo (estimado)</h3>
        </div>
        <span
          class="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest"
          :class="consumptionLevel.tone"
        >
          {{ consumptionLevel.label }}
        </span>
      </div>

      <div class="relative mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Llamados/min</p>
          <p class="mt-1 text-2xl font-black text-white">{{ serverMetrics?.requestsPerMinute ?? '—' }}</p>
        </div>
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Llamados total</p>
          <p class="mt-1 text-2xl font-black text-white">{{ (serverMetrics?.requests ?? 0).toLocaleString('es') }}</p>
        </div>
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Conexiones live</p>
          <p class="mt-1 text-2xl font-black text-cyan-200">{{ serverMetrics?.realtimeConnections ?? 0 }}</p>
        </div>
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Votos en cola</p>
          <p class="mt-1 text-2xl font-black text-fuchsia-200">{{ serverMetrics?.votesStreamLength ?? 0 }}</p>
        </div>
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Votos en base</p>
          <p class="mt-1 text-2xl font-black text-white">{{ (serverMetrics?.db?.votes ?? 0).toLocaleString('es') }}</p>
        </div>
        <div class="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
          <p class="text-[10px] font-black uppercase tracking-widest text-slate-500">Activo desde</p>
          <p class="mt-1 text-2xl font-black text-white">{{ formatUptime(serverMetrics?.uptimeSeconds) }}</p>
        </div>
      </div>

      <p class="relative mt-4 text-xs font-bold text-slate-500">
        Usuarios, comentarios y artistas:
        {{ (serverMetrics?.db?.users ?? 0).toLocaleString('es') }} usuarios ·
        {{ (serverMetrics?.db?.comments ?? 0).toLocaleString('es') }} comentarios ·
        {{ (serverMetrics?.db?.artists ?? 0).toLocaleString('es') }} artistas
      </p>
    </article>

    <p
      v-if="successMessage"
      class="rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200"
    >
      {{ successMessage }}
    </p>
    <p
      v-if="errorMessage"
      class="rounded-2xl border border-red-300/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200"
    >
      {{ errorMessage }}
    </p>

    <section>
      <article class="rounded-3xl border border-white/10 bg-white/4 p-5 sm:p-6">
        <div class="flex items-center justify-between gap-4">
          <div>
            <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">
              {{ $t('admin.monitor.rounds') }}
            </p>
            <h3 class="mt-2 text-2xl font-black text-white">
              {{ $t('admin.monitor.roundsSystem') }}
            </h3>
          </div>
          <div class="flex items-center gap-2">
            <span class="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300">
              {{ $t('admin.monitor.roundsCount', { count: rounds.length }) }}
            </span>
            <button
              type="button"
              class="rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-xs font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.01]"
              @click="isRoundModalOpen = true"
            >
              {{ $t('admin.monitor.createPhase') }}
            </button>
          </div>
        </div>

        <div class="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div
            v-for="(round, index) in rounds"
            :key="round.id"
            class="rounded-2xl border bg-slate-950/45 p-4 transition"
            :class="activeRound?.id === round.id ? 'border-cyan-300/35 shadow-lg shadow-cyan-950/20' : 'border-white/10'"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-xs font-black uppercase tracking-widest text-fuchsia-300">{{ $t('admin.monitor.phaseNumber', { number: index + 1 }) }}</p>
                <p class="mt-2 text-xl font-black text-white">{{ round.title }}</p>
                <p class="mt-1 text-sm text-slate-400">{{ $t('admin.monitor.state', { status: round.status || 'draft' }) }}</p>
                <p class="mt-1 text-sm text-slate-400">{{ $t('admin.monitor.endsAt', { date: formatDate(round.endAt) }) }}</p>
              </div>
              <span class="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-300">
                {{ round.type === 'versus' ? 'Versus' : 'Lista' }}
              </span>
            </div>
            <div class="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-400/10 px-4 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
                @click="selectRound(round.id)"
              >
                Ver resumen
              </button>
              <a
                :href="`/admin/votaciones/${props.pollId}/rondas/${round.id}`"
                class="inline-flex min-h-10 items-center justify-center rounded-2xl border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 text-xs font-black text-fuchsia-100 transition hover:bg-fuchsia-400/20"
              >
                {{ $t('admin.monitor.configure') }}
              </a>
              <button
                v-if="round.status === 'draft'"
                type="button"
                class="inline-flex min-h-10 items-center justify-center gap-2 rounded-2xl border border-red-300/25 bg-red-400/10 px-4 text-xs font-black text-red-100 transition hover:bg-red-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                :disabled="isDeletingRound && roundToDelete?.id === round.id"
                @click="openDeleteRoundModal(round)"
              >
                <i
                  v-if="isDeletingRound && roundToDelete?.id === round.id"
                  class="fa-solid fa-circle-notch fa-spin"
                  aria-hidden="true"
                ></i>
                {{ isDeletingRound && roundToDelete?.id === round.id ? 'Eliminando...' : 'Eliminar' }}
              </button>
            </div>
          </div>

          <p
            v-if="!rounds.length"
            class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-400"
          >
            {{ $t('admin.monitor.emptyRounds') }}
          </p>
        </div>

      </article>
    </section>

    <section class="grid gap-6 xl:grid-cols-[1fr_0.45fr]">
      <article class="rounded-3xl border border-white/10 bg-white/4 p-5 sm:p-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p class="text-xs font-black uppercase tracking-[0.24em] text-cyan-300">
              {{ $t('admin.monitor.realtime') }}
            </p>
            <h3 class="mt-2 text-2xl font-black text-white">
              {{ activeRound?.title || $t('admin.monitor.firstRound') }}
            </h3>
            <p class="mt-2 text-sm text-slate-400">
              {{
                isActiveRoundVersus
                  ? $t('admin.monitor.versusSummary', {
                      votes: totalActiveRoundVotes,
                      matches: activeRoundVersusMatches.length,
                    })
                  : $t('admin.monitor.rankingSummary', { votes: totalActiveRoundVotes })
              }}
            </p>
          </div>
          <div v-if="activeRound" class="flex flex-wrap items-center gap-2">
            <span class="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-300">
              {{ activeRound.type === 'versus' ? 'Versus' : 'Lista' }} · {{ activeRound.status || 'draft' }}
            </span>
            <label
              v-if="!isActiveRoundVersus"
              class="flex min-h-10 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 text-xs font-black text-slate-200"
            >
              {{ $t('admin.monitor.advance') }}
              <select
                v-model="winnersToAdvance"
                class="bg-transparent text-white outline-none"
              >
                <option
                  v-for="count in winnerCountOptions"
                  :key="count"
                  :value="count"
                  class="bg-slate-950"
                >
                  {{ count }}
                </option>
              </select>
            </label>
            <span
              v-else
              class="rounded-full border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 py-2 text-xs font-black uppercase tracking-widest text-fuchsia-100"
            >
              {{ $t('admin.monitor.versusAdvanceHint') }}
            </span>
            <button
              type="button"
              class="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-amber-300/25 bg-amber-400/10 px-4 py-2 text-xs font-black text-amber-100 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="!activeRoundRanking.length || isNextRoundLocked || Boolean(guidedLoading)"
              @click="finishActiveRound"
            >
              <i
                v-if="guidedLoading"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{
                guidedLoading
                  ? 'Guardando...'
                  : activeRound.status === 'closed'
                    ? $t('admin.monitor.saveWinners')
                    : $t('admin.monitor.finishRound')
              }}
            </button>
            <span
              v-if="activeRound.status === 'closed'"
              class="text-xs font-bold text-slate-500"
            >
              <span v-if="isNextRoundLocked">{{ $t('admin.monitor.lockedNextRound') }}</span>
              <span v-else>{{ $t('admin.monitor.canChangeUntilNext') }}</span>
            </span>
          </div>
        </div>

        <div
          v-if="runningBotCampaigns.length"
          class="mt-5 space-y-3 rounded-3xl border-2 border-amber-300/40 bg-amber-400/10 p-4 shadow-lg shadow-amber-950/20"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p class="text-xs font-black uppercase tracking-[0.24em] text-amber-200">
                {{ $t('admin.monitor.botCampaignsRunning') }}
              </p>
              <p class="mt-1 text-sm font-bold text-amber-100/80">
                {{ $t('admin.monitor.botCampaignsRunningHint') }}
              </p>
            </div>
            <button
              type="button"
              class="text-[11px] font-black uppercase tracking-wide text-amber-100/80 hover:text-white"
              @click="loadBotCampaigns"
            >
              {{ $t('admin.monitor.botCampaignRefresh') }}
            </button>
          </div>

          <div
            v-for="campaign in runningBotCampaigns"
            :key="`running-${campaign.id}`"
            class="rounded-2xl border border-amber-200/20 bg-slate-950/70 p-4"
          >
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0">
                <p class="truncate text-base font-black text-white">
                  {{ campaign.artistName || $t('admin.common.artist') }}
                </p>
                <p class="mt-1 text-sm font-bold text-slate-300">
                  {{
                    $t('admin.monitor.botCampaignProgressDetail', {
                      applied: campaign.appliedAmount || 0,
                      total: campaign.totalAmount || 0,
                      percent: campaign.percent || 0,
                      remaining: campaign.remainingAmount || 0,
                    })
                  }}
                </p>
                <p class="mt-1 text-xs font-bold text-amber-100/80">
                  {{ formatBotCampaignEta(campaign) }}
                </p>
              </div>
              <div class="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-4 text-sm font-black uppercase tracking-wide text-cyan-100 transition hover:bg-cyan-400/20"
                  @click="openBotCampaignDetail(campaign)"
                >
                  <i class="fa-solid fa-list" aria-hidden="true"></i>
                  {{ $t('admin.monitor.botCampaignView') }}
                </button>
                <button
                  type="button"
                  class="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-2xl border border-red-300/40 bg-red-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-red-950/40 transition hover:bg-red-400 disabled:opacity-50"
                  :disabled="cancellingBotCampaignId === campaign.id"
                  @click="cancelBotCampaign(campaign)"
                >
                  <i
                    v-if="cancellingBotCampaignId === campaign.id"
                    class="fa-solid fa-circle-notch fa-spin"
                    aria-hidden="true"
                  ></i>
                  <i
                    v-else
                    class="fa-solid fa-stop"
                    aria-hidden="true"
                  ></i>
                  {{ $t('admin.monitor.botCampaignStop') }}
                </button>
              </div>
            </div>
            <div class="mt-3 h-3 overflow-hidden rounded-full bg-white/10">
              <div
                class="h-full rounded-full bg-linear-to-r from-amber-300 to-fuchsia-400 transition-[width]"
                :style="{ width: `${campaign.percent || 0}%` }"
              ></div>
            </div>
          </div>
        </div>

        <div v-if="activeRound" class="mt-5 space-y-4">
          <div
            v-if="canFixVersusPairs && (incompleteVersusMatches.length || missingPreviousWinners.length)"
            class="rounded-3xl border border-amber-300/30 bg-amber-400/10 p-4"
          >
            <p class="text-sm font-black text-amber-100">
              {{ $t('admin.monitor.incompleteDuelHint') }}
            </p>
            <button
              v-if="missingPreviousWinners.length"
              type="button"
              class="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-400/20 px-4 text-xs font-black uppercase tracking-wide text-amber-50 transition hover:bg-amber-400/30 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isFillingMissingWinners"
              @click="fillMissingVersusWinners"
            >
              <i
                v-if="isFillingMissingWinners"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{ $t('admin.monitor.fillMissingWinners') }}
            </button>
          </div>
          <template v-if="isActiveRoundVersus">
            <article
              v-for="match in activeRoundVersusMatches"
              :key="match.id"
              class="mx-auto w-full max-w-3xl rounded-3xl border border-white/10 bg-white/5 p-2 sm:p-3"
            >
              <div class="mb-2 text-center">
                <p class="text-[10px] font-black uppercase tracking-[0.24em] text-fuchsia-300">
                  {{ match.title }}
                </p>
                <p class="mt-0.5 text-[10px] font-bold text-slate-400">
                  {{ $t('admin.monitor.versusMatchVotes', { count: match.totalVotes }) }}
                </p>
              </div>

              <div
                class="relative grid gap-1.5 sm:gap-2"
                :class="match.contestants.length === 2 || (canFixVersusPairs && match.contestants.length === 1) ? 'grid-cols-2' : ''"
              >
                <div
                  v-if="match.contestants.length === 2 || (canFixVersusPairs && match.contestants.length === 1)"
                  class="admin-versus-vs pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-center"
                >
                  <span class="grid size-8 place-items-center rounded-full border-2 border-white/25 bg-linear-to-r from-violet-500 via-fuchsia-500 to-pink-500 text-[10px] font-black text-white shadow-lg shadow-fuchsia-500/50 sm:size-11 sm:text-sm">
                    VS
                  </span>
                </div>

                <div
                  v-for="(contestant, contestantIndex) in match.contestants"
                  :key="contestant.id"
                  class="relative overflow-hidden rounded-2xl border border-violet-300/10 bg-slate-950/55"
                >
                  <div class="relative h-28 overflow-hidden bg-linear-to-br from-violet-950 via-fuchsia-950 to-slate-950 sm:h-36">
                    <img
                      v-if="getArtistImage(contestant.artist)"
                      :src="getArtistImage(contestant.artist)"
                      :alt="contestant.artist?.name"
                      class="absolute inset-0 size-full object-cover"
                    />
                    <div class="absolute inset-0 bg-linear-to-t from-[#080a18] via-[#080a18]/30 to-transparent"></div>
                  </div>

                  <div class="p-2">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <h3 class="truncate text-xs font-black leading-tight text-white sm:text-sm">
                          {{ contestant.artist?.name || $t('admin.common.artist') }}
                        </h3>
                        <p class="mt-0.5 truncate text-[9px] font-black uppercase text-fuchsia-200">
                          {{ getArtistGroup(contestant.artist) || $t('polls.detail.soloist') }}
                        </p>
                      </div>
                      <p class="shrink-0 text-xs font-black text-cyan-100 sm:text-sm">
                        {{ contestant.matchPercentLabel }}
                      </p>
                    </div>
                    <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        class="h-full rounded-full bg-linear-to-r from-cyan-300 to-fuchsia-300 transition-[width] duration-700 ease-out"
                        :style="{ width: contestant.matchPercentLabel }"
                      ></div>
                    </div>
                    <p class="mt-1 text-[11px] font-bold text-slate-300">
                      {{ $t('admin.monitor.individualVotes', { count: contestant.totalVotes }) }}
                    </p>
                    <div class="mt-2 flex flex-col gap-1.5">
                      <input
                        v-model="manualVoteAmounts[contestant.id]"
                        type="number"
                        step="1"
                        class="min-h-8 w-full rounded-xl border border-white/10 bg-slate-950 px-2 text-xs font-bold text-white outline-none focus:border-fuchsia-300/50"
                        :placeholder="$t('admin.monitor.manualVotesPlaceholder')"
                      />
                      <div class="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          class="inline-flex min-h-8 items-center justify-center gap-1 rounded-xl border border-fuchsia-300/25 bg-fuchsia-400/10 px-2 text-[10px] font-black text-fuchsia-100 transition hover:bg-fuchsia-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                          :disabled="Boolean(adjustingVoteContestantId)"
                          @click="addManualVotes(contestant)"
                        >
                          <i
                            v-if="adjustingVoteContestantId === contestant.id"
                            class="fa-solid fa-circle-notch fa-spin"
                            aria-hidden="true"
                          ></i>
                          <i
                            v-else
                            class="fa-solid fa-sliders"
                            aria-hidden="true"
                          ></i>
                          {{ $t('admin.monitor.adjustVotes') }}
                        </button>
                        <button
                          type="button"
                          class="inline-flex min-h-8 items-center justify-center gap-1 rounded-xl border border-violet-300/25 bg-violet-400/10 px-2 text-[10px] font-black text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                          :disabled="Boolean(adjustingVoteContestantId) || isStartingBotCampaign"
                          @click="openBotCampaignModal(contestant)"
                        >
                          <i class="fa-solid fa-robot" aria-hidden="true"></i>
                          Bot votos
                        </button>
                        <button
                          type="button"
                          class="col-span-2 inline-flex min-h-8 items-center justify-center gap-1 rounded-xl border border-cyan-300/25 bg-cyan-400/10 px-2 text-[10px] font-black text-cyan-100 transition hover:bg-cyan-400/20"
                          @click="openCommentBotForArtist(contestant, match)"
                        >
                          <i class="fa-solid fa-comments" aria-hidden="true"></i>
                          Bot comentarios
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  v-if="canFixVersusPairs && match.contestants.length === 1"
                  type="button"
                  class="relative flex min-h-52 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-amber-300/40 bg-slate-950/40 p-4 text-center transition hover:border-amber-300/70 hover:bg-amber-400/10"
                  @click="openAddOpponent(match)"
                >
                  <span class="grid size-12 place-items-center rounded-full border border-amber-300/30 bg-amber-400/10 text-lg text-amber-100">
                    <i class="fa-solid fa-user-plus" aria-hidden="true"></i>
                  </span>
                  <span class="text-sm font-black text-amber-100">{{ $t('admin.monitor.addOpponent') }}</span>
                  <span class="text-xs font-bold text-amber-100/70">{{ $t('admin.monitor.incompleteDuel') }}</span>
                </button>
              </div>
            </article>
          </template>

          <template v-else>
          <div
            v-for="(contestant, index) in activeRoundRanking"
            :key="contestant.id"
            class="rounded-2xl border bg-slate-950/45 p-4"
            :class="contestant.isWinner ? 'border-amber-300/35 bg-amber-400/10' : 'border-white/10'"
          >
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="flex min-w-0 items-center gap-3">
                <span class="grid size-11 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/5 text-sm font-black text-slate-200">
                  #{{ index + 1 }}
                </span>
                <span class="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-linear-to-br from-violet-500 to-fuchsia-500 text-sm font-black text-white">
                  <img
                    v-if="getArtistImage(contestant.artist)"
                    :src="getArtistImage(contestant.artist)"
                    :alt="contestant.artist?.name"
                    class="size-full object-cover"
                  />
                  <span v-else>{{ contestant.artist?.name?.charAt(0) || 'A' }}</span>
                </span>
                <span class="min-w-0">
                  <span class="flex min-w-0 flex-wrap items-center gap-2">
                    <span class="block truncate font-black text-white">{{ contestant.artist?.name || $t('admin.common.artist') }}</span>
                    <span
                      v-if="contestant.isWinner"
                      class="rounded-full border border-amber-300/25 bg-amber-400/10 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-amber-100"
                    >
                      {{ $t('admin.monitor.winnerRank', { rank: contestant.winnerRank || index + 1 }) }}
                    </span>
                  </span>
                  <span class="block truncate text-xs text-slate-400">{{ $t('admin.monitor.individualVotes', { count: contestant.totalVotes }) }}</span>
                </span>
              </div>
              <div class="text-right">
                <p class="text-lg font-black text-white">{{ percentFor(contestant.totalVotes, totalActiveRoundVotes) }}</p>
                <p class="text-xs font-bold text-slate-500">{{ $t('admin.monitor.representation') }}</p>
              </div>
            </div>
            <div class="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
              <div
                class="h-full rounded-full bg-linear-to-r from-cyan-400 to-fuchsia-400"
                :style="{ width: percentFor(contestant.totalVotes, totalActiveRoundVotes) }"
              ></div>
            </div>
            <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <input
                v-model="manualVoteAmounts[contestant.id]"
                type="number"
                step="1"
                class="min-h-10 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 text-sm font-bold text-white outline-none focus:border-fuchsia-300/50 sm:max-w-[9rem]"
                :placeholder="$t('admin.monitor.manualVotesPlaceholder')"
              />
              <button
                type="button"
                class="inline-flex min-h-10 min-w-32 items-center justify-center gap-2 rounded-2xl border border-fuchsia-300/25 bg-fuchsia-400/10 px-4 text-xs font-black text-fuchsia-100 transition hover:bg-fuchsia-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                :disabled="Boolean(adjustingVoteContestantId)"
                @click="addManualVotes(contestant)"
              >
                <i
                  v-if="adjustingVoteContestantId === contestant.id"
                  class="fa-solid fa-circle-notch fa-spin"
                  aria-hidden="true"
                ></i>
                <i
                  v-else
                  class="fa-solid fa-sliders"
                  aria-hidden="true"
                ></i>
                {{ $t('admin.monitor.adjustVotes') }}
              </button>
              <button
                type="button"
                class="inline-flex min-h-10 min-w-32 items-center justify-center gap-2 rounded-2xl border border-violet-300/25 bg-violet-400/10 px-4 text-xs font-black text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                :disabled="Boolean(adjustingVoteContestantId) || isStartingBotCampaign"
                @click="openBotCampaignModal(contestant)"
              >
                <i class="fa-solid fa-robot" aria-hidden="true"></i>
                Bot votos
              </button>
              <button
                type="button"
                class="inline-flex min-h-10 min-w-32 items-center justify-center gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-400/10 px-4 text-xs font-black text-cyan-100 transition hover:bg-cyan-400/20"
                @click="openCommentBotForArtist(contestant)"
              >
                <i class="fa-solid fa-comments" aria-hidden="true"></i>
                Bot comentarios
              </button>
            </div>
          </div>
          </template>

          <p
            v-if="isActiveRoundVersus ? !activeRoundVersusMatches.length : !activeRoundRanking.length"
            class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-400"
          >
            {{ $t('admin.monitor.emptyRoundArtists') }}
          </p>
        </div>

        <p
          v-else
          class="mt-5 rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-400"
        >
          {{ $t('admin.monitor.createRoundForStats') }}
        </p>

        <div
          v-if="botCampaigns.length && runningBotCampaigns.length === 0"
          class="mt-6 rounded-2xl border border-white/10 bg-slate-950/45 px-4 py-3 text-sm font-bold text-slate-500"
        >
          No hay campañas de votos en curso.
          <button
            type="button"
            class="ml-2 text-fuchsia-200 underline underline-offset-2"
            @click="campaignHistoryRef?.open?.('votes')"
          >
            Ver historial
          </button>
        </div>
      </article>

      <div class="grid gap-6">
        <article class="rounded-3xl border border-white/10 bg-white/4 p-5 sm:p-6">
          <p class="text-xs font-black uppercase tracking-[0.24em] text-fuchsia-300">
            {{ $t('admin.monitor.recentVotes') }}
          </p>
          <h3 class="mt-2 text-2xl font-black text-white">{{ $t('admin.monitor.activity') }}</h3>

          <div class="mt-5 max-h-90 space-y-3 overflow-y-auto pr-1">
            <div
              v-for="vote in recentRoundVotes"
              :key="vote.id"
              class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/45 p-3"
            >
              <div class="flex min-w-0 items-center gap-3">
                <span class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-linear-to-br from-cyan-500 to-fuchsia-500 text-xs font-black text-white">
                  <img
                    v-if="getUserAvatar(vote.user)"
                    :src="getUserAvatar(vote.user)"
                    :alt="getUserName(vote.user)"
                    class="size-full object-cover"
                  />
                  <span v-else>{{ getUserName(vote.user).charAt(0) }}</span>
                </span>
                <span class="min-w-0">
                  <span class="block truncate text-sm font-black text-white">{{ getUserName(vote.user) }}</span>
                  <span class="block truncate text-xs text-slate-400">{{ $t('admin.monitor.votedFor', { artist: vote.artist?.name || $t('admin.monitor.artistFallback') }) }}</span>
                </span>
              </div>
              <div class="shrink-0 text-right">
                <span class="rounded-full border border-fuchsia-300/20 bg-fuchsia-400/10 px-2.5 py-1 text-[11px] font-black text-fuchsia-100">
                  {{ $t('admin.common.votes', { count: vote.amount || 1 }) }}
                </span>
                <span class="mt-1 block text-[11px] font-bold text-slate-500">{{ formatTime(vote.createdAt) }}</span>
              </div>
            </div>

            <p
              v-if="!recentRoundVotes.length"
              class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-400"
            >
              {{ $t('admin.monitor.emptyRecentVotes') }}
            </p>
          </div>
        </article>

        <article class="rounded-3xl border border-white/10 bg-white/4 p-5 sm:p-6">
          <p class="text-xs font-black uppercase tracking-[0.24em] text-emerald-300">
            {{ $t('admin.monitor.users') }}
          </p>
          <h3 class="mt-2 text-2xl font-black text-white">{{ $t('admin.monitor.topUsers') }}</h3>

          <div class="mt-5 space-y-3">
            <div
              v-for="leader in userVoteLeaders"
              :key="leader.userId"
              class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/45 p-3"
            >
              <div class="flex min-w-0 items-center gap-3">
                <span class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-linear-to-br from-emerald-500 to-cyan-500 text-xs font-black text-white">
                  <img
                    v-if="getUserAvatar(leader.user)"
                    :src="getUserAvatar(leader.user)"
                    :alt="getUserName(leader.user)"
                    class="size-full object-cover"
                  />
                  <span v-else>{{ getUserName(leader.user).charAt(0) }}</span>
                </span>
                <span class="min-w-0">
                  <span class="block truncate text-sm font-black text-white">{{ getUserName(leader.user) }}</span>
                  <span class="block truncate text-xs text-slate-400">{{ leader.user?.email || leader.userId }}</span>
                </span>
              </div>
              <span class="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1 text-xs font-black text-emerald-100">
                {{ $t('admin.common.votes', { count: leader.amount }) }}
              </span>
            </div>

            <p
              v-if="!userVoteLeaders.length"
              class="rounded-2xl border border-white/10 bg-slate-950/45 p-5 text-sm font-bold text-slate-400"
            >
            {{ $t('admin.monitor.emptyVotingUsers') }}
          </p>
        </div>
      </article>
    </div>
    </section>

    <div class="space-y-4">
    <AdminCommentBotPanel
      ref="commentBotPanelRef"
      :poll-id="props.pollId"
      :contestants="activeRoundRanking"
      @campaign-created="campaignHistoryRef?.refresh?.()"
      @open-history="campaignHistoryRef?.open?.('comments')"
    />

    <AdminBotCampaignsHistory
      ref="campaignHistoryRef"
      :poll-id="props.pollId"
      :vote-campaigns="botCampaigns"
      :cancelling-vote-id="cancellingBotCampaignId"
      :vote-status-label="botCampaignStatusLabel"
      :format-vote-eta="formatBotCampaignEta"
      @refresh-votes="loadBotCampaigns"
      @view-vote="openBotCampaignDetail"
      @cancel-vote="cancelBotCampaign"
    />
    </div>

    <Teleport to="body">
      <div
        v-if="isFinishPollModalOpen"
        class="fixed inset-0 z-80 grid place-items-center bg-black/80 px-4 backdrop-blur-md"
        @click.self="!isClosingPoll && (isFinishPollModalOpen = false)"
      >
        <article class="w-full max-w-lg rounded-4xl border border-red-300/25 bg-[#080a18] p-6 text-white shadow-2xl shadow-red-950/30">
          <p class="text-xs font-black uppercase tracking-[0.28em] text-red-300">
            {{ $t('admin.monitor.confirmClose') }}
          </p>
          <h2 class="mt-3 text-3xl font-black">
            Finalizar votación
          </h2>
          <p class="mt-3 text-sm leading-6 text-slate-300">
            Al confirmar, la votación completa quedará cerrada y los usuarios ya no podrán votar.
          </p>

          <div class="mt-5 rounded-3xl border border-red-300/15 bg-red-500/10 p-4">
            <p class="text-xs font-black uppercase tracking-widest text-red-200">{{ $t('admin.monitor.pollLabel') }}</p>
            <p class="mt-2 text-lg font-black text-white">{{ poll?.title || 'Sin titulo' }}</p>
            <p class="mt-1 text-sm text-red-100">
              Esta acción publica el cierre final del proceso.
            </p>
          </div>

          <div class="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              class="min-h-12 rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="isClosingPoll"
              @click="isFinishPollModalOpen = false"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-red-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-red-950/40 transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isClosingPoll"
              @click="finishPoll"
            >
              <i
                v-if="isClosingPoll"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{ isClosingPoll ? 'Cerrando...' : 'Sí, finalizar votación' }}
            </button>
          </div>
        </article>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="opponentMatchToFix"
        class="fixed inset-0 z-80 grid place-items-center bg-black/80 px-4 backdrop-blur-md"
        @click.self="closeAddOpponent"
      >
        <article class="w-full max-w-lg rounded-4xl border border-amber-300/25 bg-[#080a18] p-6 text-white shadow-2xl shadow-amber-950/30">
          <p class="text-xs font-black uppercase tracking-[0.28em] text-amber-200">
            {{ opponentMatchToFix.title }}
          </p>
          <h2 class="mt-3 text-3xl font-black">
            {{ $t('admin.monitor.addOpponentTitle') }}
          </h2>
          <p class="mt-2 text-sm text-slate-400">
            {{ $t('admin.monitor.addOpponentHint') }}
          </p>
          <input
            v-model="opponentSearch"
            type="search"
            class="mt-4 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none placeholder:text-slate-500 focus:border-amber-300/40"
            :placeholder="$t('admin.monitor.opponentSearchPlaceholder')"
          />
          <div class="mt-4 max-h-80 space-y-2 overflow-y-auto">
            <button
              v-for="artist in opponentPickerArtists"
              :key="artist.id"
              type="button"
              class="flex w-full min-h-14 items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="Boolean(isAddingOpponent)"
              @click="addOpponentToMatch(artist)"
            >
              <span class="min-w-0">
                <span class="block truncate font-black text-white">{{ artist.name }}</span>
                <span class="block truncate text-xs font-bold text-slate-400">{{ artist.group || artist.fandom || $t('polls.detail.soloist') }}</span>
              </span>
              <i
                v-if="isAddingOpponent === artist.id"
                class="fa-solid fa-circle-notch fa-spin text-amber-200"
                aria-hidden="true"
              ></i>
            </button>
            <p
              v-if="!opponentPickerArtists.length"
              class="rounded-2xl border border-white/10 bg-slate-950/50 p-4 text-sm font-bold text-slate-400"
            >
              {{ $t('admin.monitor.noOpponentCandidates') }}
            </p>
          </div>
          <button
            type="button"
            class="mt-5 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="Boolean(isAddingOpponent)"
            @click="closeAddOpponent"
          >
            {{ $t('admin.monitor.botCampaignCancel') }}
          </button>
        </article>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="isRoundModalOpen"
        class="fixed inset-0 z-80 grid place-items-center bg-black/80 px-4 backdrop-blur-md"
        @click.self="!isCreatingRound && (isRoundModalOpen = false)"
      >
        <article class="w-full max-w-lg rounded-4xl border border-fuchsia-300/25 bg-[#080a18] p-6 text-white shadow-2xl shadow-fuchsia-950/30">
          <p class="text-xs font-black uppercase tracking-[0.28em] text-fuchsia-300">
            Nueva fase
          </p>
          <h2 class="mt-3 text-3xl font-black">
            Crear fase
          </h2>
          <p class="mt-3 text-sm leading-6 text-slate-300">
            Crea una ronda y selecciona si sera tipo lista o versus.
          </p>

          <div class="mt-5 space-y-4">
            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.monitor.roundName') }} (ES)</span>
              <input
                v-model="roundForm.title"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                :placeholder="$t('admin.monitor.roundNamePlaceholder')"
              />
            </label>

            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.monitor.roundName') }} (EN)</span>
              <input
                v-model="roundForm.titleEn"
                type="text"
                class="mt-2 min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                :placeholder="$t('admin.monitor.roundNameEnPlaceholder')"
              />
            </label>

            <label class="block">
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.monitor.roundEndDate') }}</span>
              <span class="relative mt-2 block">
                <input
                  ref="roundEndAtInput"
                  v-model="roundForm.endAt"
                  type="datetime-local"
                  class="min-h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 pr-14 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-fuchsia-300/40"
                />
                <button
                  type="button"
                  class="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-xl border border-white/10 bg-white/8 text-slate-200 transition hover:bg-white/15 hover:text-white"
                  :aria-label="$t('admin.monitor.openCalendar')"
                  @click="openDatePicker(roundEndAtInput)"
                >
                  <svg class="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M7 3v3M17 3v3M4 9h16M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </span>
            </label>

            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-slate-400">{{ $t('admin.monitor.roundType') }}</span>
              <div class="mt-2 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  class="min-h-24 rounded-2xl border px-4 text-left transition"
                  :class="
                    roundForm.type === 'list'
                      ? 'border-fuchsia-300/50 bg-fuchsia-400/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  "
                  @click="roundForm.type = 'list'"
                >
                  <span class="block text-sm font-black uppercase tracking-wide">{{ $t('admin.monitor.typeList') }}</span>
                  <span class="mt-2 block text-xs leading-5 text-slate-400">{{ $t('admin.monitor.typeListDescription') }}</span>
                </button>
                <button
                  type="button"
                  class="min-h-24 rounded-2xl border px-4 text-left transition"
                  :class="
                    roundForm.type === 'versus'
                      ? 'border-cyan-300/50 bg-cyan-400/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  "
                  @click="roundForm.type = 'versus'"
                >
                  <span class="block text-sm font-black uppercase tracking-wide">{{ $t('admin.monitor.typeVersus') }}</span>
                  <span class="mt-2 block text-xs leading-5 text-slate-400">{{ $t('admin.monitor.typeVersusDescription') }}</span>
                </button>
              </div>
            </div>
          </div>

          <div class="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              class="min-h-12 rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="isCreatingRound"
              @click="isRoundModalOpen = false"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isCreatingRound"
              @click="createRound"
            >
              <i
                v-if="isCreatingRound"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{ isCreatingRound ? 'Creando fase...' : 'Crear fase' }}
            </button>
          </div>
        </article>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="roundToDelete"
        class="fixed inset-0 z-80 grid place-items-center bg-black/80 px-4 backdrop-blur-md"
        @click.self="closeDeleteRoundModal"
      >
        <article class="w-full max-w-md rounded-4xl border border-red-300/25 bg-[#080a18] p-6 text-white shadow-2xl shadow-red-950/30">
          <p class="text-xs font-black uppercase tracking-[0.28em] text-red-300">
            Eliminar fase
          </p>
          <h2 class="mt-3 text-3xl font-black">
            ¿Eliminar esta fase?
          </h2>
          <p class="mt-3 text-sm leading-6 text-slate-300">
            Solo se puede eliminar porque todavia esta en borrador y no fue lanzada.
          </p>

          <div class="mt-5 rounded-3xl border border-white/10 bg-white/5 p-4">
            <p class="text-xs font-black uppercase tracking-widest text-red-200">
              Fase
            </p>
            <p class="mt-2 text-lg font-black text-white">
              {{ roundToDelete.title || 'Sin titulo' }}
            </p>
            <p class="mt-1 text-sm text-slate-400">
              Estado: {{ roundToDelete.status || 'draft' }}
            </p>
          </div>

          <div class="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              class="min-h-12 rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="isDeletingRound"
              @click="closeDeleteRoundModal"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-red-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-red-950/40 transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isDeletingRound"
              @click="confirmDeleteRound"
            >
              <i
                v-if="isDeletingRound"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{ isDeletingRound ? 'Eliminando...' : 'Sí, eliminar fase' }}
            </button>
          </div>
        </article>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="isBotCampaignModalOpen && botCampaignContestant"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-md"
      >
        <article
          class="w-full max-w-lg rounded-4xl border border-violet-300/30 bg-[#080a18] p-6 text-white shadow-2xl shadow-violet-950/40"
          @click.stop
        >
          <p class="text-xs font-black uppercase tracking-[0.28em] text-violet-300">
            Bot de votos
          </p>
          <h2 class="mt-3 text-3xl font-black">
            {{ botCampaignContestant.artist?.name || $t('admin.common.artist') }}
          </h2>
          <p class="mt-2 text-sm leading-6 text-slate-300">
            Suma votos automáticos a este artista. Para comentarios en el feed usa
            <strong class="text-cyan-200">Bot comentarios</strong>.
          </p>

          <p
            v-if="botCampaignModalError"
            class="mt-4 rounded-2xl border border-red-300/25 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-100"
          >
            {{ botCampaignModalError }}
          </p>

          <div class="mt-5 grid gap-4 sm:grid-cols-3">
            <label class="block">
              <span class="text-[11px] font-black uppercase tracking-widest text-slate-400">
                {{ $t('admin.monitor.botCampaignAmount') }}
              </span>
              <input
                v-model.number="botCampaignForm.amount"
                type="number"
                min="1"
                class="mt-2 min-h-11 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 text-sm font-black text-white outline-none focus:border-violet-300/50"
              />
            </label>
            <label class="block">
              <span class="text-[11px] font-black uppercase tracking-widest text-slate-400">
                {{ $t('admin.monitor.botCampaignBots') }}
              </span>
              <input
                v-model.number="botCampaignForm.botsCount"
                type="number"
                min="1"
                max="500"
                class="mt-2 min-h-11 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 text-sm font-black text-white outline-none focus:border-violet-300/50"
                @change="refreshBotNamePreview()"
              />
            </label>
            <label class="block">
              <span class="text-[11px] font-black uppercase tracking-widest text-slate-400">
                {{ $t('admin.monitor.botCampaignDuration') }}
              </span>
              <input
                v-model.number="botCampaignForm.durationMinutes"
                type="number"
                min="1"
                class="mt-2 min-h-11 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 text-sm font-black text-white outline-none focus:border-violet-300/50"
              />
            </label>
          </div>

          <div class="mt-5 rounded-3xl border border-white/10 bg-white/5 p-4">
            <div class="flex items-center justify-between gap-3">
              <p class="text-[11px] font-black uppercase tracking-widest text-cyan-200">
                {{ $t('admin.monitor.botCampaignPreview') }}
              </p>
              <button
                type="button"
                class="text-[11px] font-black uppercase tracking-wide text-cyan-100/70 hover:text-white"
                @click="refreshBotNamePreview()"
              >
                {{ $t('admin.monitor.botCampaignRefreshNames') }}
              </button>
            </div>
            <p class="mt-2 text-sm font-bold text-slate-300">
              {{ botCampaignForm.botsCount }} bots · {{ botCampaignForm.amount }} votos · {{ botCampaignForm.durationMinutes }} min
            </p>
            <p class="mt-2 text-xs font-bold leading-5 text-slate-400">
              {{ botCampaignNamePreview.join(' · ') }}
            </p>
          </div>

          <div class="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              class="min-h-12 rounded-2xl border border-white/10 bg-white/5 px-5 text-sm font-black text-slate-200 transition hover:bg-white/10"
              @click="closeBotCampaignModal"
            >
              {{ $t('admin.monitor.botCampaignClose') }}
            </button>
            <button
              type="button"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-violet-500 to-fuchsia-500 px-5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-fuchsia-950/40 transition hover:scale-[1.01] disabled:opacity-60"
              :disabled="isStartingBotCampaign"
              @click="startBotCampaign"
            >
              <i
                v-if="isStartingBotCampaign"
                class="fa-solid fa-circle-notch fa-spin"
                aria-hidden="true"
              ></i>
              {{ $t('admin.monitor.botCampaignStart') }}
            </button>
          </div>
        </article>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="isBotCampaignDetailOpen"
        class="fixed inset-0 z-90 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-md"
      >
        <article
          class="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-4xl border border-cyan-300/30 bg-[#080a18] text-white shadow-2xl shadow-cyan-950/40"
        >
          <div class="border-b border-white/10 p-5 sm:p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="text-xs font-black uppercase tracking-[0.28em] text-cyan-300">
                  {{ $t('admin.monitor.botCampaignDetailTitle') }}
                </p>
                <h2 class="mt-2 text-2xl font-black sm:text-3xl">
                  {{ botCampaignDetail?.artistName || $t('admin.common.artist') }}
                </h2>
                <p
                  v-if="botCampaignDetail"
                  class="mt-2 text-sm font-bold text-slate-300"
                >
                  {{ botCampaignStatusLabel(botCampaignDetail.status) }}
                  ·
                  {{
                    $t('admin.monitor.botCampaignProgressDetail', {
                      applied: botCampaignDetail.appliedAmount || 0,
                      total: botCampaignDetail.totalAmount || 0,
                      percent: botCampaignDetail.percent || 0,
                      remaining: botCampaignDetail.remainingAmount || 0,
                    })
                  }}
                </p>
                <p
                  v-if="botCampaignDetail?.stats"
                  class="mt-1 text-xs font-bold text-slate-400"
                >
                  {{
                    $t('admin.monitor.botCampaignDetailStats', {
                      voted: botCampaignDetail.stats.botsVoted || 0,
                      total: botCampaignDetail.stats.botsTotal || 0,
                      ledger: botCampaignDetail.stats.ledgerVotes || 0,
                    })
                  }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-if="botCampaignDetail?.status === 'running' || botCampaignDetail?.status === 'paused'"
                  type="button"
                  class="inline-flex min-h-10 items-center justify-center gap-2 rounded-2xl border border-red-300/40 bg-red-500 px-4 text-xs font-black uppercase tracking-wide text-white disabled:opacity-50"
                  :disabled="cancellingBotCampaignId === botCampaignDetail?.id"
                  @click="cancelBotCampaign(botCampaignDetail)"
                >
                  {{ $t('admin.monitor.botCampaignStop') }}
                </button>
                <button
                  type="button"
                  class="min-h-10 rounded-2xl border border-white/10 bg-white/5 px-4 text-xs font-black text-slate-200"
                  @click="closeBotCampaignDetail"
                >
                  {{ $t('admin.monitor.botCampaignClose') }}
                </button>
              </div>
            </div>
            <div
              v-if="botCampaignDetail"
              class="mt-4 h-2 overflow-hidden rounded-full bg-white/10"
            >
              <div
                class="h-full rounded-full bg-linear-to-r from-cyan-400 to-fuchsia-400 transition-[width]"
                :style="{ width: `${botCampaignDetail.percent || 0}%` }"
              ></div>
            </div>
          </div>

          <div class="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 sm:grid-cols-2 sm:p-6">
            <div v-if="isLoadingBotCampaignDetail" class="col-span-full py-10 text-center text-sm font-bold text-slate-400">
              <i class="fa-solid fa-circle-notch fa-spin mr-2" aria-hidden="true"></i>
              {{ $t('admin.monitor.botCampaignDetailLoading') }}
            </div>

            <template v-else-if="botCampaignDetail">
              <div>
                <p class="text-[11px] font-black uppercase tracking-widest text-cyan-200">
                  {{ $t('admin.monitor.botCampaignBotsList') }}
                </p>
                <div class="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                  <div
                    v-for="bot in botCampaignDetail.bots || []"
                    :key="bot.name"
                    class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2"
                  >
                    <div class="min-w-0">
                      <p class="truncate text-sm font-black text-white">{{ bot.name }}</p>
                      <p class="text-[11px] font-bold text-slate-500">
                        {{
                          bot.hasVoted
                            ? $t('admin.monitor.botCampaignBotVoted', { hits: bot.hits || 0 })
                            : $t('admin.monitor.botCampaignBotWaiting')
                        }}
                      </p>
                    </div>
                    <span
                      class="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black"
                      :class="bot.hasVoted
                        ? 'border-emerald-300/25 bg-emerald-400/10 text-emerald-100'
                        : 'border-white/10 bg-white/5 text-slate-400'"
                    >
                      {{ $t('admin.common.votes', { count: bot.votes || 0 }) }}
                    </span>
                  </div>
                  <p
                    v-if="!(botCampaignDetail.bots || []).length"
                    class="rounded-2xl border border-white/10 px-3 py-4 text-sm font-bold text-slate-500"
                  >
                    {{ $t('admin.monitor.botCampaignNoBots') }}
                  </p>
                </div>
              </div>

              <div>
                <p class="text-[11px] font-black uppercase tracking-widest text-fuchsia-200">
                  {{ $t('admin.monitor.botCampaignRecentVotes') }}
                </p>
                <div class="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                  <div
                    v-for="vote in botCampaignDetail.recentVotes || []"
                    :key="vote.id"
                    class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2"
                  >
                    <div class="min-w-0">
                      <p class="truncate text-sm font-black text-white">{{ vote.name }}</p>
                      <p class="text-[11px] font-bold text-slate-500">{{ formatTime(vote.createdAt) }}</p>
                    </div>
                    <span class="shrink-0 rounded-full border border-fuchsia-300/20 bg-fuchsia-400/10 px-2.5 py-1 text-[11px] font-black text-fuchsia-100">
                      {{ $t('admin.common.votes', { count: vote.amount || 1 }) }}
                    </span>
                  </div>
                  <p
                    v-if="!(botCampaignDetail.recentVotes || []).length"
                    class="rounded-2xl border border-white/10 px-3 py-4 text-sm font-bold text-slate-500"
                  >
                    {{ $t('admin.monitor.botCampaignNoVotesYet') }}
                  </p>
                </div>
              </div>
            </template>
          </div>
        </article>
      </div>
    </Teleport>

  </section>
</template>

<style scoped>
.admin-versus-vs {
  height: 7rem;
}

@media (min-width: 640px) {
  .admin-versus-vs {
    height: 9rem;
  }
}
</style>
