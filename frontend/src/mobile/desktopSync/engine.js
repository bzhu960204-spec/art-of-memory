import { applyChanges, collectChanges } from '../../api/local/services/sync'
import { importBackup } from '../../api/local/services/backup'
import { dateTime, now } from '../../api/local/time'
import { findDesktop } from './discovery'
import { syncRequest, SyncHttpError } from './http'
import { getDeviceId, getPairing, savePairing } from './state'
import { phoneName } from './pairingUrl'

/** Clocks further apart than this make "the later edit wins" unreliable; the sync page warns about it. */
export const MAX_CLOCK_SKEW_SECONDS = 120
const LONG_REQUEST = 120_000
const NOT_FOUND = '找不到电脑：请确认电脑上的闪电记忆大师正在运行，并且手机和电脑连在同一个 Wi-Fi；公司电脑的防火墙常会拦截 Wi-Fi，可以改用 USB 数据线连接（需打开 USB 调试）'

const baseOf = (host, port) => `http://${host}:${port}`

/**
 * Pairs with the computer showing `offer` ({ hosts, port, code, desktopId? } from its QR code or typed in); the first
 * sync starts from scratch.
 */
export async function pairWithDesktop(db, offer, { request = syncRequest } = {}) {
  const found = await findDesktop({ hosts: offer.hosts, port: offer.port, desktopId: offer.desktopId }, { request, scan: false })
  if (!found) throw new Error(NOT_FOUND)
  const answer = await request(baseOf(found.host, offer.port), '/api/sync/pair', {
    method: 'POST', body: { code: offer.code, deviceId: await getDeviceId(db), deviceName: phoneName() },
  })
  return savePairing(db, {
    desktopId: answer.desktopId, desktopName: answer.desktopName, token: answer.token, hosts: offer.hosts, port: offer.port,
    lastHost: found.host, desktopSince: null, phoneSince: null, historyBankVersion: null, revoked: false, lastSync: null,
  })
}

/** Items changed by one side of a sync report (content and progress). */
function changedCount(report) {
  const content = Object.values(report?.content ?? {}).reduce((n, c) => n + c.added + c.updated + c.deleted, 0)
  const progress = Object.values(report?.progress ?? {}).reduce((n, c) => n + c.added + c.updated, 0)
  return content + progress
}

/**
 * One two-way sync with the paired computer (docs/mobile-app-design.md §4.7): find it, send this phone's changes
 * (with the pictures it lacks), apply its changes, and download the history question bank when it changed. Returns
 * { toDesktop, toPhone, historyUpdated, skewSeconds }; the outcome is also kept in the pairing's lastSync.
 */
export async function runSync(db, { request = syncRequest, scan = true } = {}) {
  const pairing = await getPairing(db)
  if (!pairing) throw new Error('还没有配对电脑')
  try {
    const found = await findDesktop(pairing, { request, scan })
    if (!found) throw new Error(NOT_FOUND)
    const base = baseOf(found.host, pairing.port)
    const skewSeconds = Math.round((new Date(found.hello.serverTime) - Date.now()) / 1000)
    const status = await request(base, '/api/sync/status', { token: pairing.token })

    // One second of overlap, so an edit in the same second as the watermark still goes next time
    const phoneMark = dateTime(new Date(Date.now() - 1000))
    const phoneImages = (await db.all('SELECT file_name FROM palace_images')).map(r => r.file_name)
    const desktopImages = new Set(status.images)
    const changes = await collectChanges(db, pairing.phoneSince, { withImages: phoneImages.filter(f => !desktopImages.has(f)) })
    const response = await request(base, '/api/sync/exchange', {
      method: 'POST', token: pairing.token, timeout: LONG_REQUEST,
      body: { since: pairing.desktopSince, haveImages: phoneImages, changes },
    })
    const report = await applyChanges(db, response.changes)

    let historyUpdated = false
    const bankVersion = status.historyBankVersion
    if (bankVersion && bankVersion !== pairing.historyBankVersion && !bankVersion.startsWith('0:')) {
      const bank = await request(base, '/api/sync/history-bank', { token: pairing.token, timeout: LONG_REQUEST })
      await importBackup(db, JSON.stringify(bank))
      historyUpdated = true
    }

    const result = { toDesktop: changedCount(response.report), toPhone: changedCount(report), historyUpdated, skewSeconds }
    await savePairing(db, {
      ...pairing, lastHost: found.host, desktopSince: response.watermark, phoneSince: phoneMark,
      historyBankVersion: bankVersion ?? pairing.historyBankVersion, revoked: false,
      lastSync: { time: now(), ok: true, summary: result, error: null, skewSeconds },
    })
    return result
  } catch (e) {
    const revoked = e instanceof SyncHttpError && e.status === 401
    await savePairing(db, {
      ...pairing, revoked: revoked || pairing.revoked,
      lastSync: { ...pairing.lastSync, time: now(), ok: false, error: e.message },
    })
    throw e
  }
}

/** Short text of a sync result, e.g. "电脑 → 手机 3 项，手机 → 电脑 1 项". */
export function describeSync({ toDesktop, toPhone, historyUpdated }) {
  if (toDesktop === 0 && toPhone === 0 && !historyUpdated) return '两边已经一致'
  const parts = []
  if (toPhone > 0) parts.push(`电脑 → 手机 ${toPhone} 项`)
  if (toDesktop > 0) parts.push(`手机 → 电脑 ${toDesktop} 项`)
  if (historyUpdated) parts.push('历史题库已更新')
  return parts.join('，')
}
