import { exportBackupText, getAutoBackupStatus, setAutoBackupStatus } from '../api/local/backupFiles'
import { writeDocumentsFile } from '../platform/autoBackupFiles'
import { now } from '../api/local/time'
import { AUTO_BACKUP_DIR, autoBackupDue, autoBackupFileName, staleAutoBackups } from './autoBackup'
import { loadSettings } from './settings'

let running = false

/** Writes the weekly backup when it is switched on and due (at start and whenever the app goes to the background). */
export async function runAutoBackupIfDue({ force = false } = {}) {
  if (running || !loadSettings().autoBackup) return null
  const status = await getAutoBackupStatus()
  if (!force && !autoBackupDue(status.lastAuto)) return status
  running = true
  try {
    await writeDocumentsFile(AUTO_BACKUP_DIR, autoBackupFileName(), await exportBackupText(), staleAutoBackups)
    const next = { lastAuto: now(), error: null }
    await setAutoBackupStatus(next)
    return next
  } catch (e) {
    const next = { ...status, error: e.message }
    await setAutoBackupStatus(next)
    return next
  } finally {
    running = false
  }
}
