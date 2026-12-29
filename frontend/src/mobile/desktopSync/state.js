import { getMeta, setMeta } from '../../api/local/db/database'

const PAIRING = 'sync.desktop'
const DEVICE_ID = 'sync.deviceId'

/**
 * The paired computer, kept in the database's app_meta (not touched by snapshot restores):
 * { desktopId, desktopName, token, hosts, port, lastHost, desktopSince, phoneSince, historyBankVersion, revoked,
 *   lastSync: { time, ok, summary, error, skewSeconds } }. Null when no computer is paired.
 */
export async function getPairing(db) {
  const text = await getMeta(db, PAIRING)
  return text ? JSON.parse(text) : null
}

export async function savePairing(db, pairing) {
  await setMeta(db, PAIRING, JSON.stringify(pairing))
  return pairing
}

export async function clearPairing(db) {
  await db.run('DELETE FROM app_meta WHERE key = ?', [PAIRING])
}

/** This phone's id on the computer; stays the same when pairing again, so the computer replaces the old entry. */
export async function getDeviceId(db) {
  const known = await getMeta(db, DEVICE_ID)
  if (known) return known
  const id = crypto.randomUUID()
  await setMeta(db, DEVICE_ID, id)
  return id
}
