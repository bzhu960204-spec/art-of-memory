import { useState, useEffect, useCallback } from 'react'
import { CodeKey } from './CodeKey'

/** Editable table of a code system (see constants/codeSystems) with JSON import / export. */
export default function CodeCrud({ system }) {
  const [codes, setCodes] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingKey, setEditingKey] = useState(null)
  const [editForm, setEditForm] = useState({ name: '', hint: '' })
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [importing, setImporting] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [importText, setImportText] = useState('')
  const [copied, setCopied] = useState(false)

  const loadCodes = useCallback(async () => {
    setLoading(true)
    try {
      const data = await system.load()
      setCodes(data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [system])

  useEffect(() => { loadCodes() }, [loadCodes])

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 2500)
  }

  const startEdit = (code) => {
    setEditingKey(code.key)
    setEditForm({ name: code.name, hint: code.hint || '' })
  }

  const cancelEdit = () => {
    setEditingKey(null)
    setEditForm({ name: '', hint: '' })
  }

  const saveEdit = async (key) => {
    if (!editForm.name.trim()) return
    setSaving(true)
    try {
      const updated = await system.update(key, {
        name: editForm.name.trim(),
        hint: editForm.hint.trim(),
      })
      setCodes(prev => prev.map(c => c.key === key ? updated : c))
      setEditingKey(null)
      showToast(`${key} 已保存`)
    } catch {
      showToast('保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  // ── 导出当前配置为 JSON 模板 ──
  const handleExport = () => {
    const data = codes.map(system.exportItem)
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = system.exportFile
    a.click()
    URL.revokeObjectURL(url)
  }

  // ── 导入 JSON ──
  const openImportModal = () => {
    setImportText('')
    setCopied(false)
    setShowImportModal(true)
  }

  const copyTemplate = () => {
    navigator.clipboard.writeText(system.importTemplate).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  const handleImportConfirm = async () => {
    if (!importText.trim()) return
    setImporting(true)
    try {
      const items = system.parseImport(importText.trim())
      if (items.length === 0) { showToast('JSON 中未找到有效编码', 'error'); return }
      await system.postImport(items)
      await loadCodes()
      setShowImportModal(false)
      showToast(`成功导入 ${items.length} 条编码`)
    } catch (err) {
      showToast(err.message?.includes('JSON') ? 'JSON 格式错误，请检查内容' : '导入失败', 'error')
    } finally {
      setImporting(false)
    }
  }

  const weightColor = (w) => {
    if (w >= 7) return 'text-red-400 bg-red-900/30'
    if (w >= 4) return 'text-yellow-400 bg-yellow-900/30'
    return 'text-green-400 bg-green-900/30'
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-cyan-400 text-xl animate-pulse">加载中...</div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full p-6 overflow-hidden">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-2 rounded-lg text-sm font-medium shadow-lg ${
          toast.type === 'error' ? 'bg-red-800 text-red-100' : 'bg-green-800 text-green-100'
        }`}>
          {toast.msg}
        </div>
      )}

      {/* Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-2xl mx-4 flex flex-col gap-4 p-6">
            <h3 className="text-lg font-bold text-cyan-400">导入 JSON 编码</h3>

            {/* Template */}
            <div className="bg-gray-950 border border-gray-800 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-gray-400 font-medium">导入模板（可直接复制修改）</span>
                <button
                  onClick={copyTemplate}
                  className="px-3 py-1 bg-gray-700 hover:bg-gray-600 text-xs text-gray-300 rounded-lg transition-colors"
                >
                  {copied ? '已复制 ✓' : '复制模板'}
                </button>
              </div>
              <pre className="text-xs text-cyan-500 overflow-x-auto whitespace-pre-wrap">{system.importTemplate}</pre>
              <p className="mt-2 text-xs text-gray-500">
                也支持简写格式：<code className="text-cyan-600">{system.importShorthand}</code>
              </p>
            </div>

            {/* Paste area */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">粘贴你的 JSON（将覆盖对应{system.keyLabel}的数据）</label>
              <textarea
                autoFocus
                className="w-full h-48 bg-gray-950 border border-gray-700 focus:border-cyan-600 rounded-xl p-3 text-sm text-white font-mono resize-none outline-none transition-colors"
                placeholder="在此粘贴 JSON..."
                value={importText}
                onChange={e => setImportText(e.target.value)}
              />
            </div>

            {/* Actions */}
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowImportModal(false)}
                className="px-5 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded-lg transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleImportConfirm}
                disabled={importing || !importText.trim()}
                className="px-5 py-2 bg-cyan-700 hover:bg-cyan-600 disabled:opacity-50 text-white text-sm rounded-lg transition-colors"
              >
                {importing ? '导入中...' : '确认导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-shrink-0">
        <div>
          <h2 className="text-xl font-bold text-cyan-400">{system.title}配置</h2>
          <p className="text-xs text-gray-500 mt-1">点击任意行编辑 · 可导入 JSON 批量替换</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExport}
            className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded-lg transition-colors"
          >
            导出 JSON
          </button>
          <button
            onClick={openImportModal}
            className="px-4 py-2 bg-cyan-700 hover:bg-cyan-600 text-white text-sm rounded-lg transition-colors"
          >
            导入 JSON
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto rounded-xl border border-gray-800">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-gray-900 z-10">
            <tr className="text-gray-400 text-left">
              <th className="px-4 py-3 w-16 font-medium">{system.keyLabel}</th>
              <th className="px-4 py-3 font-medium">{system.nameLabel}</th>
              <th className="px-4 py-3 font-medium text-gray-500">联想提示</th>
              <th className="px-4 py-3 w-20 font-medium text-center">权重</th>
              <th className="px-4 py-3 w-20 font-medium text-center">操作</th>
            </tr>
          </thead>
          <tbody>
            {codes.map((code, idx) => (
              <tr
                key={code.key}
                className={`border-t border-gray-800 transition-colors ${
                  editingKey === code.key
                    ? 'bg-cyan-900/20'
                    : idx % 2 === 0 ? 'bg-gray-950 hover:bg-gray-900' : 'bg-gray-900/50 hover:bg-gray-900'
                }`}
              >
                <td className="px-4 py-2">
                  <CodeKey system={system} itemKey={code.key} color="text-cyan-400" />
                </td>

                {editingKey === code.key ? (
                  <>
                    <td className="px-4 py-2">
                      <input
                        autoFocus
                        className="w-full bg-gray-800 border border-cyan-600 rounded px-2 py-1 text-white text-sm outline-none"
                        value={editForm.name}
                        onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                        onKeyDown={e => {
                          if (e.key === 'Enter') saveEdit(code.key)
                          if (e.key === 'Escape') cancelEdit()
                        }}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        className="w-full bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-300 text-sm outline-none"
                        value={editForm.hint}
                        placeholder="联想提示（选填）"
                        onChange={e => setEditForm(f => ({ ...f, hint: e.target.value }))}
                        onKeyDown={e => {
                          if (e.key === 'Enter') saveEdit(code.key)
                          if (e.key === 'Escape') cancelEdit()
                        }}
                      />
                    </td>
                    <td className="px-4 py-2 text-center">
                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${weightColor(code.weight)}`}>
                        {code.weight}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-center">
                      <div className="flex gap-1 justify-center">
                        <button
                          onClick={() => saveEdit(code.key)}
                          disabled={saving}
                          className="px-2 py-1 bg-cyan-700 hover:bg-cyan-600 text-white text-xs rounded transition-colors"
                        >
                          保存
                        </button>
                        <button
                          onClick={cancelEdit}
                          className="px-2 py-1 bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs rounded transition-colors"
                        >
                          取消
                        </button>
                      </div>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="px-4 py-2">
                      <span className="text-white font-medium">{code.name}</span>
                    </td>
                    <td className="px-4 py-2">
                      <span className="text-gray-500 text-xs">{code.hint || '—'}</span>
                    </td>
                    <td className="px-4 py-2 text-center">
                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${weightColor(code.weight)}`}>
                        {code.weight}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-center">
                      <button
                        onClick={() => startEdit(code)}
                        className="px-3 py-1 bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs rounded transition-colors"
                      >
                        编辑
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}