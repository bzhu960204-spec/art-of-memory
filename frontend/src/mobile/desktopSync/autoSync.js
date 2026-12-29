import { getDb } from '../../api/local/db'
import { loadSettings } from '../settings'
import { runSync } from './engine'
import { getPairing } from './state'

const MIN_INTERVAL_MS = 5 * 60_000

let running = null
let lastAttempt = 0
const listeners = new Set()

/** Calls `fn({ ok, result, error, automatic })` after every sync; returns an unsubscribe function. */
export function onSyncDone(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Runs one sync unless one is already running (then waits for that one). */
export function syncNow({ automatic = false } = {}) {
  running ??= (async () => {
    lastAttempt = Date.now()
    try {
      const result = await runSync(await getDb())
      listeners.forEach(fn => fn({ ok: true, result, automatic }))
      return result
    } catch (error) {
      listeners.forEach(fn => fn({ ok: false, error, automatic }))
      throw error
    } finally {
      running = null
    }
  })()
  return running
}

/**
 * The automatic sync, when the app starts or comes back to the foreground: only with a paired computer that has not
 * removed this phone, when switched on (default), and at most every few minutes.
 */
export async function autoSyncIfDue() {
  if (!loadSettings().autoSync || running || Date.now() - lastAttempt < MIN_INTERVAL_MS) return
  try {
    const pairing = await getPairing(await getDb())
    if (!pairing || pairing.revoked) return
    await syncNow({ automatic: true })
  } catch {
    // Recorded in the pairing's lastSync and shown on the sync page
  }
}
