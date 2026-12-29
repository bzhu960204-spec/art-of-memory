const BACKUP_REMIND_DAYS = 7

/** "距上次导出 N 天" hint of the 我的 tab: the data only lives on the phone until it is exported; null = no hint. */
export function backupHint(lastExport, trainRecords, now = new Date()) {
  if (!lastExport) return trainRecords > 0 ? '还没有导出过备份，数据只保存在这台手机上' : null
  const days = Math.floor((now - new Date(lastExport)) / 86400000)
  return days >= BACKUP_REMIND_DAYS ? `距上次导出备份已 ${days} 天` : null
}
