import { useCallback, useEffect, useState } from 'react'
import BackupImport from '../components/BackupImport'
import { exportBackupText, exportPalacePackText, listSnapshots, restoreSnapshot } from '../api/local/backupFiles'
import { shareTextFile } from '../platform'
import { feedback } from '../platform/session'
import { takePendingImport } from './pendingImport'

const compactDate = () => new Date().toISOString().slice(0, 10).replace(/-/g, '')
const sizeLabel = (chars) => (chars > 1024 * 1024 ? `${(chars / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(chars / 1024)} KB`)
// Snapshot reasons (services/backup.js saveSnapshot) → what they were taken before
const REASONS = { 'before-import': '导入', 'before-sync': '同步' }

/** "我的 → 导入 / 导出": moves data between the phone and the desktop app (docs/mobile-app-design.md §4). */
export default function BackupCenter() {
  const [snapshots, setSnapshots] = useState([])
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  const [openedFile, setOpenedFile] = useState(null)

  const loadSnapshots = useCallback(() => {
    listSnapshots().then(setSnapshots).catch(() => setSnapshots([]))
  }, [])

  useEffect(loadSnapshots, [loadSnapshots])
  // A file opened with the app from WeChat, a file manager, ...
  useEffect(() => takePendingImport(setOpenedFile), [])

  const run = async (action, done) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      feedback.haptic('success')
      setMessage({ ok: true, text: done })
    } catch (e) {
      feedback.haptic('error')
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy(false)
      loadSnapshots()
    }
  }

  const exportAll = () => run(async () => {
    await shareTextFile(`art-of-memory-backup-${compactDate()}.json`, await exportBackupText(), '导出完整备份')
  }, '备份文件已生成')

  const exportPalaces = () => run(async () => {
    await shareTextFile(`art-of-memory-palaces-${compactDate()}.json`, await exportPalacePackText(), '导出记忆宫殿')
  }, '记忆宫殿文件已生成')

  const restore = (snapshot) => {
    const when = REASONS[snapshot.reason] ?? '导入'
    if (!window.confirm(`把手机上的数据恢复到 ${snapshot.createdTime.replace('T', ' ')} ${when}之前的状态？之后的改动会丢失。`)) return
    run(() => restoreSnapshot(snapshot.id), `已恢复到${when}之前的数据`)
  }

  return (
    <div className="px-4 py-4 space-y-6">
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-gray-200">从电脑导入</h2>
        <p className="text-sm text-gray-400">
          在电脑端「训练仪表盘」点「⬇ 导出数据」（包含训练数据、编码、知识卡片和历史题库）；只想更新题库时点「⬇ 导出历史题库」；
          记忆宫殿的地点图片用「⬇ 导出记忆宫殿」单独导出。
          把文件发到手机后在这里选择，先预览再确认，导入只会合并、不会删除数据。
        </p>
        <BackupImport onImported={loadSnapshots} openedFile={openedFile} />
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-gray-200">导出到电脑或其他手机</h2>
        <p className="text-sm text-gray-400">
          生成备份文件，可以保存到「文件」、发到微信或网盘；在电脑端「⬆ 导入数据」中导入。完整备份不含图片，
          带图片的记忆宫殿请另外导出。
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportAll} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-800 text-gray-200 active:bg-gray-700 disabled:opacity-50">
            📤 导出完整备份
          </button>
          <button onClick={exportPalaces} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-800 text-gray-200 active:bg-gray-700 disabled:opacity-50">
            🏛️ 导出记忆宫殿（含图片）
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-gray-200">导入 / 同步前快照</h2>
        <p className="text-sm text-gray-400">每次导入、与电脑同步之前自动保存当前数据（各保留最近 3 份），出错时可以恢复。</p>
        {snapshots.length === 0 ? (
          <p className="text-sm text-gray-600">还没有快照</p>
        ) : (
          <ul className="rounded-xl border border-gray-800 divide-y divide-gray-800">
            {snapshots.map(s => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="flex-1 text-gray-300">{s.createdTime.replace('T', ' ')}</span>
                <span className="text-xs text-gray-500">{REASONS[s.reason] ?? '导入'}前 · {sizeLabel(s.size)}</span>
                <button onClick={() => restore(s)} disabled={busy} className="text-cyan-400 disabled:opacity-50">恢复</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {message && (
        <p role="status" className={`text-sm ${message.ok ? 'text-green-400' : 'text-red-400'}`}>{message.text}</p>
      )}
    </div>
  )
}
