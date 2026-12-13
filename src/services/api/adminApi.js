import { apiFormRequest, apiRequest, getStoredAuth } from './client'

const authToken = () => getStoredAuth()?.accessToken

export const adminRequest = (path, options = {}) =>
  apiRequest(`/admin${path}`, {
    ...options,
    token: authToken(),
  })

export const adminFormRequest = (path, options = {}) =>
  apiFormRequest(`/admin${path}`, {
    ...options,
    token: authToken(),
  })

export const getAdminDashboard = () => adminRequest('/dashboard')
export const getAdminNavCounts = () => adminRequest('/nav-counts')
export const getAdminOverview = (days = 30) => adminRequest(`/overview?days=${days}`)
export const getAdminMetrics = () => adminRequest('/metrics')
export const getAdminUsers = ({
  page = 1,
  limit = 20,
  search = '',
  role = '',
  sort = 'newest',
  accountStatus = '',
} = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    sort: String(sort || 'newest'),
  })
  const query = String(search || '').trim()
  const roleFilter = String(role || '').trim()
  const statusFilter = String(accountStatus || '').trim()
  if (query) {
    params.set('search', query)
  }
  if (roleFilter) {
    params.set('role', roleFilter)
  }
  if (statusFilter) {
    params.set('accountStatus', statusFilter)
  }
  return adminRequest(`/users?${params.toString()}`)
}
export const updateAdminUser = (id, body) => adminRequest(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminUser = (id) =>
  adminRequest(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getAdminUserProfile = (id) => adminRequest(`/users/${encodeURIComponent(id)}/profile`)
export const getAdminUserAlerts = (id, limit = 80) =>
  adminRequest(`/users/${encodeURIComponent(id)}/alerts?limit=${limit}`)
export const getAdminUserComments = (id, limit = 50, page = 1) =>
  adminRequest(`/users/${encodeURIComponent(id)}/comments?limit=${limit}&page=${page}`)
export const deleteAdminUserComment = (userId, commentId) =>
  adminRequest(`/users/${encodeURIComponent(userId)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
  })
export const getAdminUserActivity = (id, limit = 120) =>
  adminRequest(`/users/${encodeURIComponent(id)}/activity?limit=${limit}`)
export const getAdminUserActivityDays = (id, days = 90) =>
  adminRequest(`/users/${encodeURIComponent(id)}/activity-days?days=${days}`)
export const uploadAdminImage = (type, file) => {
  const formData = new FormData()
  formData.append('file', file)

  return adminFormRequest(`/uploads/${encodeURIComponent(type)}`, {
    method: 'POST',
    body: formData,
  })
}

export const listAdminUploads = ({
  type = '',
  q = '',
  kind = '',
  page = 1,
  limit = 36,
} = {}) => {
  const params = new URLSearchParams({
    page: String(page || 1),
    limit: String(limit || 36),
  })
  const typeFilter = String(type || '').trim()
  const query = String(q || '').trim()
  const kindFilter = String(kind || '').trim()
  if (typeFilter) params.set('type', typeFilter)
  if (query) params.set('q', query)
  if (kindFilter) params.set('kind', kindFilter)
  return adminRequest(`/uploads?${params.toString()}`)
}

export const deleteAdminUpload = (type, filename) =>
  adminRequest(`/uploads/${encodeURIComponent(type)}/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
  })

export const getAdminArtists = (limit = 250, offset = 0, kind = '') => {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  })
  if (kind) params.set('kind', kind)
  return adminRequest(`/artists?${params.toString()}`)
}
export const createAdminArtist = (body) => adminRequest('/artists', { method: 'POST', body })
export const updateAdminArtist = (id, body) => adminRequest(`/artists/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminArtist = (id) => adminRequest(`/artists/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getAdminArtistMembers = (artistId) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/members`)
export const setAdminArtistMembers = (artistId, memberIds) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/members`, { method: 'PUT', body: { memberIds } })
export const getAdminArtistBands = (artistId) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/bands`)
export const setAdminArtistBands = (artistId, bandIds) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/bands`, { method: 'PUT', body: { bandIds } })
export const getAdminArtistSongs = (artistId) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/songs`)
export const getAdminSongs = (limit = 500, offset = 0) =>
  adminRequest(`/songs?limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}`)
export const getAdminSong = (id) => adminRequest(`/songs/${encodeURIComponent(id)}`)
export const updateAdminSong = (id, body) =>
  adminRequest(`/songs/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const createAdminArtistSong = (artistId, body) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/songs`, { method: 'POST', body })
export const deleteAdminArtistSong = (songId) =>
  adminRequest(`/songs/${encodeURIComponent(songId)}`, { method: 'DELETE' })
export const getAdminArtistAlbums = (artistId) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/albums`)
export const getAdminAlbums = (limit = 500, offset = 0) =>
  adminRequest(`/albums?limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}`)
export const getAdminAlbum = (id) => adminRequest(`/albums/${encodeURIComponent(id)}`)
export const updateAdminAlbum = (id, body) =>
  adminRequest(`/albums/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const createAdminArtistAlbum = (artistId, body) =>
  adminRequest(`/artists/${encodeURIComponent(artistId)}/albums`, { method: 'POST', body })
export const deleteAdminAlbum = (albumId) =>
  adminRequest(`/albums/${encodeURIComponent(albumId)}`, { method: 'DELETE' })

export const getAdminPollCategories = () => adminRequest('/poll-categories')
export const createAdminPollCategory = (body) => adminRequest('/poll-categories', { method: 'POST', body })
export const updateAdminPollCategory = (id, body) => adminRequest(`/poll-categories/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminPollCategory = (id) => adminRequest(`/poll-categories/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminPolls = (limit = 100) => adminRequest(`/polls?limit=${limit}`)
export const createAdminPoll = (body) => adminRequest('/polls', { method: 'POST', body })
export const updateAdminPoll = (id, body) => adminRequest(`/polls/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminPoll = (id) => adminRequest(`/polls/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminRounds = (pollId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds`)
export const createAdminRound = (pollId, body) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds`, { method: 'POST', body })
export const updateAdminRound = (pollId, roundId, body) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds/${encodeURIComponent(roundId)}`, { method: 'PATCH', body })
export const deleteAdminRound = (pollId, roundId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds/${encodeURIComponent(roundId)}`, { method: 'DELETE' })
export const createAdminContestant = (pollId, body) => adminRequest(`/polls/${encodeURIComponent(pollId)}/contestants`, { method: 'POST', body })
export const updateAdminContestant = (pollId, contestantId, body) => adminRequest(`/polls/${encodeURIComponent(pollId)}/contestants/${encodeURIComponent(contestantId)}`, { method: 'PATCH', body })
export const deleteAdminContestant = (pollId, contestantId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/contestants/${encodeURIComponent(contestantId)}`, { method: 'DELETE' })
export const adjustAdminContestantVotes = (pollId, contestantId, amount) => adminRequest(`/polls/${encodeURIComponent(pollId)}/contestants/${encodeURIComponent(contestantId)}/manual-votes`, { method: 'POST', body: { amount } })
export const createAdminBotCampaign = (pollId, contestantId, body) =>
  adminRequest(
    `/polls/${encodeURIComponent(pollId)}/contestants/${encodeURIComponent(contestantId)}/bot-campaigns`,
    { method: 'POST', body },
  )
export const getAdminBotCampaigns = (pollId) =>
  adminRequest(`/polls/${encodeURIComponent(pollId)}/bot-campaigns`)
export const getAdminBotCampaign = (campaignId) =>
  adminRequest(`/bot-campaigns/${encodeURIComponent(campaignId)}`)
export const cancelAdminBotCampaign = (campaignId) =>
  adminRequest(`/bot-campaigns/${encodeURIComponent(campaignId)}/cancel`, {
    method: 'POST',
    body: {},
  })
export const suggestAdminCommentBotMessages = (pollId, body) =>
  adminRequest(`/polls/${encodeURIComponent(pollId)}/comment-bot-campaigns/suggest-messages`, {
    method: 'POST',
    body,
  })
export const createAdminCommentBotCampaign = (pollId, body) =>
  adminRequest(`/polls/${encodeURIComponent(pollId)}/comment-bot-campaigns`, {
    method: 'POST',
    body,
  })
export const getAdminCommentBotCampaigns = (pollId) =>
  adminRequest(`/polls/${encodeURIComponent(pollId)}/comment-bot-campaigns`)
export const getAdminCommentBotCampaign = (campaignId) =>
  adminRequest(`/comment-bot-campaigns/${encodeURIComponent(campaignId)}`)
export const cancelAdminCommentBotCampaign = (campaignId) =>
  adminRequest(`/comment-bot-campaigns/${encodeURIComponent(campaignId)}/cancel`, {
    method: 'POST',
    body: {},
  })
export const deleteAdminCommentBotComments = (campaignId) =>
  adminRequest(`/comment-bot-campaigns/${encodeURIComponent(campaignId)}/delete-comments`, {
    method: 'POST',
    body: {},
  })
export const finishAdminRound = (pollId, roundId, body) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds/${encodeURIComponent(roundId)}/finish`, { method: 'POST', body })
export const launchAdminRound = (pollId, roundId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds/${encodeURIComponent(roundId)}/launch`, { method: 'POST', body: {} })
export const closeAdminPoll = (pollId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/close`, { method: 'POST', body: {} })
export const generateAdminVersus = (pollId, roundId) => adminRequest(`/polls/${encodeURIComponent(pollId)}/rounds/${encodeURIComponent(roundId)}/generate-versus`, { method: 'POST', body: {} })

export const getModerationOverview = (hours = 24) => adminRequest(`/moderation/overview?hours=${hours}`)
export const getModerationIpActivity = (hours = 24, limit = 50) => adminRequest(`/moderation/ip-activity?hours=${hours}&limit=${limit}`)
export const getModerationRecentVotes = (limit = 100) => adminRequest(`/moderation/recent-votes?limit=${limit}`)
export const getModerationBlocks = () => adminRequest('/moderation/blocks')
export const getModerationAlerts = ({ limit = 20, page = 1, status = '', type = '' } = {}) => {
  const params = new URLSearchParams({ limit: String(limit), page: String(page) })
  if (status) params.set('status', status)
  if (type) params.set('type', type)
  return adminRequest(`/moderation/alerts?${params.toString()}`)
}
export const dismissModerationAlert = (id) =>
  adminRequest(`/moderation/alerts/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: {} })
export const blockModerationIp = (ipHash, reason) => adminRequest('/moderation/block-ip', { method: 'POST', body: { ipHash, reason } })
export const unblockModerationIp = (ipHash) => adminRequest(`/moderation/block-ip/${encodeURIComponent(ipHash)}`, { method: 'DELETE' })
export const blockModerationUser = (userId, reason, durationHours) =>
  adminRequest('/moderation/block-user', {
    method: 'POST',
    body: { userId, reason, durationHours },
  })
export const unblockModerationUser = (userId) => adminRequest(`/moderation/block-user/${encodeURIComponent(userId)}`, { method: 'DELETE' })
export const getModerationDictionary = () => adminRequest('/moderation/dictionary')
export const updateModerationDictionary = (body) =>
  adminRequest('/moderation/dictionary', { method: 'PUT', body })
export const testModerationDictionary = (text) =>
  adminRequest('/moderation/dictionary/test', { method: 'POST', body: { text } })
export const getModerationComments = ({ status = 'pending', pollId = '', page = 1, limit = 25 } = {}) => {
  const params = new URLSearchParams()
  if (status) params.set('status', String(status))
  if (pollId) params.set('pollId', String(pollId))
  params.set('page', String(page))
  params.set('limit', String(limit))
  return adminRequest(`/moderation/comments?${params.toString()}`)
}
export const getModerationCommentsSummary = () => adminRequest('/moderation/comments-summary')
export const setPollCommentsMode = (pollId, mode) =>
  adminRequest(`/moderation/polls/${encodeURIComponent(pollId)}/comments-mode`, {
    method: 'PUT',
    body: { mode },
  })
export const setAllPollsCommentsMode = (mode) =>
  adminRequest('/moderation/comments-mode-all', { method: 'PUT', body: { mode } })
export const hideAllComments = () =>
  adminRequest('/moderation/comments/hide-all', { method: 'POST', body: {} })
export const hideAllPollComments = (pollId) =>
  adminRequest(`/moderation/polls/${encodeURIComponent(pollId)}/comments/hide-all`, {
    method: 'POST',
    body: {},
  })
export const bulkModerateComments = (ids, action) =>
  adminRequest('/moderation/comments/bulk', { method: 'POST', body: { ids, action } })
export const approveModerationComment = (id) =>
  adminRequest(`/moderation/comments/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} })
export const rejectModerationComment = (id) =>
  adminRequest(`/moderation/comments/${encodeURIComponent(id)}/reject`, { method: 'POST', body: {} })
export const deleteModerationComment = (id) =>
  adminRequest(`/moderation/comments/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminPushUsers = (search = '', limit = 50) =>
  adminRequest(`/push/users?search=${encodeURIComponent(search)}&limit=${limit}`)
export const getAdminPushTokens = (userId = '') =>
  adminRequest(`/push/tokens${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`)
export const sendAdminPush = (body) =>
  adminRequest('/push/send', { method: 'POST', body })
export const getAdminPushJob = (jobId) =>
  adminRequest(`/push/jobs/${encodeURIComponent(jobId)}`)
export const sendAdminArtistPush = (artistId, body) =>
  adminRequest(`/push/artists/${encodeURIComponent(artistId)}/followers`, { method: 'POST', body })

export const getAdminMailStatus = () => adminRequest('/mail/status')
export const getAdminMailMetrics = () => adminRequest('/mail/metrics')
export const getAdminMailUsers = (search = '', limit = 80) =>
  adminRequest(`/mail/users?search=${encodeURIComponent(search)}&limit=${limit}`)
export const previewAdminMail = (body) =>
  adminRequest('/mail/preview', { method: 'POST', body })
export const getAdminVerificationMailTemplate = () =>
  adminRequest('/mail/templates/verification')
export const saveAdminVerificationMailTemplate = (body) =>
  adminRequest('/mail/templates/verification', { method: 'PUT', body })
export const sendAdminTestEmail = (body) =>
  adminRequest('/mail/send-test', { method: 'POST', body })
export const sendAdminVerificationTestEmail = (body) =>
  adminRequest('/mail/send-verification-test', { method: 'POST', body })
export const sendAdminBulkEmail = (body) =>
  adminRequest('/mail/send', { method: 'POST', body })
export const getAdminMailJob = (jobId) =>
  adminRequest(`/mail/jobs/${encodeURIComponent(jobId)}`)

export const getAdminNotificationCampaigns = () => adminRequest('/notification-campaigns')
export const createAdminNotificationCampaign = (body) =>
  adminRequest('/notification-campaigns', { method: 'POST', body })
export const updateAdminNotificationCampaign = (id, body) =>
  adminRequest(`/notification-campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminNotificationCampaign = (id) =>
  adminRequest(`/notification-campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const sendAdminNotificationCampaignNow = (id) =>
  adminRequest(`/notification-campaigns/${encodeURIComponent(id)}/send-now`, { method: 'POST', body: {} })

export const getAdminMissions = () => adminRequest('/missions')
export const createAdminMission = (body) => adminRequest('/missions', { method: 'POST', body })
export const updateAdminMission = (id, body) => adminRequest(`/missions/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminMission = (id) => adminRequest(`/missions/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminDailyRewards = () => adminRequest('/settings/daily-rewards')
export const updateAdminDailyRewards = (body) =>
  adminRequest('/settings/daily-rewards', { method: 'PATCH', body })

export const getAdminShareVoteBoost = () => adminRequest('/settings/share-vote-boost')
export const updateAdminShareVoteBoost = (body) =>
  adminRequest('/settings/share-vote-boost', { method: 'PATCH', body })

export const getAdminAppDownload = () => adminRequest('/settings/app-download')
export const updateAdminAppDownload = (body) =>
  adminRequest('/settings/app-download', { method: 'PATCH', body })

export const getAdminTerms = () => adminRequest('/settings/terms')
export const updateAdminTerms = (body) =>
  adminRequest('/settings/terms', { method: 'PATCH', body })

export const getAdminPrivacy = () => adminRequest('/settings/privacy')
export const updateAdminPrivacy = (body) =>
  adminRequest('/settings/privacy', { method: 'PATCH', body })

export const getAdminFanStore = () => adminRequest('/settings/fan-store')
export const updateAdminFanStore = (body) =>
  adminRequest('/settings/fan-store', { method: 'PATCH', body })

export const getAdminContentReports = ({
  status = '',
  page = 1,
  limit = 20,
} = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  if (status) params.set('status', status)
  return adminRequest(`/content-reports?${params.toString()}`)
}
export const updateAdminContentReport = (id, body) =>
  adminRequest(`/content-reports/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const thankAdminContentReporter = (id, body = {}) =>
  adminRequest(`/content-reports/${encodeURIComponent(id)}/thank-reporter`, {
    method: 'POST',
    body,
  })

export const getAdminNewsOverview = (days = 30) => adminRequest(`/news/overview?days=${days}`)
export const getAdminNewsPosts = ({ page = 1, limit = 20, q = '', status = '', locale = '', author = '', from = '', to = '' } = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  if (q) params.set('q', q)
  if (status) params.set('status', status)
  if (locale) params.set('locale', locale)
  if (author) params.set('author', author)
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  return adminRequest(`/news/posts?${params.toString()}`)
}
export const getAdminNewsPost = (id, locale = 'es') =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`)
export const createAdminNewsPost = (body) => adminRequest('/news/posts', { method: 'POST', body })
export const updateAdminNewsPost = (id, body) =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminNewsPost = (id, locale = 'es') =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`, { method: 'DELETE' })
export const restoreAdminNewsPost = (id, locale = 'es') =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}/restore?locale=${encodeURIComponent(locale)}`, { method: 'POST' })
/** Oculta/muestra notas en lote por rango de fechas (o por ids). dryRun solo cuenta. */
export const bulkAdminNewsPostsVisibility = ({ locale = 'es', from, to, action = 'hide', dryRun = false, ids } = {}) =>
  adminRequest('/news/posts/bulk-visibility', {
    method: 'POST',
    body: { locale, from, to, action, dryRun, ...(Array.isArray(ids) && ids.length ? { ids } : {}) },
  })

/** Media de WordPress (attachments) usado en notas, por idioma. */
export const listAdminNewsMedia = ({
  locale = 'es',
  q = '',
  kind = '',
  used = '1',
  page = 1,
  limit = 36,
} = {}) => {
  const params = new URLSearchParams({
    locale: String(locale || 'es'),
    page: String(page || 1),
    limit: String(limit || 36),
    used: String(used ?? '1'),
  })
  const query = String(q || '').trim()
  const kindFilter = String(kind || '').trim()
  if (query) params.set('q', query)
  if (kindFilter) params.set('kind', kindFilter)
  return adminRequest(`/news/media?${params.toString()}`)
}

export const getAdminNewsSiteSettings = (locale = 'en') =>
  adminRequest(`/news/site-settings?locale=${encodeURIComponent(locale)}`)
export const saveAdminNewsSiteSettings = (body, locale = 'en') =>
  adminRequest(`/news/site-settings?locale=${encodeURIComponent(locale)}`, {
    method: 'PUT',
    body,
  })

export const getAdminNewsAuthors = (locale = 'es', q = '') => {
  const params = new URLSearchParams({ locale })
  if (q) params.set('q', q)
  return adminRequest(`/news/authors?${params.toString()}`)
}
export const createAdminNewsAuthor = (body) =>
  adminRequest('/news/authors', { method: 'POST', body })
export const updateAdminNewsAuthor = (id, body) =>
  adminRequest(`/news/authors/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const transferAdminNewsAuthorPosts = (id, body) =>
  adminRequest(`/news/authors/${encodeURIComponent(id)}/transfer-posts`, { method: 'POST', body })
export const copyAdminNewsAuthorToLocale = (id, body) =>
  adminRequest(`/news/authors/${encodeURIComponent(id)}/copy-to-locale`, { method: 'POST', body })
export const deleteAdminNewsAuthor = (id, locale = 'es') =>
  adminRequest(`/news/authors/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`, { method: 'DELETE' })
export const getAdminNewsTagProfile = (id, locale = 'es') =>
  adminRequest(`/news/tags/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`)
export const updateAdminNewsTag = (id, body) =>
  adminRequest(`/news/tags/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const getAdminNewsTags = (locale = 'es', q = '') => {
  const params = new URLSearchParams({ locale })
  if (q) params.set('q', q)
  return adminRequest(`/news/tags?${params.toString()}`)
}
export const getAdminNewsAllComments = ({
  locale = 'es',
  status = 'all',
  q = '',
  page = 1,
  limit = 40,
} = {}) => {
  const params = new URLSearchParams({
    locale,
    page: String(page),
    limit: String(limit),
  })
  if (status && status !== 'all') params.set('status', status)
  if (q) params.set('q', q)
  return adminRequest(`/news/comments?${params.toString()}`)
}
export const getAdminNewsComments = (id, locale = 'es', status = 'all', page = 1, limit = 200) => {
  const params = new URLSearchParams({ locale, page: String(page), limit: String(limit) })
  if (status && status !== 'all') params.set('status', status)
  return adminRequest(`/news/posts/${encodeURIComponent(id)}/comments?${params.toString()}`)
}
export const updateAdminNewsPostCommentsMode = (id, commentsMode, locale = 'es') =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}/comments-mode`, {
    method: 'PATCH',
    body: { locale, commentsMode },
  })
export const moderateAdminNewsComment = (id, status, locale = 'es') =>
  adminRequest(`/news/comments/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`, {
    method: 'PATCH',
    body: { status },
  })
export const deleteAdminNewsComment = (id, locale = 'es') =>
  adminRequest(`/news/comments/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`, {
    method: 'DELETE',
  })
export const hideAllAdminNewsPostComments = (id, locale = 'es') =>
  adminRequest(`/news/posts/${encodeURIComponent(id)}/comments/hide-all`, {
    method: 'POST',
    body: { locale },
  })
export const bulkAdminNewsComments = (ids, action, locale = 'es') =>
  adminRequest('/news/comments/bulk', {
    method: 'POST',
    body: { ids, action, locale },
  })
export const getAdminNewsCategories = (locale = '') =>
  adminRequest(`/news/categories${locale ? `?locale=${encodeURIComponent(locale)}` : ''}`)
export const createAdminNewsCategory = (body) => adminRequest('/news/categories', { method: 'POST', body })
export const updateAdminNewsCategory = (id, body) =>
  adminRequest(`/news/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminNewsCategory = (id) =>
  adminRequest(`/news/categories/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminNewsPages = (locale = 'es') =>
  adminRequest(`/news/pages?locale=${encodeURIComponent(locale)}`)
export const getAdminNewsPage = (key, locale = 'es') =>
  adminRequest(`/news/pages/${encodeURIComponent(key)}?locale=${encodeURIComponent(locale)}`)
export const updateAdminNewsPage = (key, body) =>
  adminRequest(`/news/pages/${encodeURIComponent(key)}`, { method: 'PATCH', body })

export const getAdminNewsCommentReports = (locale = 'es', status = 'open') =>
  adminRequest(`/news/comment-reports?locale=${encodeURIComponent(locale)}&status=${encodeURIComponent(status)}`)
export const updateAdminNewsCommentReport = (id, body, locale = 'es') =>
  adminRequest(`/news/comment-reports/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`, {
    method: 'PATCH',
    body,
  })
export const getAdminNewsCommentReportOptions = (locale = 'es') =>
  adminRequest(`/news/comment-report-options?locale=${encodeURIComponent(locale)}`)
export const saveAdminNewsCommentReportOptions = (items, locale = 'es') =>
  adminRequest(`/news/comment-report-options?locale=${encodeURIComponent(locale)}`, {
    method: 'PUT',
    body: { items },
  })

export const getAdminNewsApiKeys = () => adminRequest('/news/api-keys')
export const createAdminNewsApiKey = (body) => adminRequest('/news/api-keys', { method: 'POST', body })
export const updateAdminNewsApiKey = (id, body) =>
  adminRequest(`/news/api-keys/${encodeURIComponent(id)}`, { method: 'PATCH', body })
export const deleteAdminNewsApiKey = (id) =>
  adminRequest(`/news/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' })

export const getAdminForumCategories = () => adminRequest('/forum/categories')
export const createAdminForumCategory = (body) => adminRequest('/forum/categories', { method: 'POST', body })
export const updateAdminForumCategory = (slug, body) =>
  adminRequest(`/forum/categories/${encodeURIComponent(slug)}`, { method: 'PATCH', body })
export const getAdminForumTopics = ({ page = 1, limit = 20, q = '', category = '', status = 'all' } = {}) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    status,
    locale: 'es',
  })
  if (q) params.set('q', q)
  if (category) params.set('category', category)
  return adminRequest(`/forum/topics?${params.toString()}`)
}
export const updateAdminForumTopic = (id, body) =>
  adminRequest(`/forum/topics/${encodeURIComponent(id)}`, { method: 'PATCH', body })
