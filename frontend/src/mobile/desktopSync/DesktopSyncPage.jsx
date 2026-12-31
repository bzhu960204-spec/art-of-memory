import { useCallback, useEffect, useState } from 'react'
import { getDb } from '../../api/local/db'
import { listSnapshots, restoreSnapshot } from '../../api/local/backupFiles'
import { scanQrCode } from '../../platform/scanner'
import { feedback } from '../../platform/session'
import { loadSettings, saveSettings } from '../settings'
import { describeSync, MAX_CLOCK_SKEW_SECONDS, pairWithDesktop } from './engine'
import { onSyncDone, syncNow } from './autoSync'
import { USB_HOST } from './discovery'
import { parseAddress, parsePairingUrl } from './pairingUrl'
import { takePendingPairing } from './pendingPairing'
import { clearPairing, getPairing } from './state'

const time = (t) => (t ? t.replace('T', ' ').slice(0, 16) : '—')
const button = 'px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50'

/**
 * "我的 → 电脑同步": pairs this phone with the desktop app once (QR code, a pairing link, or address + code), then
 * syncs both ways, automatically when the app opens (docs/mobile-app-design.md §4.7).
 */
export default function DesktopSyncPage() {
  const [pairing, setPairing] = useState(undefined)
  const [autoSync, setAutoSync] = useState(() => loadSettings().autoSync)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const [manual, setManual] = useState({ address: '', code: '' })

  const reload = useCallback(async () => setPairing(await getPairing(await getDb())), [])

  useEffect(() => {
    reload().catch(() => setPairing(null))
    // Automatic syncs that finish while the page is open update it too
    return onSyncDone(() => reload().catch(() => {}))
  }, [reload])

  const run = useCallback(async (kind, action) => {
    setBusy(kind)
    setMessage(null)
    try {
      const text = await action()
      feedback.haptic('success')
      if (text) setMessage({ ok: true, text })
    } catch (e) {
      feedback.haptic('error')
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy('')
      reload().catch(() => {})
    }
  }, [reload])

  const pair = useCallback((offer) => run('pair', async () => {
    const paired = await pairWithDesktop(await getDb(), offer)
    try {
      const result = await syncNow()
      return `已与「${paired.desktopName}」配对并完成第一次同步：${describeSync(result)}`
    } catch (e) {
      return `已与「${paired.desktopName}」配对，但第一次同步失败：${e.message}`
    }
  }), [run])

  const pairWithLink = useCallback((text) => {
    const offer = parsePairingUrl(text)
    if (!offer) {
      setMessage({ ok: false, text: '这不是闪电记忆大师的配对二维码' })
      return
    }
    pair(offer)
  }, [pair])

  // Opened from the pairing QR code scanned with the camera or a chat app
  useEffect(() => takePendingPairing(pairWithLink), [pairWithLink])

  const scan = async () => {
    setMessage(null)
    let text
    try {
      text = await scanQrCode()
    } catch (e) {
      setMessage({ ok: false, text: e.message })
      return
    }
    if (text) pairWithLink(text)
  }

  const pairManually = () => {
    const address = parseAddress(manual.address)
    if (!address) return setMessage({ ok: false, text: '电脑地址格式不对，例如 192.168.1.5 或 192.168.1.5:8080' })
    if (!/^\d{6}$/.test(manual.code.trim())) return setMessage({ ok: false, text: '配对码是电脑上显示的 6 位数字' })
    return pair({ hosts: [address.host], port: address.port, code: manual.code.trim() })
  }

  const syncNowClicked = () => run('sync', async () => `同步完成：${describeSync(await syncNow())}`)

  const toggleAuto = () => {
    const next = !autoSync
    saveSettings({ ...loadSettings(), autoSync: next })
    setAutoSync(next)
  }

  const undoLastSync = async () => {
    const snapshot = (await listSnapshots()).find(s => s.reason === 'before-sync')
    if (!snapshot) return setMessage({ ok: false, text: '没有同步前的快照' })
    if (!window.confirm(`把手机上的数据恢复到 ${time(snapshot.createdTime)} 同步之前？电脑上的数据不受影响。为免下次同步又改回来，自动同步会先关闭。`)) return undefined
    return run('undo', async () => {
      await restoreSnapshot(snapshot.id)
      saveSettings({ ...loadSettings(), autoSync: false })
      setAutoSync(false)
      return '已恢复到同步之前，自动同步已关闭'
    })
  }

  const unpair = () => {
    if (!window.confirm('取消与这台电脑的配对？手机上的数据会保留。')) return
    run('unpair', async () => {
      await clearPairing(await getDb())
      return '已取消配对'
    })
  }

  if (pairing === undefined) return null
  const needsPairing = !pairing || pairing.revoked
  const last = pairing?.lastSync
  const skewed = last?.skewSeconds != null && Math.abs(last.skewSeconds) > MAX_CLOCK_SKEW_SECONDS

  return (
    <div className="px-4 py-4 space-y-6">
      {pairing && (
        <section className="rounded-xl border border-gray-800 bg-gray-900/40 p-4 space-y-3" aria-label="已配对的电脑">
          <div className="flex items-center gap-3">
            <span className="text-2xl" aria-hidden="true">💻</span>
            <div className="flex-1 min-w-0">
              <p className="text-base font-semibold text-gray-100 truncate">{pairing.desktopName}</p>
              <p className="text-xs text-gray-500">
                {pairing.lastHost === USB_HOST ? `通过 USB 数据线连接（端口 ${pairing.port}）` : `${pairing.lastHost}:${pairing.port}`}
              </p>
            </div>
          </div>
          {pairing.revoked && (
            <p className="text-sm text-amber-400">电脑已移除这台手机，请在电脑上重新生成配对码并配对。</p>
          )}
          <p className="text-sm text-gray-400">
            上次同步：{time(last?.time)}
            {last && (last.ok ? `，${describeSync(last.summary)}` : <span className="text-red-400">，失败：{last.error}</span>)}
          </p>
          {skewed && (
            <p className="text-sm text-amber-400">
              手机和电脑的时间相差 {Math.abs(last.skewSeconds)} 秒，可能导致较新的修改被旧的覆盖，请打开两边的「自动设置时间」。
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={syncNowClicked} disabled={Boolean(busy) || pairing.revoked} className={`${button} bg-cyan-700 text-white active:bg-cyan-600`}>
              {busy === 'sync' ? '同步中…' : '🔄 立即同步'}
            </button>
            <button onClick={undoLastSync} disabled={Boolean(busy)} className={`${button} bg-gray-800 text-gray-200 active:bg-gray-700`}>
              ↩ 恢复到上次同步前
            </button>
            <button onClick={unpair} disabled={Boolean(busy)} className={`${button} bg-gray-800 text-red-300 active:bg-gray-700`}>
              取消配对
            </button>
          </div>
          <label className="flex items-center justify-between gap-3 pt-1">
            <span className="text-sm text-gray-300">打开 App 时自动同步</span>
            <input type="checkbox" checked={autoSync} onChange={toggleAuto} className="w-5 h-5 accent-cyan-500" />
          </label>
        </section>
      )}

      {needsPairing && (
        <section className="space-y-4" aria-label="配对电脑">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-gray-200">配对电脑</h2>
            <p className="text-sm text-gray-400">
              在电脑端打开「工具 → 手机同步」，点「生成配对二维码」，再用下面的按钮扫码。也可以直接用手机相机或微信扫码。
              配对一次后，手机和电脑连在同一个 Wi-Fi，或用 USB 数据线连着时，就会自动同步。
            </p>
            <button onClick={scan} disabled={Boolean(busy)} className={`${button} w-full py-3 bg-cyan-700 text-white active:bg-cyan-600`}>
              {busy === 'pair' ? '配对中…' : '📷 扫码配对'}
            </button>
          </div>
          <div className="space-y-2 rounded-xl border border-gray-800 p-4">
            <p className="text-sm text-gray-400">扫不了码时，输入电脑页面上显示的地址和配对码（用 USB 数据线连接时地址填 127.0.0.1:8080）：</p>
            <input value={manual.address} onChange={e => setManual(m => ({ ...m, address: e.target.value }))}
              placeholder="电脑地址，例如 192.168.1.5:8080" inputMode="url" aria-label="电脑地址"
              className="w-full rounded-lg bg-gray-800 px-3 py-2 text-sm text-gray-100 placeholder-gray-500" />
            <input value={manual.code} onChange={e => setManual(m => ({ ...m, code: e.target.value }))}
              placeholder="6 位配对码" inputMode="numeric" maxLength={6} aria-label="配对码"
              className="w-full rounded-lg bg-gray-800 px-3 py-2 text-sm text-gray-100 placeholder-gray-500 tracking-widest" />
            <button onClick={pairManually} disabled={Boolean(busy)} className={`${button} bg-gray-800 text-gray-200 active:bg-gray-700`}>
              配对
            </button>
          </div>
        </section>
      )}

      {message && <p role="status" className={`text-sm ${message.ok ? 'text-green-400' : 'text-red-400'}`}>{message.text}</p>}

      <section className="text-xs text-gray-500 space-y-1">
        <p>同步内容：编码、知识卡片、记忆宫殿（含图片）、复习进度、训练记录和成就；历史题库在电脑上更新后也会下载到手机。</p>
        <p>两边都改过同一项时，以较晚的修改为准；删除也会同步。每次同步前会自动保存快照，可在「导入 / 导出」中查看。</p>
      </section>
    </div>
  )
}
