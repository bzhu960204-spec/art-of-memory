import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { BACKUP_KINDS, BACKUP_SECTIONS, BACKUP_SOURCES } from '../constants/backupSections'

/**
 * Imports a backup file in two steps: the file is previewed (what would be added / updated), then merged on
 * confirmation. Used by the desktop dashboard and the phone's import page; the api does the work on either side.
 * `openedFile` ({ name, text }) previews a file handed over from elsewhere, e.g. opened from another app.
 */
export default function BackupImport({ onImported, openedFile }) {
  const input = useRef(null)
  const [file, setFile] = useState(null) // { name, text }
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setError(null)
    if (input.current) input.current.value = ''
  }

  const load = useCallback(async (readFile) => {
    setResult(null)
    setPreview(null)
    setError(null)
    setBusy(true)
    try {
      const loaded = await readFile()
      setFile(loaded)
      setPreview(await api.previewBackupImport(loaded.text))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (openedFile) load(async () => openedFile)
  }, [openedFile, load])

  const choose = (e) => {
    const picked = e.target.files?.[0]
    if (picked) load(async () => ({ name: picked.name, text: await picked.text() }))
  }

  const confirm = async () => {
    setBusy(true)
    try {
      const report = await api.importBackup(file.text)
      setResult(report)
      reset()
      onImported?.(report)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer ${
        busy ? 'bg-gray-800 text-gray-500' : 'bg-cyan-700 hover:bg-cyan-600 text-white'}`}>
        <span aria-hidden="true">📂</span> 选择备份文件
        <input ref={input} type="file" accept=".json,application/json" className="sr-only" onChange={choose} disabled={busy}
          aria-label="选择备份文件" />
      </label>

      {busy && <p className="text-sm text-gray-400 animate-pulse">处理中...</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      {preview && (
        <div className="rounded-lg border border-gray-700 bg-gray-900 p-4 space-y-3">
          <p className="text-sm text-gray-300">
            {file.name}：{BACKUP_SOURCES[preview.source] ?? '未知来源'}的{BACKUP_KINDS[preview.kind] ?? preview.kind}。
            导入会合并到现有数据，不会删除任何内容；导入前会自动保存一份当前数据的快照。
          </p>
          <ReportTable report={preview} />
          <div className="flex gap-2">
            <button onClick={confirm} disabled={busy}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-50">
              确认导入
            </button>
            <button onClick={reset} disabled={busy}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-800 text-gray-300 hover:bg-gray-700">
              取消
            </button>
          </div>
        </div>
      )}

      {result && (
        <div role="status" className="rounded-lg border border-green-800 bg-green-950/40 p-4 space-y-3">
          <p className="text-sm text-green-300">导入完成。{result.snapshot && <>导入前的数据已保存为快照（{result.snapshot}）。</>}</p>
          <ReportTable report={result} />
        </div>
      )}
    </div>
  )
}

function ReportTable({ report }) {
  const rows = Object.entries(report.sections)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-gray-500 text-xs">
            <th className="text-left font-normal py-1">内容</th>
            <th className="text-right font-normal">新增</th>
            <th className="text-right font-normal">更新</th>
            <th className="text-right font-normal">未变</th>
            <th className="text-right font-normal">跳过</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, c]) => (
            <tr key={key} className="border-t border-gray-800">
              <td className="py-1 text-gray-300">{BACKUP_SECTIONS[key] ?? key}</td>
              <td className={`text-right ${c.added ? 'text-green-400' : 'text-gray-600'}`}>{c.added}</td>
              <td className={`text-right ${c.updated ? 'text-cyan-400' : 'text-gray-600'}`}>{c.updated}</td>
              <td className="text-right text-gray-600">{c.unchanged}</td>
              <td className={`text-right ${c.skipped ? 'text-amber-400' : 'text-gray-600'}`}>{c.skipped}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
