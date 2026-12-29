import { useEffect, useState } from 'react'
import { api } from '../../api'
import { formatEventDate, topicNames } from '../../utils/history'

const PAGE_SIZE = 20
const FILTERS = [
  { value: 'ALL', label: '全部' },
  { value: 'LEARNED', label: '已学' },
  { value: 'DUE', label: '到期' },
  { value: 'UNIMPORTANT', label: '不重要' },
  { value: 'WRONG', label: '数据有误' },
]
const STATUSES = [
  { value: 'ACTIVE', label: '正常' },
  { value: 'UNIMPORTANT', label: '不重要' },
  { value: 'WRONG', label: '数据有误' },
]

function Tabs({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(o => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={`px-3 py-1.5 rounded-lg text-sm ${value === o.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function LibraryRow({ item, topics, onChanged }) {
  const { event: e, status, learnedAt, dueDate, knownBefore } = item

  const setStatus = (next) => {
    if (next !== status) api.putHistoryStatus(e.wikidataId, next).then(onChanged).catch(() => {})
  }
  const resetProgress = () => {
    if (window.confirm(`重置“${e.title}”的学习进度？它会重新作为新事件出现。`)) {
      api.deleteHistoryProgress(e.wikidataId).then(onChanged).catch(() => {})
    }
  }

  return (
    <div className={`flex items-center gap-4 px-4 py-3 rounded-lg bg-gray-900 border border-gray-800 ${status !== 'ACTIVE' ? 'opacity-60' : ''}`}>
      <span className="font-mono text-cyan-300 w-36 shrink-0">{formatEventDate(e)}</span>
      <div className="flex-1 min-w-0">
        <div className="text-white">{e.title}</div>
        <div className="text-xs text-gray-500 mt-1">
          {e.category} · {topicNames(e.topics, topics)}
          {learnedAt
            ? ` · 学于 ${learnedAt.slice(0, 10)} · 下次复习 ${dueDate}${knownBefore ? ' · 已熟知' : ''}`
            : ' · 未学'}
        </div>
      </div>
      <span className="flex gap-1 shrink-0" role="group" aria-label={`${e.title} 标记`}>
        {STATUSES.map(s => (
          <button key={s.value} onClick={() => setStatus(s.value)} aria-pressed={status === s.value}
            className={`text-xs px-2 py-1 rounded ${status === s.value ? 'bg-cyan-800 text-cyan-100' : 'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>
            {s.label}
          </button>
        ))}
      </span>
      <button onClick={resetProgress} disabled={!learnedAt} title="清除学习进度，重新作为新事件学习"
        className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-amber-300 disabled:opacity-30 disabled:hover:text-gray-400 shrink-0">
        重置进度
      </button>
    </div>
  )
}

/** Browses the whole question bank to correct flags and learning progress. */
export default function EventLibrary({ topics = [], initialTopic = 'ALL', onClose }) {
  const [filter, setFilter] = useState('ALL')
  const [topic, setTopic] = useState(initialTopic)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    const id = setTimeout(() => {
      api.getHistoryLibrary({ filter, topic, q: query.trim(), page, size: PAGE_SIZE }).then(d => {
        if (cancelled) return
        // A change can shrink the filtered list (e.g. un-flagging on the "不重要" tab): go back to the last page
        if (d.items.length === 0 && page > 0) setPage(Math.max(0, Math.ceil(d.total / PAGE_SIZE) - 1))
        else setData(d)
      }).catch(() => {})
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [filter, topic, query, page, version])

  const reload = () => setVersion(v => v + 1)
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return (
    <div className="flex flex-col items-center h-full p-6 overflow-auto">
      <div className="w-full max-w-4xl">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-cyan-400">事件库</h2>
          <button onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm">返回</button>
        </div>
        <p className="text-xs text-gray-500 mb-4">可以修改事件的标记（标错了改回“正常”即可重新出现），或重置学习进度（例如误点了“已熟知”）。</p>

        <div className="flex flex-wrap gap-3 mb-4">
          <Tabs options={FILTERS} value={filter} onChange={v => { setFilter(v); setPage(0) }} />
          <Tabs options={[{ value: 'ALL', label: '全部主题' }, ...topics.map(t => ({ value: t.key, label: t.name }))]} value={topic}
            onChange={v => { setTopic(v); setPage(0) }} />
          <input aria-label="搜索事件" value={query} placeholder="搜索标题或年份"
            onChange={e => { setQuery(e.target.value); setPage(0) }}
            className="flex-1 min-w-48 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-gray-200 focus:border-cyan-500 focus:outline-none" />
        </div>

        <div className="space-y-2 mb-4">
          {data?.items.map(item => <LibraryRow key={item.event.wikidataId} item={item} topics={topics} onChanged={reload} />)}
          {data && data.items.length === 0 && <p className="text-gray-500 text-center py-8">没有符合条件的事件。</p>}
        </div>

        {data && data.total > 0 && (
          <div className="flex justify-center items-center gap-4 text-sm text-gray-400">
            <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-40">上一页</button>
            <span>第 {page + 1} / {pages} 页 · 共 {data.total} 条</span>
            <button onClick={() => setPage(p => p + 1)} disabled={page + 1 >= pages}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-40">下一页</button>
          </div>
        )}
      </div>
    </div>
  )
}
