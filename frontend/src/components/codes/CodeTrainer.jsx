import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../../api'
import { buildSession } from '../../utils/random'
import { CodeKey } from './CodeKey'
import { useTrainingGuard } from '../../platform/session'

// ─── 状态机 ───────────────────────────────────────────────
const S = {
  LOADING: 'LOADING',
  SHOWING_NUMBER: 'SHOWING_NUMBER',
  SHOWING_ANSWER: 'SHOWING_ANSWER',
  COMPLETE: 'COMPLETE',
}

// ─── 常量 ─────────────────────────────────────────────────
const PROFICIENT_THRESHOLD_MS = 2000   // < 2s 判定为熟练
const SESSION_SIZE = 20                 // 每轮默认题目数

/** Returns the accumulated weight updates and clears them, so they are submitted exactly once. */
function takeAll(pendingRef) {
  const updates = Object.entries(pendingRef.current).map(([key, delta]) => ({ key, delta }))
  pendingRef.current = {}
  return updates
}

// ─── 组件 ─────────────────────────────────────────────────
/** Flash-card trainer of a code system (see constants/codeSystems): weighted sampling + spaced repetition. */
export default function CodeTrainer({ system }) {
  const [allCodes, setAllCodes] = useState([])
  const [dueCount, setDueCount] = useState(0)
  const [queue, setQueue] = useState([])       // 当前训练队列（含重插卡）
  const [queueIdx, setQueueIdx] = useState(0)
  const [state, setState] = useState(S.LOADING)
  useTrainingGuard(state === S.SHOWING_NUMBER || state === S.SHOWING_ANSWER)

  const [startTime, setStartTime] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const rafRef = useRef(null)

  const [results, setResults] = useState([])
  const [sessionStats, setSessionStats] = useState(null)

  // 权重变更记录：key -> delta（累计）
  const pendingWeights = useRef({})

  // ── 加载 ──
  const loadCodes = useCallback(async () => {
    setState(S.LOADING)
    try {
      const [data, dueKeys] = await Promise.all([
        system.load(),
        api.getSrsDue(system.moduleType, SESSION_SIZE).catch(() => []),
      ])
      setAllCodes(data)
      const session = buildSession(data, dueKeys, Math.min(SESSION_SIZE, data.length), Math.random, c => c.key)
      const q = session.cards
      setDueCount(session.dueCount)
      setQueue(q)
      setQueueIdx(0)
      setResults([])
      setSessionStats(null)
      pendingWeights.current = {}
      setState(S.SHOWING_NUMBER)
      const now = performance.now()
      setStartTime(now)
      setElapsed(now)
    } catch (e) {
      console.error('Failed to load codes:', e)
    }
  }, [system])

  useEffect(() => { loadCodes() }, [loadCodes])

  // ── 离开页面（关闭标签页）或切换到其他模块时，保存未提交的权重变更 ──
  useEffect(() => {
    const handleBeforeUnload = () => {
      const weightUpdates = takeAll(pendingWeights)
      if (weightUpdates.length > 0) {
        navigator.sendBeacon(system.weightsUrl,
          new Blob([JSON.stringify(system.weightsPayload(weightUpdates))], { type: 'application/json' }))
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      const weightUpdates = takeAll(pendingWeights)
      if (weightUpdates.length > 0) {
        system.postWeights(weightUpdates).catch(() => {})
      }
    }
  }, [system])

  // ── 计时器 RAF ──
  useEffect(() => {
    if (state === S.SHOWING_NUMBER) {
      rafRef.current = requestAnimationFrame(function tick() {
        setElapsed(performance.now())
        rafRef.current = requestAnimationFrame(tick)
      })
    } else {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [state])

  const currentMs = state === S.SHOWING_NUMBER ? Math.round(elapsed - startTime) : 0
  const isProficientZone = currentMs < PROFICIENT_THRESHOLD_MS

  // ── 通用：进入下一题 / 结束 ──
  const advance = useCallback((newQueue, newIdx, newResults) => {
    const isLast = newIdx >= newQueue.length
    if (isLast) {
      // 计算统计
      const totalMs = newResults.reduce((s, r) => s + r.responseMs, 0)
      const proficient = newResults.filter(r => r.rating === 1).length
      const stats = {
        total: newResults.length,
        proficient,
        rusty: newResults.filter(r => r.rating === 2).length,
        unknown: newResults.filter(r => r.rating === 3).length,
        accuracyRate: proficient / newResults.length,
        avgResponseMs: Math.round(totalMs / newResults.length),
        totalSeconds: Math.round(totalMs / 1000),
      }
      setSessionStats(stats)
      setResults(newResults)
      setState(S.COMPLETE)

      // 批量提交权重变更
      const weightUpdates = takeAll(pendingWeights)
      if (weightUpdates.length > 0) {
        system.postWeights(weightUpdates).catch(console.error)
      }

      // 保存复习记录
      system.postReview(newResults).catch(console.error)
      api.saveRecord({
        moduleType: system.moduleType,
        durationSeconds: stats.totalSeconds,
        accuracyRate: stats.accuracyRate,
        avgResponseMs: stats.avgResponseMs,
        totalItems: stats.total,
      }).catch(console.error)
    } else {
      setQueue(newQueue)
      setQueueIdx(newIdx)
      setResults(newResults)
      setState(S.SHOWING_NUMBER)
      const now = performance.now()
      setStartTime(now)
      setElapsed(now)
    }
  }, [system])

  // ── 评分：熟练（翻牌前直接过，翻牌后也可选）──
  const rateProficient = useCallback(() => {
    if (state !== S.SHOWING_NUMBER && state !== S.SHOWING_ANSWER) return
    const responseMs = Math.round(performance.now() - startTime)
    const card = queue[queueIdx]
    const newResults = [...results, { key: card.key, rating: 1, responseMs }]

    // 熟练：权重 -1（最低 1）
    const prev = pendingWeights.current[card.key] ?? 0
    pendingWeights.current[card.key] = Math.max(-card.weight + 1, prev - 1)

    advance(queue, queueIdx + 1, newResults)
  }, [state, queue, queueIdx, results, startTime, advance])

  // ── 翻牌（查看答案）──
  const flipCard = useCallback(() => {
    if (state !== S.SHOWING_NUMBER) return
    setState(S.SHOWING_ANSWER)
  }, [state])

  // ── 评分：生疏 / 不认识（看过答案后）──
  const rateAfterFlip = useCallback((rating) => {
    if (state !== S.SHOWING_ANSWER) return
    const responseMs = Math.round(performance.now() - startTime)
    const card = queue[queueIdx]
    const newResults = [...results, { key: card.key, rating, responseMs }]
    const newQueue = [...queue]

    if (rating === 2) {
      // 生疏：稍后重现（+4 位置），权重 +1
      const insertAt = Math.min(queueIdx + 4, newQueue.length)
      newQueue.splice(insertAt, 0, { ...card })
      const prev = pendingWeights.current[card.key] ?? 0
      pendingWeights.current[card.key] = prev + 1
    } else if (rating === 3) {
      // 不认识：很快重现（+2 位置），权重 +3
      const insertAt = Math.min(queueIdx + 2, newQueue.length)
      newQueue.splice(insertAt, 0, { ...card })
      const prev = pendingWeights.current[card.key] ?? 0
      pendingWeights.current[card.key] = prev + 3
    }

    advance(newQueue, queueIdx + 1, newResults)
  }, [state, queue, queueIdx, results, startTime, advance])

  // ── 键盘快捷键 ──
  useEffect(() => {
    const handler = (e) => {
      if (state === S.SHOWING_NUMBER) {
        if (e.code === 'Space' || e.key === 'ArrowDown') { e.preventDefault(); flipCard() }
        if (e.key === 'Enter' || e.key === '1') { e.preventDefault(); rateProficient() }
      } else if (state === S.SHOWING_ANSWER) {
        if (e.key === '1' || e.key === 'Enter') { e.preventDefault(); rateProficient() }
        if (e.key === '2') rateAfterFlip(2)
        if (e.key === '3') rateAfterFlip(3)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [state, flipCard, rateProficient, rateAfterFlip])

  // ─────────────── 渲染 ───────────────────────────────────

  if (state === S.LOADING) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-cyan-400 text-xl animate-pulse">加载中...</div>
      </div>
    )
  }

  // ── 完成画面 ──
  if (state === S.COMPLETE && sessionStats) {
    // 每个 key 取本轮最差评分（3>2>1），体现曾经卡住过的词
    const worstRatingMap = {}
    results.forEach(r => {
      const prev = worstRatingMap[r.key]
      if (!prev || r.rating > prev) worstRatingMap[r.key] = r.rating
    })
    const codeMap = Object.fromEntries(allCodes.map(c => [c.key, c]))
    const grouped = [
      { rating: 1, label: '✅ 认识', count: sessionStats.proficient,  border: 'border-green-800',  bg: 'bg-green-900/20',  numColor: 'text-green-400',  items: [] },
      { rating: 2, label: '😅 生疏', count: sessionStats.rusty,     border: 'border-yellow-800', bg: 'bg-yellow-900/20', numColor: 'text-yellow-400', items: [] },
      { rating: 3, label: '❌ 不认识', count: sessionStats.unknown,  border: 'border-red-900',    bg: 'bg-red-900/20',    numColor: 'text-red-400',    items: [] },
    ]
    Object.entries(worstRatingMap).forEach(([ns, rating]) => {
      const code = codeMap[ns]
      if (code) { const g = grouped.find(g => g.rating === rating); if (g) g.items.push(code) }
    })
    const order = new Map(allCodes.map((c, i) => [c.key, i]))
    grouped.forEach(g => g.items.sort((a, b) => order.get(a.key) - order.get(b.key)))

    return (
      <div className="flex flex-col items-center h-full p-6 overflow-y-auto">
        <h2 className="text-3xl font-bold text-cyan-400 mb-1 flex-shrink-0">训练完成!</h2>
        <p className="text-gray-500 text-sm mb-6 flex-shrink-0">权重已自动更新，下次高权重题目将优先出现</p>

        {/* 统计概览 */}
        <div className="grid grid-cols-4 gap-3 mb-8 w-full max-w-lg flex-shrink-0">
          <div className="bg-gray-900 rounded-xl p-4 text-center border border-gray-800">
            <div className="text-3xl font-bold text-green-400">{Math.round(sessionStats.accuracyRate * 100)}%</div>
            <div className="text-gray-400 text-xs mt-1">熟练率</div>
          </div>
          <div className="bg-gray-900 rounded-xl p-4 text-center border border-gray-800">
            <div className="text-3xl font-bold text-green-300">{sessionStats.proficient}</div>
            <div className="text-gray-400 text-xs mt-1">✅ 认识</div>
          </div>
          <div className="bg-gray-900 rounded-xl p-4 text-center border border-gray-800">
            <div className="text-3xl font-bold text-yellow-300">{sessionStats.rusty}</div>
            <div className="text-gray-400 text-xs mt-1">😅 生疏</div>
          </div>
          <div className="bg-gray-900 rounded-xl p-4 text-center border border-gray-800">
            <div className="text-3xl font-bold text-red-400">{sessionStats.unknown}</div>
            <div className="text-gray-400 text-xs mt-1">❌ 不认识</div>
          </div>
        </div>

        {/* 分组复习列表 */}
        <div className="w-full max-w-lg space-y-5 flex-shrink-0">
          {grouped.filter(g => g.items.length > 0).map(g => (
            <div key={g.rating} className={`rounded-2xl border ${g.border} ${g.bg} p-4`}>
              <div className="flex items-center gap-2 mb-3">
                <span className="text-sm font-semibold text-gray-200">{g.label}</span>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full bg-black/30 ${g.numColor}`}>{g.items.length} 个</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {g.items.map(code => (
                  <div key={code.key} className="flex items-center gap-3 bg-black/20 rounded-xl px-3 py-2">
                    <CodeKey system={system} itemKey={code.key} size="list" color={g.numColor} className="w-10 flex-shrink-0" />
                    <div className="min-w-0">
                      <div className="text-white font-medium text-sm truncate">{code.name}</div>
                      {code.hint && <div className="text-gray-500 text-xs truncate">{code.hint}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <button
          onClick={loadCodes}
          className="mt-8 mb-4 px-8 py-3 bg-cyan-700 hover:bg-cyan-600 rounded-lg text-white font-medium transition-colors flex-shrink-0"
        >
          再来一轮
        </button>
      </div>
    )
  }

  const card = queue[queueIdx]
  if (!card) return null

  const totalInQueue = queue.length
  const timerColor = isProficientZone
    ? 'text-green-400'
    : currentMs < 4000 ? 'text-yellow-400' : 'text-red-400'

  // ── 显示数字 ──
  if (state === S.SHOWING_NUMBER) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 select-none">
        {/* 进度条 */}
        <div className="w-full max-w-md mb-8">
          <div className="flex justify-between text-sm text-gray-400 mb-2">
            <span>进度: {queueIdx + 1} / {totalInQueue}{dueCount > 0 && <span className="ml-2 text-orange-400">· 含 {dueCount} 张到期复习</span>}</span>
            <span className={`font-mono font-bold ${timerColor}`}>
              {(currentMs / 1000).toFixed(1)}s
              {isProficientZone && <span className="text-xs ml-1 opacity-60">← 熟练区</span>}
            </span>
          </div>
          <div className="w-full bg-gray-800 rounded-full h-2">
            <div
              className="bg-cyan-500 h-2 rounded-full transition-all duration-300"
              style={{ width: `${Math.min((queueIdx / Math.max(totalInQueue - 1, 1)) * 100, 100)}%` }}
            />
          </div>
          {/* 计时颜色条 */}
          <div className="w-full bg-gray-800 rounded-full h-1 mt-1 overflow-hidden">
            <div
              className={`h-1 rounded-full transition-all ${isProficientZone ? 'bg-green-500' : 'bg-red-500'}`}
              style={{ width: `${Math.min((currentMs / PROFICIENT_THRESHOLD_MS) * 100, 100)}%` }}
            />
          </div>
        </div>

        {/* 卡片 */}
        <div className="w-72 h-44 bg-gray-900 border-2 border-cyan-700 rounded-2xl flex items-center justify-center mb-10 shadow-2xl">
          <CodeKey system={system} itemKey={card.key} size="hero" />
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-4">
          <button
            onClick={rateProficient}
            className="px-8 py-3 bg-green-700 hover:bg-green-600 text-white font-semibold rounded-xl transition-colors shadow-lg"
            title="Enter / 1"
          >
            ✓ 熟练
          </button>
          <button
            onClick={flipCard}
            className="px-8 py-3 bg-gray-700 hover:bg-gray-600 text-gray-200 font-semibold rounded-xl transition-colors shadow-lg"
            title="Space"
          >
            查看答案
          </button>
        </div>

        <p className="text-xs text-gray-600 mt-5">
          Enter / 1 → 熟练 &nbsp;·&nbsp; Space → 查看答案
        </p>
      </div>
    )
  }

  // ── 显示答案 ──
  const responseMs = Math.round(performance.now() - startTime)
  const wasSlower = responseMs >= PROFICIENT_THRESHOLD_MS

  return (
    <div className="flex flex-col items-center justify-center h-full p-8 select-none">
      {/* 进度条 */}
      <div className="w-full max-w-md mb-8">
        <div className="flex justify-between text-sm text-gray-400 mb-2">
          <span>进度: {queueIdx + 1} / {totalInQueue}{dueCount > 0 && <span className="ml-2 text-orange-400">· 含 {dueCount} 张到期复习</span>}</span>
          <span className={`font-mono font-bold ${wasSlower ? 'text-red-400' : 'text-green-400'}`}>
            {(responseMs / 1000).toFixed(1)}s
          </span>
        </div>
        <div className="w-full bg-gray-800 rounded-full h-2">
          <div
            className="bg-cyan-500 h-2 rounded-full"
            style={{ width: `${Math.min((queueIdx / Math.max(totalInQueue - 1, 1)) * 100, 100)}%` }}
          />
        </div>
      </div>

      {/* 答案卡片 */}
      <div className="w-72 bg-gray-900 border-2 border-cyan-500 rounded-2xl p-6 mb-8 text-center shadow-2xl">
        <CodeKey system={system} itemKey={card.key} size="answer" className="mb-3" />
        <div className="text-4xl font-bold text-white mb-3">{card.name}</div>
        {card.hint && (
          <div className="text-sm text-gray-400 bg-gray-800 rounded-lg px-3 py-2 leading-relaxed">
            {card.hint}
          </div>
        )}
      </div>

      {/* 评分按钮 */}
      <div className="flex gap-4">
        <button
          onClick={rateProficient}
          className="flex flex-col items-center px-7 py-3 bg-green-700/80 hover:bg-green-600 text-white rounded-xl transition-colors shadow-lg"
          title="1"
        >
          <span className="text-xl">✅</span>
          <span className="font-semibold text-sm mt-1">认识</span>
          <span className="text-xs text-green-300 opacity-70 mt-0.5">权重 -1</span>
        </button>
        <button
          onClick={() => rateAfterFlip(2)}
          className="flex flex-col items-center px-7 py-3 bg-yellow-700/80 hover:bg-yellow-600 text-white rounded-xl transition-colors shadow-lg"
          title="2"
        >
          <span className="text-xl">😅</span>
          <span className="font-semibold text-sm mt-1">生疏</span>
          <span className="text-xs text-yellow-300 opacity-70 mt-0.5">稍后重现</span>
        </button>
        <button
          onClick={() => rateAfterFlip(3)}
          className="flex flex-col items-center px-7 py-3 bg-red-800/80 hover:bg-red-700 text-white rounded-xl transition-colors shadow-lg"
          title="3"
        >
          <span className="text-xl">❌</span>
          <span className="font-semibold text-sm mt-1">不认识</span>
          <span className="text-xs text-red-300 opacity-70 mt-0.5">马上重现+加权</span>
        </button>
      </div>

      <p className="text-xs text-gray-600 mt-5">1 → 认识 &nbsp;·&nbsp; 2 → 生疏 &nbsp;·&nbsp; 3 → 不认识</p>
    </div>
  )
}
