/**
 * Weekly automatic backup to the phone's public Documents/ArtOfMemory folder (survives uninstalling the app).
 * The decisions are pure so they can be tested; the writing lives in platform/autoBackupFiles.js.
 */
export const AUTO_BACKUP_DAYS = 7
export const KEEP_AUTO_BACKUPS = 4
export const AUTO_BACKUP_DIR = 'ArtOfMemory'
const FILE = /^art-of-memory-auto-(\d{8})\.json$/

/** Whether a backup is due: never made, or `AUTO_BACKUP_DAYS` days or more ago. */
export function autoBackupDue(lastAuto, now = new Date()) {
  if (!lastAuto) return true
  return now - new Date(lastAuto) >= AUTO_BACKUP_DAYS * 86400000
}

export function autoBackupFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `art-of-memory-auto-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json`
}

/** Automatic backups to delete so that only the newest `keep` remain; other files are never touched. */
export function staleAutoBackups(fileNames, keep = KEEP_AUTO_BACKUPS) {
  return fileNames.filter(name => FILE.test(name)).sort().reverse().slice(keep)
}
