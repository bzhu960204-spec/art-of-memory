import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { getDueSummary, getQuickPracticeItems } from '../api/local/quickPractice'
import { moduleTypeInfo } from '../constants/modules'
import { cardLabel, cardOf } from '../utils/cards'
import { formatEventDate } from '../utils/history'
import { QUICK_LENGTHS as LENGTHS, recordsOf } from '../utils/quickPractice'
import { keepAwake } from '../platform'
import { feedback } from '../platform/session'

const RATINGS = [
  { rating: 1, label: '认识', className: 'bg-green-700 active:bg-green-600' },
  { rating: 2, label: '模糊', className: 'bg-yellow-700 active:bg-yellow-600' },
  { rating: 3, label: '不会', className: 'bg-red-700 active:bg-red-600' },
]
const SWIPE_PX = 60

/** Rating of a swipe on the flipped card: right = 认识, up = 模糊, left = 不会; null for a tap or short move. */
function swipeRating(dx, dy) {
  if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3
  if (dy <= -SWIPE_PX && Math.abs(dy) > Math.abs(dx)) return 2
  return null
}

/** Schedules one rating right away (so leaving mid-session loses nothing), with each module's own api. */
function submitRating(item, rating, responseMs) {
  switch (item.module) {
    case 'PAO': return api.postPaoReview([{ numberString: item.key, rating, responseMs }])
    case 'OBJECT': return api.postObjectReview([{ numberString: item.key, rating, responseMs }])
    case 'CARD_CODE': return api.postCardCodeReview([{ cardKey: item.key, rating, responseMs }])
    case 'KNOWLEDGE': return api.postKnowledgeReviews([{ cardId: Number(item.key), rating }])
    case 'DATES': return api.postHistoryAnswers([{ wikidataId: item.key, outcome: rating === 3 ? 'WRONG' : 'CORRECT' }])
    default: return Promise.resolve()
  }
}

function Front({ item }) {
  if (item.module === 'CARD_CODE') {
    return <span className={cardOf(item.front).red ? 'text-red-400' : 'text-gray-100'}>{cardLabel(item.front)}</span>
  }
  const big = item.module === 'PAO' || item.module === 'OBJECT'
  return <span className={big ? 'text-6xl font-bold text-cyan-300' : 'text-xl leading-relaxed'}>{item.front}</span>
}

function Back({ item }) {
  const text = item.module === 'DATES' ? formatEventDate(item.date) : item.back
  return (
    <div className="space-y-2">
      <div className="text-2xl font-semibold text-amber-300">{text}</div>
      {item.hint && <div className="text-sm text-gray-400 whitespace-pre-line">{item.hint}</div>}
    </div>
  )
}

/** Home tab's "⚡ 快速练习": due reviews of all modules mixed, for a minute or two of spare time. */
export default function QuickPractice() {
  const [summary, setSummary] = useState(null)
  const [length, setLength] = useState(LENGTHS[0])
  const [items, setItems] = useState(null) // null = setup screen
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [results, setResults] = useState([])
  const [deadline, setDeadline] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [shownAt, setShownAt] = useState(0)
  const swipeStart = useRef(null)

  useEffect(() => {
    if (items === null) getDueSummary().then(setSummary).catch(() => setSummary({ total: 0, modules: [] }))
  }, [items])

  // Time is up once a card would be shown after the deadline: the card on screen is still finished
  const timeUp = deadline != null && shownAt >= deadline
  const running = items !== null && index < items.length && !timeUp
  const finished = items !== null && !running

  useEffect(() => {
    if (!running) return undefined
    keepAwake(true)
    return () => keepAwake(false)
  }, [running])

  useEffect(() => {
    if (!deadline || finished) return undefined
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [deadline, finished])

  useEffect(() => {
    if (finished && results.length > 0) {
      recordsOf(results).forEach(record => api.saveRecord(record).catch(() => {}))
    }
  }, [finished, results])

  const start = async () => {
    const list = await getQuickPracticeItems(length.count)
    const startedAt = Date.now()
    setResults([])
    setIndex(0)
    setFlipped(false)
    setDeadline(length.seconds ? startedAt + length.seconds * 1000 : null)
    setNow(startedAt)
    setShownAt(startedAt)
    setItems(list)
  }

  const rate = (rating) => {
    const item = items[index]
    const ratedAt = Date.now()
    const responseMs = ratedAt - shownAt
    feedback.haptic(rating === 3 ? 'error' : 'tap')
    submitRating(item, rating, responseMs).catch(() => {})
    setResults(r => [...r, { module: item.module, rating, responseMs }])
    setFlipped(false)
    setIndex(i => i + 1)
    setNow(ratedAt)
    setShownAt(ratedAt)
  }

  if (items === null) {
    return (
      <div className="px-4 py-5 space-y-5">
        <p className="text-sm text-gray-400">把所有模块今天到期的复习混在一起，最逾期、最难的先出。每张卡片翻面后按记忆程度评分。</p>
        {summary && summary.total === 0 ? (
          <div className="rounded-xl border border-green-800 bg-green-950/40 p-5 text-center text-green-300">今天的复习都完成了 🎉</div>
        ) : (
          <>
            <ul className="rounded-xl border border-gray-800 divide-y divide-gray-800">
              {(summary?.modules ?? []).filter(m => m.due > 0).map(m => (
                <li key={m.module} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span aria-hidden="true">{moduleTypeInfo(m.module).icon}</span>
                  <span className="flex-1 text-gray-300">{moduleTypeInfo(m.module).label}</span>
                  <span className="text-cyan-300 font-semibold">{m.due}</span>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="练习长度">
              {LENGTHS.map(l => (
                <button key={l.id} onClick={() => setLength(l)} aria-pressed={length.id === l.id}
                  className={`py-3 rounded-lg text-sm ${length.id === l.id ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-300'}`}>
                  {l.label}
                </button>
              ))}
            </div>
            <button onClick={start} disabled={!summary}
              className="w-full py-4 rounded-xl text-lg font-semibold bg-cyan-600 active:bg-cyan-500 text-white disabled:opacity-50">
              ⚡ 开始（{summary?.total ?? '–'} 项待复习）
            </button>
          </>
        )}
      </div>
    )
  }

  if (finished) {
    const known = results.filter(r => r.rating === 1).length
    return (
      <div className="px-4 py-8 space-y-6 text-center">
        <h2 className="text-2xl font-bold text-cyan-300">练习完成</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-gray-900 border border-gray-800 p-4">
            <div className="text-3xl font-bold">{results.length}</div>
            <div className="text-xs text-gray-500">复习项目</div>
          </div>
          <div className="rounded-xl bg-gray-900 border border-gray-800 p-4">
            <div className="text-3xl font-bold">{results.length ? Math.round((known / results.length) * 100) : 0}%</div>
            <div className="text-xs text-gray-500">认识</div>
          </div>
        </div>
        {results.length === 0 && <p className="text-sm text-gray-400">没有到期的复习了。</p>}
        <button onClick={() => setItems(null)} className="w-full py-3 rounded-xl bg-gray-800 text-gray-200">返回</button>
      </div>
    )
  }

  const item = items[index]
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null
  return (
    <div className="flex flex-col h-full px-4 py-3">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>{moduleTypeInfo(item.module).icon} {moduleTypeInfo(item.module).label}</span>
        <span>
          {remaining != null ? `⏱ ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} · ` : ''}
          {index + 1} / {items.length}
        </span>
      </div>
      <div
        onPointerDown={e => { swipeStart.current = { x: e.clientX, y: e.clientY } }}
        onPointerUp={e => {
          const start = swipeStart.current
          swipeStart.current = null
          const rating = flipped && start ? swipeRating(e.clientX - start.x, e.clientY - start.y) : null
          if (rating) rate(rating)
        }}
        className="flex-1 my-4 rounded-2xl bg-gray-900 border border-gray-800 touch-none select-none"
        data-testid="quick-card">
        {flipped ? (
          <div className="h-full p-6 flex flex-col items-center justify-center gap-6 text-center">
            <div className="text-5xl"><Front item={item} /></div>
            <Back item={item} />
            <span className="text-xs text-gray-600">右滑 认识 · 上滑 模糊 · 左滑 不会</span>
          </div>
        ) : (
          <button onClick={() => setFlipped(true)} aria-label="显示答案"
            className="w-full h-full p-6 flex flex-col items-center justify-center gap-6 text-center">
            <div className="text-5xl"><Front item={item} /></div>
            <span className="text-sm text-gray-500">点击显示答案</span>
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 pb-2">
        {RATINGS.map(r => (
          <button key={r.rating} onClick={() => rate(r.rating)} disabled={!flipped}
            className={`py-4 rounded-xl text-white font-medium disabled:opacity-30 ${r.className}`}>
            {r.label}
          </button>
        ))}
      </div>
      <button onClick={() => setIndex(items.length)} className="py-2 text-sm text-gray-500">结束练习</button>
    </div>
  )
}
