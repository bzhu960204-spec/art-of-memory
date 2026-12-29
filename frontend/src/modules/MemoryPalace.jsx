import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import LociEditor from '../components/palace/LociEditor'
import RouteReview from '../components/palace/RouteReview'
import PalaceGallery from './PalaceGallery'
import { draftsPayload, errorRate, toDraft, worstLoci } from '../utils/loci'

const TABS = [
  { value: 'loci', label: '📍 地点桩' },
  { value: 'review', label: '🔁 路线复习' },
  { value: 'gallery', label: '🖼️ 图库' },
]

const inputClass = 'bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white focus:border-cyan-500 focus:outline-none'

function PalaceList({ palaces, selectedId, onSelect, onCreate }) {
  const [name, setName] = useState('')
  const create = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    if (await onCreate(name.trim())) setName('')
  }
  return (
    <div className="w-full lg:w-60 shrink-0 space-y-3">
      <div className="space-y-1">
        {palaces.map(p => (
          <button key={p.id} onClick={() => onSelect(p.id)} aria-current={p.id === selectedId ? 'true' : undefined}
            className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
              p.id === selectedId ? 'bg-cyan-900/40 border-cyan-700 text-cyan-200' : 'bg-gray-900 border-gray-800 text-gray-300 hover:border-gray-600'
            }`}>
            <div className="font-medium truncate">🏛️ {p.name}</div>
            <div className="text-xs text-gray-500">{p.lociCount} 个地点</div>
          </button>
        ))}
      </div>
      <form onSubmit={create} className="flex gap-2">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="新宫殿名称" maxLength={100}
          aria-label="新宫殿名称" className={`${inputClass} flex-1 min-w-0 text-sm py-1.5`} />
        <button type="submit" disabled={!name.trim()}
          className="px-3 py-1.5 bg-cyan-700 hover:bg-cyan-600 disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm rounded-lg">新建</button>
      </form>
    </div>
  )
}

function WorstLoci({ loci }) {
  const worst = worstLoci(loci)
  if (worst.length === 0) return null
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <h4 className="text-sm text-amber-300 font-bold mb-2">最常出错的地点</h4>
      <div className="flex flex-wrap gap-2">
        {worst.map(l => (
          <span key={l.id} className="text-sm bg-red-900/20 border border-red-900/50 rounded-lg px-2 py-1 text-red-200">
            第 {l.position + 1} 个 · {l.name}
            <span className="text-red-400 ml-2">{Math.round(errorRate(l) * 100)}%（{l.errorCount}/{l.useCount}）</span>
          </span>
        ))}
      </div>
      <p className="text-xs text-gray-500 mt-2">经常出错的地点可以换一个更有特点的位置，或者加强这一段路线的复习。</p>
    </div>
  )
}

function PalaceEditor({ palaceId, images, onChanged, onDeleted, onDirtyChange }) {
  const [saved, setSaved] = useState(null)
  const [drafts, setDrafts] = useState([])
  const [header, setHeader] = useState({ name: '', note: '' })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  const apply = useCallback((detail) => {
    setSaved(detail)
    setDrafts(detail.loci.map(toDraft))
    setHeader({ name: detail.name, note: detail.note ?? '' })
  }, [])

  useEffect(() => {
    let alive = true
    api.getMemoryPalace(palaceId).then(detail => { if (alive) apply(detail) }).catch(() => {})
    return () => { alive = false }
  }, [palaceId, apply])

  const lociDirty = saved != null && JSON.stringify(draftsPayload(drafts)) !== JSON.stringify(draftsPayload(saved.loci.map(toDraft)))
  const headerDirty = saved != null && (header.name.trim() !== saved.name || (header.note.trim() || null) !== (saved.note ?? null))
  const dirty = lociDirty || headerDirty
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  if (!saved) return <div className="text-cyan-400 animate-pulse p-6">加载中...</div>

  const flash = (text, type = 'ok') => {
    setMessage({ text, type })
    setTimeout(() => setMessage(null), 2500)
  }

  const save = async () => {
    if (!header.name.trim()) return flash('宫殿名称不能为空', 'error')
    if (drafts.some(d => !d.name.trim())) return flash('有地点没有名称', 'error')
    setBusy(true)
    try {
      let detail = saved
      if (headerDirty) detail = await api.updateMemoryPalace(palaceId, { name: header.name.trim(), note: header.note.trim() || null })
      if (lociDirty) detail = await api.putMemoryPalaceLoci(palaceId, draftsPayload(drafts))
      apply({ ...detail, name: header.name.trim(), note: header.note.trim() || null })
      onChanged()
      flash('已保存')
    } catch {
      // The API layer already shows the error
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm(`删除宫殿“${saved.name}”和它的 ${saved.loci.length} 个地点？`)) return
    try {
      await api.deleteMemoryPalace(palaceId)
      onDeleted()
    } catch {
      // shown by the API layer
    }
  }

  const resetStats = async () => {
    if (!window.confirm('清空这个宫殿所有地点的使用和出错统计？')) return
    try {
      await api.resetMemoryPalaceStats(palaceId)
      apply(await api.getMemoryPalace(palaceId))
      flash('统计已清空')
    } catch {
      // shown by the API layer
    }
  }

  return (
    <div className="flex-1 min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2 items-start">
        <input value={header.name} onChange={e => setHeader(h => ({ ...h, name: e.target.value }))} maxLength={100}
          aria-label="宫殿名称" className={`${inputClass} font-bold text-cyan-300 w-48`} />
        <input value={header.note} onChange={e => setHeader(h => ({ ...h, note: e.target.value }))} maxLength={500}
          aria-label="宫殿备注" placeholder="备注（路线说明等，可选）" className={`${inputClass} flex-1 min-w-[12rem] text-sm`} />
        <button onClick={save} disabled={!dirty || busy}
          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg font-medium">
          {busy ? '保存中...' : dirty ? '保存修改' : '已保存'}
        </button>
        {dirty && (
          <button onClick={() => apply(saved)} className="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm">撤销修改</button>
        )}
        <button onClick={resetStats} disabled={dirty} title={dirty ? '先保存或撤销修改' : undefined}
          className="px-3 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-gray-400 rounded-lg text-sm">清空统计</button>
        <button onClick={remove} className="px-3 py-2 bg-gray-800 hover:bg-red-800 text-gray-400 hover:text-white rounded-lg text-sm">删除宫殿</button>
      </div>
      {message && (
        <p role="status" className={`text-sm ${message.type === 'error' ? 'text-red-400' : 'text-green-400'}`}>{message.text}</p>
      )}
      <WorstLoci loci={saved.loci} />
      <LociEditor loci={drafts} images={images} onChange={setDrafts} />
    </div>
  )
}

/** Memory palaces: ordered loci used by the trainers, a route review, and the palace picture gallery. */
export default function MemoryPalace() {
  const [tab, setTab] = usePersistentState('palace.tab', 'loci')
  const [selectedId, setSelectedId] = usePersistentState('palace.selected', null)
  const [palaces, setPalaces] = useState(null)
  const [images, setImages] = useState([])
  const [dirty, setDirty] = useState(false)

  const loadPalaces = useCallback(() =>
    api.getMemoryPalaces().then(setPalaces).catch(() => setPalaces([])), [])

  useEffect(() => { loadPalaces() }, [loadPalaces])
  useEffect(() => {
    if (tab !== 'gallery') api.getPalaceList().then(setImages).catch(() => setImages([]))
  }, [tab])

  const confirmLeave = () => !dirty || window.confirm('有未保存的修改，确定放弃吗？')
  const switchTab = (next) => { if (next !== tab && confirmLeave()) { setDirty(false); setTab(next) } }
  const select = (id) => { if (id !== selectedId && confirmLeave()) { setDirty(false); setSelectedId(id) } }

  const create = async (name) => {
    try {
      const detail = await api.createMemoryPalace({ name })
      await loadPalaces()
      setDirty(false)
      setSelectedId(detail.id)
      return true
    } catch {
      return false
    }
  }

  const current = palaces?.find(p => p.id === selectedId) ? selectedId : palaces?.[0]?.id ?? null

  return (
    <div className="flex flex-col h-full p-6 overflow-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-cyan-400">记忆宫殿</h2>
          <p className="text-xs text-gray-500 mt-1">
            按路线顺序维护地点桩；数字、二进制、扑克、随机词汇、抽象图形训练时可以选择宫殿，结果页会按地点定位错误并统计“坏桩”。
          </p>
        </div>
        <div className="flex gap-2">
          {TABS.map(t => (
            <button key={t.value} onClick={() => switchTab(t.value)}
              className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                tab === t.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
              }`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'gallery' && <div className="flex-1 min-h-0 -m-6"><PalaceGallery /></div>}

      {tab !== 'gallery' && palaces == null && <div className="text-cyan-400 animate-pulse">加载中...</div>}

      {tab === 'review' && palaces != null && <RouteReview palaces={palaces} />}

      {tab === 'loci' && palaces != null && (
        <div className="flex flex-col lg:flex-row gap-6">
          <PalaceList palaces={palaces} selectedId={current} onSelect={select} onCreate={create} />
          {current != null ? (
            <PalaceEditor key={current} palaceId={current} images={images}
              onChanged={loadPalaces} onDirtyChange={setDirty}
              onDeleted={() => { setDirty(false); setSelectedId(null); loadPalaces() }} />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-500 py-16">
              <div className="text-6xl mb-4">🏛️</div>
              <p className="text-lg font-medium">还没有记忆宫殿</p>
              <p className="text-sm mt-1">在左侧输入名称新建一个宫殿，然后沿着路线按顺序添加地点。</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
