import { getDb } from './db'
import { getMeta, setMeta } from './db/database'
import { now } from './time'
import * as backup from './services/backup'

const LAST_EXPORT = 'backup.lastExport'

/** Mobile-only backup actions of the import page (not part of the api shared with the desktop). */
export async function exportBackupText() {
  const db = await getDb()
  const text = JSON.stringify(await backup.exportBackup(db))
  await setMeta(db, LAST_EXPORT, now())
  return text
}

/** When the last full backup was exported from this phone ('YYYY-MM-DDTHH:mm:ss'), or null. */
export async function getLastExport() {
  return getMeta(await getDb(), LAST_EXPORT)
}

const AUTO_STATUS = 'backup.autoStatus'

/** { lastAuto, error } of the weekly automatic backup ({} before the first one). */
export async function getAutoBackupStatus() {
  return JSON.parse(await getMeta(await getDb(), AUTO_STATUS) ?? '{}')
}

export async function setAutoBackupStatus(status) {
  await setMeta(await getDb(), AUTO_STATUS, JSON.stringify(status))
}

/** Memory palaces with their pictures, for the desktop app or another phone. */
export async function exportPalacePackText() {
  return JSON.stringify(await backup.exportPalacePack(await getDb()))
}

export async function listSnapshots() {
  return backup.listSnapshots(await getDb())
}

export async function restoreSnapshot(id) {
  return backup.restoreSnapshot(await getDb(), id)
}
