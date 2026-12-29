import { notifyError } from '../errors'
import { getDb } from './db'
import { today } from './time'
import { checkLimit, requireModule, validateReviewItems } from './validation'
import * as backup from './services/backup'
import * as codes from './services/codes'
import * as history from './services/history'
import * as knowledge from './services/knowledge'
import * as palaces from './services/palaces'
import * as palaceImages from './services/palaceImages'
import * as pao from './services/pao'
import * as progress from './services/progress'
import * as records from './services/records'
import * as srs from './services/srs'
import * as stats from './services/stats'

export { onApiError } from '../errors'

/**
 * On-device implementation of the `api` object in ../remote.js: same method names, arguments and resolved values
 * (the backend's `result.data`), backed by SQLite instead of HTTP. Errors are reported through onApiError like the
 * remote client does. Methods not ported yet reject with a message naming the milestone that brings them.
 */
function handler(fn, context) {
  return async (...args) => {
    try {
      return await fn(await getDb(), ...args)
    } catch (e) {
      const full = context ? `${context}：${e.message}` : e.message
      notifyError(full)
      throw new Error(full, { cause: e })
    }
  }
}

function unsupported(message) {
  return async () => {
    notifyError(message)
    throw new Error(message)
  }
}

const implemented = {
  getPaoRandom: handler((db, limit = 20) => pao.getRandomCards(db, checkLimit(limit, 100))),
  getPaoSession: handler((db, limit = 20) => pao.getSessionCards(db, checkLimit(limit, 100), today())),
  postPaoReview: handler(async (db, items) => {
    await pao.processReview(db, validateReviewItems(items), today())
    return 'Review saved'
  }),
  getSrsDue: handler((db, module, limit = 20) => srs.dueItems(db, requireModule(module), today(), checkLimit(limit, 100))),
  getSrsStats: handler((db, module) => srs.stats(db, requireModule(module), today())),
  saveRecord: handler((db, record) => records.save(db, record), '训练成绩保存失败'),
  getRecords: handler((db, module, limit = 20) => records.getRecent(db, module, checkLimit(limit, 200))),
  previewBackupImport: handler((db, text) => backup.previewImport(db, text), '读取备份文件失败'),
  importBackup: handler((db, text) => backup.importBackup(db, text), '导入失败'),
  // Exports are shared as files on the phone (see api/local/backupFiles.js)
  backupExportUrl: null,
  historyBankExportUrl: null,
  palacePackExportUrl: null,

  // Object codes (00-99) and card codes (52 cards)
  getObjectAll: handler(db => codes.getAll(db, 'OBJECT')),
  putObject: handler((db, num, body) => codes.update(db, 'OBJECT', num, body)),
  postObjectWeights: handler(async (db, updates) => {
    await codes.updateWeights(db, 'OBJECT', updates)
    return 'Weights updated'
  }),
  postObjectWeightsReset: handler(async db => {
    await codes.resetWeights(db, 'OBJECT')
    return 'Weights reset'
  }),
  postObjectReview: handler(async (db, items) => {
    await codes.processReview(db, 'OBJECT', items, today())
    return 'Review saved'
  }),
  postObjectImport: handler((db, items) => codes.importCodes(db, 'OBJECT', items)),
  getCardCodeAll: handler(db => codes.getAll(db, 'CARD_CODE')),
  putCardCode: handler((db, key, body) => codes.update(db, 'CARD_CODE', key, body)),
  postCardCodeWeights: handler(async (db, updates) => {
    await codes.updateWeights(db, 'CARD_CODE', updates)
    return 'Weights updated'
  }),
  postCardCodeReview: handler(async (db, items) => {
    await codes.processReview(db, 'CARD_CODE', items, today())
    return 'Review saved'
  }, '复习进度保存失败'),
  postCardCodeImport: handler((db, items) => codes.importCodes(db, 'CARD_CODE', items)),

  // Knowledge cards
  getKnowledgeDecks: handler(db => knowledge.listDecks(db, today())),
  createKnowledgeDeck: handler((db, body) => knowledge.createDeck(db, body), '创建卡组失败'),
  updateKnowledgeDeck: handler((db, id, body) => knowledge.updateDeck(db, id, body), '保存卡组失败'),
  deleteKnowledgeDeck: handler((db, id) => knowledge.deleteDeck(db, id), '删除卡组失败'),
  getKnowledgeCards: handler((db, deckId) => knowledge.listCards(db, deckId)),
  addKnowledgeCard: handler((db, deckId, body) => knowledge.addCard(db, deckId, body), '添加卡片失败'),
  importKnowledgeCards: handler((db, deckId, items) => knowledge.importCards(db, deckId, items), '导入失败'),
  updateKnowledgeCard: handler((db, id, body) => knowledge.updateCard(db, id, body), '保存卡片失败'),
  deleteKnowledgeCard: handler((db, id) => knowledge.deleteCard(db, id), '删除卡片失败'),
  deleteKnowledgeProgress: handler((db, id) => knowledge.resetProgress(db, id), '重置学习进度失败'),
  getKnowledgeSession: handler((db, options) => knowledge.session(db, options, today())),
  postKnowledgeReviews: handler((db, reviews) => knowledge.recordReviews(db, reviews, today()), '复习进度保存失败'),

  // History question bank (imported from the desktop; syncing stays desktop-only)
  getHistoryStats: handler((db, topic = 'ALL') => history.getStats(db, topic, today())),
  getHistoryRound: handler((db, options) => history.getRound(db, options)),
  getHistoryDue: handler((db, limit = 20, topic = 'ALL') => history.getDue(db, limit, topic, today())),
  postHistoryAnswers: handler((db, answers) => history.recordAnswers(db, answers, today()), '复习进度保存失败'),
  putHistoryStatus: handler((db, wikidataId, status) => history.updateStatus(db, wikidataId, status)),
  getHistoryLibrary: handler((db, options) => history.getLibrary(db, options, today())),
  deleteHistoryProgress: handler((db, wikidataId) => history.resetProgress(db, wikidataId), '重置学习进度失败'),
  getHistoryRecent: handler((db, { limit = 500, ...options } = {}) => history.getRecent(db, { ...options, limit }, today())),

  // Competition events
  getWordsRandom: handler((db, limit = 20, mixed = false) => stats.getRandomWords(db, checkLimit(limit, 300), mixed === true || mixed === 'true')),
  getCardsShuffle: handler(async () => stats.shuffledDeck()),

  // Dashboard
  getAnalyticsTrend: handler((db, days = 30, module) => stats.trend(db, checkLimit(days, 365), module)),
  getAnalyticsSummary: handler((db, days = 30) => stats.summary(db, checkLimit(days, 365))),
  getAnalyticsWeakest: handler((db, limit = 10, module) => stats.weakest(db, checkLimit(limit, 100), module)),
  getAnalyticsBests: handler(db => stats.bests(db)),

  // Daily challenge, streak and achievements (updated when a training record is saved)
  getDailyChallenge: handler(db => progress.getOrCreateChallenge(db, today())),
  getChallengeHistory: handler(db => progress.challengeHistory(db)),
  getStreak: handler(db => progress.getStreak(db, today())),
  getAchievements: handler(db => progress.listAchievements(db)),

  // Memory palaces and their pictures (stored in the database, see services/palaceImages.js)
  getPalaceList: handler(db => palaceImages.list(db)),
  uploadPalaceImage: handler(async (db, formData) => {
    const file = formData.get('file')
    if (!file || !String(file.type).startsWith('image/')) throw new Error('只能上传图片文件')
    const { compressImage } = await import('./compressImage')
    return palaceImages.add(db, { title: formData.get('title'), originalName: file.name, dataUrl: await compressImage(file) })
  }, '上传失败'),
  deletePalaceImage: handler((db, id) => palaceImages.remove(db, id)),
  palaceImageUrl: (image) => image?.dataUrl ?? null,
  getMemoryPalaces: handler(db => palaces.list(db)),
  getMemoryPalace: handler((db, id) => palaces.get(db, id)),
  createMemoryPalace: handler((db, body) => palaces.create(db, body), '创建宫殿失败'),
  updateMemoryPalace: handler((db, id, body) => palaces.update(db, id, body), '保存宫殿失败'),
  deleteMemoryPalace: handler((db, id) => palaces.remove(db, id), '删除宫殿失败'),
  putMemoryPalaceLoci: handler((db, id, loci) => palaces.replaceLoci(db, id, loci), '保存地点失败'),
  postMemoryPalaceUsage: handler((db, id, usage) => palaces.recordUsage(db, id, usage), '地点桩统计保存失败'),
  resetMemoryPalaceStats: handler((db, id) => palaces.resetStats(db, id), '重置统计失败'),
}

const PLANNED = {}

// The history bank is synced on the desktop and imported on the phone (see docs/mobile-app-design.md §4)
const DESKTOP_ONLY = ['startHistorySync', 'getHistorySyncStatus', 'getProxySettings', 'putProxySettings', 'testProxySettings',
  // Pairing phones is done on the computer
  'getSyncOverview', 'startSyncPairing', 'cancelSyncPairing', 'removeSyncDevice']

export const api = {
  ...Object.fromEntries(Object.entries(PLANNED).flatMap(([milestone, names]) =>
    names.map(name => [name, unsupported(`手机端暂未支持该功能（计划在 ${milestone} 提供）`)]))),
  ...Object.fromEntries(DESKTOP_ONLY.map(name => [name, unsupported('该功能仅在电脑端提供')])),
  ...implemented,
}
