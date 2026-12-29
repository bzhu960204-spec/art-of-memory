/** Labels of the sections in a backup import report (keys from BackupImportService / api/local/services/backup.js). */
export const BACKUP_SECTIONS = {
  paoCodes: '数字编码 PAO',
  objectCodes: '物品编码',
  cardCodes: '扑克编码',
  words: '词库',
  knowledgeDecks: '知识卡组',
  knowledgeCards: '知识卡片',
  srsCards: '复习进度',
  wrongItems: '错题记录',
  trainRecords: '训练记录',
  dailyChallenges: '每日挑战',
  achievements: '成就',
  streak: '连续训练天数',
  palaceImages: '宫殿图片',
  memoryPalaces: '记忆宫殿',
  historyEvents: '历史事件',
  historyEventFlags: '历史事件标记',
}

export const BACKUP_KINDS = { 'full-backup': '完整备份', 'history-bank': '历史题库', 'palace-pack': '记忆宫殿（含图片）' }
export const BACKUP_SOURCES = { desktop: '电脑端', mobile: '手机' }
