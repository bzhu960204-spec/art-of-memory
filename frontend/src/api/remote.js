import { notifyError } from './errors'

export { onApiError } from './errors'

const API_BASE = '/api';

async function request(url, options = {}, context) {
  const fail = (msg) => {
    const full = context ? `${context}：${msg}` : msg
    notifyError(full)
    return new Error(full)
  }

  const isForm = options.body instanceof FormData
  let response
  try {
    response = await fetch(`${API_BASE}${url}`, {
      ...options,
      // Let the browser set the multipart boundary for FormData
      headers: isForm ? options.headers : { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    throw fail('网络连接失败，请检查后端服务');
  }

  let result
  try {
    result = await response.json();
  } catch {
    throw fail(`服务器响应异常（HTTP ${response.status}）`);
  }
  if (result.code === 200) {
    return result.data;
  }
  throw fail(result.msg || '请求失败');
}

export const api = {
  getPaoRandom: (limit = 20) => request(`/pao/random?limit=${limit}`),
  getPaoSession: (limit = 20) => request(`/pao/session?limit=${limit}`),
  // Spaced repetition
  getSrsDue: (module, limit = 20) => request(`/srs/due?module=${module}&limit=${limit}`),
  getSrsStats: (module) => request(`/srs/stats?module=${module}`),
  // Full data export (download link, not a JSON request)
  backupExportUrl: `${API_BASE}/backup/export`,
  historyBankExportUrl: `${API_BASE}/backup/history-bank`,
  // Backup import: `text` is the file content; the preview changes nothing
  previewBackupImport: (text) => request('/backup/import/preview', { method: 'POST', body: text }, '读取备份文件失败'),
  importBackup: (text) => request('/backup/import', { method: 'POST', body: text }, '导入失败'),
  postPaoReview: (items) => request('/pao/review', { method: 'POST', body: JSON.stringify(items) }),
  getWordsRandom: (limit = 20, mixed = false) => request(`/words/random?limit=${limit}&mixed=${mixed}`),
  getCardsShuffle: () => request('/cards/shuffle'),
  saveRecord: (record) => request('/records/save', { method: 'POST', body: JSON.stringify(record) }, '训练成绩保存失败'),
  getRecords: (module) => request(`/records/list${module ? `?module=${module}` : ''}`),
  // Object codes (00-99 Object System)
  getObjectAll: () => request('/objects/all'),
  putObject: (num, body) => request(`/objects/${num}`, { method: 'PUT', body: JSON.stringify(body) }),
  postObjectWeights: (updates) => request('/objects/weights', { method: 'POST', body: JSON.stringify(updates) }),
  postObjectWeightsReset: () => request('/objects/weights/reset', { method: 'POST', body: '[]' }),
  postObjectReview: (items) => request('/objects/review', { method: 'POST', body: JSON.stringify(items) }),
  postObjectImport: (items) => request('/objects/import', { method: 'POST', body: JSON.stringify(items) }),
  // Card codes (52 playing cards → images)
  getCardCodeAll: () => request('/card-codes/all'),
  putCardCode: (key, body) => request(`/card-codes/${key}`, { method: 'PUT', body: JSON.stringify(body) }),
  postCardCodeWeights: (updates) => request('/card-codes/weights', { method: 'POST', body: JSON.stringify(updates) }),
  postCardCodeReview: (items) => request('/card-codes/review', { method: 'POST', body: JSON.stringify(items) }, '复习进度保存失败'),
  postCardCodeImport: (items) => request('/card-codes/import', { method: 'POST', body: JSON.stringify(items) }),
  // Palace images
  getPalaceList: () => request('/palaces/list'),
  uploadPalaceImage: (formData) => request('/palaces/upload', { method: 'POST', body: formData }, '上传失败'),
  deletePalaceImage: (id) => request(`/palaces/${id}`, { method: 'DELETE' }),
  // Where to load a gallery picture from (the phone keeps pictures as data URLs instead)
  palaceImageUrl: (image) => (image ? `${API_BASE}/palaces/image/${image.fileName}` : null),
  palacePackExportUrl: `${API_BASE}/backup/palaces`,
  // Memory palaces (ordered loci used during training)
  getMemoryPalaces: () => request('/memory-palaces'),
  getMemoryPalace: (id) => request(`/memory-palaces/${id}`),
  createMemoryPalace: (body) => request('/memory-palaces', { method: 'POST', body: JSON.stringify(body) }, '创建宫殿失败'),
  updateMemoryPalace: (id, body) => request(`/memory-palaces/${id}`, { method: 'PUT', body: JSON.stringify(body) }, '保存宫殿失败'),
  deleteMemoryPalace: (id) => request(`/memory-palaces/${id}`, { method: 'DELETE' }, '删除宫殿失败'),
  putMemoryPalaceLoci: (id, loci) => request(`/memory-palaces/${id}/loci`, { method: 'PUT', body: JSON.stringify(loci) }, '保存地点失败'),
  postMemoryPalaceUsage: (id, usage) => request(`/memory-palaces/${id}/usage`, { method: 'POST', body: JSON.stringify(usage) }, '地点桩统计保存失败'),
  resetMemoryPalaceStats: (id) => request(`/memory-palaces/${id}/stats/reset`, { method: 'POST' }, '重置统计失败'),
  // Analytics
  getAnalyticsTrend: (days = 30, module) => request(`/analytics/trend?days=${days}${module ? `&module=${module}` : ''}`),
  getAnalyticsSummary: (days = 30) => request(`/analytics/summary?days=${days}`),
  getAnalyticsWeakest: (limit = 10, module) => request(`/analytics/weakest?limit=${limit}${module ? `&module=${module}` : ''}`),
  getAnalyticsBests: () => request('/analytics/bests'),
  // Challenge & Achievements
  getDailyChallenge: () => request('/challenge/daily'),
  getChallengeHistory: () => request('/challenge/daily/history'),
  getStreak: () => request('/challenge/streak'),
  getAchievements: () => request('/challenge/achievements'),
  // History question bank (important real events), filtered by learning topic ('ALL' = every topic)
  getHistoryStats: (topic = 'ALL') => request(`/history/stats?topic=${topic}`),
  getHistoryRound: ({ count, topic = 'ALL', category, exactDay }) => request(`/history/round?${new URLSearchParams({
    count, topic, exactDay, ...(category ? { category } : {}),
  })}`),
  getHistoryDue: (limit = 20, topic = 'ALL') => request(`/history/due?limit=${limit}&topic=${topic}`),
  postHistoryAnswers: (answers) => request('/history/answers', { method: 'POST', body: JSON.stringify(answers) }, '复习进度保存失败'),
  putHistoryStatus: (wikidataId, status) => request(`/history/events/${wikidataId}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  getHistoryLibrary: ({ filter, topic = 'ALL', q, page, size }) => request(`/history/events?${new URLSearchParams({
    filter, topic, page, size, ...(q ? { q } : {}),
  })}`),
  deleteHistoryProgress: (wikidataId) => request(`/history/events/${wikidataId}/progress`, { method: 'DELETE' }, '重置学习进度失败'),
  getHistoryRecent: ({ days, topic = 'ALL', includeKnown, wrongOnly, limit = 500 }) => request(`/history/recent?${new URLSearchParams({
    days, topic, includeKnown, wrongOnly, limit,
  })}`),
  startHistorySync: (topics = []) => request('/history/sync', { method: 'POST', body: JSON.stringify({ topics }) }, '同步失败'),
  getHistorySyncStatus: () => request('/history/sync/status'),
  // Knowledge cards (question / answer decks with spaced repetition)
  getKnowledgeDecks: () => request('/knowledge/decks'),
  createKnowledgeDeck: (body) => request('/knowledge/decks', { method: 'POST', body: JSON.stringify(body) }, '创建卡组失败'),
  updateKnowledgeDeck: (id, body) => request(`/knowledge/decks/${id}`, { method: 'PUT', body: JSON.stringify(body) }, '保存卡组失败'),
  deleteKnowledgeDeck: (id) => request(`/knowledge/decks/${id}`, { method: 'DELETE' }, '删除卡组失败'),
  getKnowledgeCards: (deckId) => request(`/knowledge/decks/${deckId}/cards`),
  addKnowledgeCard: (deckId, body) => request(`/knowledge/decks/${deckId}/cards`, { method: 'POST', body: JSON.stringify(body) }, '添加卡片失败'),
  importKnowledgeCards: (deckId, items) => request(`/knowledge/decks/${deckId}/import`, { method: 'POST', body: JSON.stringify(items) }, '导入失败'),
  updateKnowledgeCard: (id, body) => request(`/knowledge/cards/${id}`, { method: 'PUT', body: JSON.stringify(body) }, '保存卡片失败'),
  deleteKnowledgeCard: (id) => request(`/knowledge/cards/${id}`, { method: 'DELETE' }, '删除卡片失败'),
  deleteKnowledgeProgress: (id) => request(`/knowledge/cards/${id}/progress`, { method: 'DELETE' }, '重置学习进度失败'),
  getKnowledgeSession: ({ deckId, newLimit = 10 } = {}) => request(`/knowledge/session?${new URLSearchParams({
    newLimit, ...(deckId ? { deckId } : {}),
  })}`),
  postKnowledgeReviews: (reviews) => request('/knowledge/reviews', { method: 'POST', body: JSON.stringify(reviews) }, '复习进度保存失败'),
  // Network proxy for syncing from Wikimedia
  getProxySettings: () => request('/settings/proxy'),
  putProxySettings: (body) => request('/settings/proxy', { method: 'PUT', body: JSON.stringify(body) }, '代理设置保存失败'),
  testProxySettings: (body) => request('/settings/proxy/test', { method: 'POST', body: JSON.stringify(body) }, '代理测试失败'),
  // Syncing with the phone app (desktop only): this computer, the paired phones and pairing offers
  getSyncOverview: () => request('/sync/overview'),
  startSyncPairing: () => request('/sync/pairing', { method: 'POST' }, '生成配对码失败'),
  cancelSyncPairing: () => request('/sync/pairing', { method: 'DELETE' }),
  removeSyncDevice: (id) => request(`/sync/devices/${id}`, { method: 'DELETE' }, '移除失败'),
};
