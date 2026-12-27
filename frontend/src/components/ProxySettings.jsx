import { useEffect, useState } from 'react'
import { api } from '../api'

const MODES = [
  { value: 'SYSTEM', label: '跟随系统代理' },
  { value: 'NONE', label: '不使用代理' },
  { value: 'MANUAL', label: '手动设置' },
]

/** Network proxy used by the backend when syncing the history bank from Wikimedia. */
export default function ProxySettings({ defaultOpen = false }) {
  const [toggled, setToggled] = useState(null)
  const open = toggled ?? defaultOpen
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState({ mode: 'SYSTEM', address: '' })
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    if (!open || saved) return
    api.getProxySettings().then(s => {
      if (!s) return
      setSaved(s)
      setForm({ mode: s.mode, address: s.address ?? '' })
    }).catch(() => {})
  }, [open, saved])

  const dirty = saved && (form.mode !== saved.mode || form.address.trim() !== (saved.address ?? ''))
  const body = { mode: form.mode, address: form.address.trim() || null }

  const run = async (kind, action) => {
    setBusy(kind)
    setNotice(null)
    try {
      await action()
    } catch (e) {
      setNotice({ ok: false, text: e.message })
    } finally {
      setBusy('')
    }
  }

  const save = () => run('save', async () => {
    const s = await api.putProxySettings(body)
    setSaved(s)
    setForm({ mode: s.mode, address: s.address ?? '' })
    setNotice({ ok: true, text: '已保存，下次同步立即生效' })
  })

  const test = () => run('test', async () => {
    const r = await api.testProxySettings(body)
    setNotice({ ok: r.ok, text: r.ok ? `${r.message}（${r.latencyMs} ms）` : r.message })
  })

  return (
    <div className="border-t border-gray-700/60 pt-2">
      <button onClick={() => setToggled(!open)} className="text-xs text-gray-400 hover:text-gray-200">
        {open ? '▾' : '▸'} 网络代理{saved && !open ? `：${MODES.find(m => m.value === saved.mode)?.label}` : ''}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <div className="flex gap-2">
            {MODES.map(m => (
              <button key={m.value} onClick={() => setForm(f => ({ ...f, mode: m.value }))}
                className={`flex-1 py-1.5 rounded-lg text-xs ${form.mode === m.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}>
                {m.label}
              </button>
            ))}
          </div>
          {form.mode === 'MANUAL' && (
            <input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
              placeholder="http://127.0.0.1:7890" aria-label="代理地址"
              className="w-full px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-xs focus:outline-none focus:border-cyan-600" />
          )}
          <div className="text-xs text-gray-500">
            {form.mode === 'SYSTEM' && saved && (saved.systemProxy ? `系统代理：${saved.systemProxy}` : '系统当前未设置代理（直连）')}
            {form.mode === 'MANUAL' && '仅支持 HTTP 代理，可填 Clash、v2rayN 等工具的 HTTP/混合端口。'}
            {saved?.envProxy && <div>环境变量 APP_HTTP_PROXY={saved.envProxy}（保存设置后以此处为准）</div>}
          </div>
          <div className="flex items-center justify-end gap-2">
            {notice && <span className={`mr-auto text-xs ${notice.ok ? 'text-emerald-400' : 'text-red-400'}`}>{notice.text}</span>}
            <button onClick={test} disabled={!!busy}
              className="px-3 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 text-xs disabled:opacity-50">
              {busy === 'test' ? '测试中…' : '测试连接'}
            </button>
            <button onClick={save} disabled={!!busy || !dirty}
              className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-xs disabled:opacity-50">
              {busy === 'save' ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
