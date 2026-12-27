import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES } from '../hooks/useTrainingSession'
import { OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import ProxySettings from '../components/ProxySettings'
import { shuffle } from '../utils/random'
import { formatEventDate, maskYears, parseMonthDayInput, parseYearInput } from '../utils/history'

const SCOPES = [
  { value: 'ALL', label: '全部' },
  { value: 'CHINA', label: '中国史' },
  { value: 'WORLD', label: '世界史' },
]
const FLAG_LABELS = { UNIMPORTANT: '已标记为不重要', WRONG: '已标记为数据有误' }

function SyncPanel({ stats, sync, onSync }) {
  const running = sync?.running
  const empty = stats && stats.active === 0
  const networkTrouble = !running && (!!sync?.error || sync?.failedRequests > 0)
  return (
    <div className={`rounded-xl p-4 border text-sm space-y-2 ${empty ? 'bg-amber-900/20 border-amber-800' : 'bg-gray-800/60 border-gray-700'}`}>
      {stats && !empty && (
        <div className="text-gray-300">
          题库 <b className="text-white">{stats.active}</b> 条 · 中国史 {stats.china} · 世界史 {stats.active - stats.china}
          <span className="text-gray-500"> · 已学 {stats.learned} · 今日待复习 {stats.due}</span>
        </div>
      )}
      {empty && !running && <div className="text-amber-300">题库为空：请先从维基数据同步重要历史事件（需要联网，约需几分钟）。</div>}
      {running ? (
        <div className="text-cyan-300 animate-pulse">
          正在同步：{sync.phase} {sync.total > 0 ? `${sync.done}/${sync.total}` : ''}
          {sync.failedRequests > 0 && <span className="text-amber-400">（{sync.failedRequests} 个请求失败）</span>}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-gray-500">
            {sync?.error && <span className="text-red-400">上次同步失败：{sync.error}</span>}
            {!sync?.error && sync?.eventCount != null && `上次同步：${sync.eventCount} 条（新增 ${sync.added}${sync.removed ? `，移除 ${sync.removed}` : ''}）${sync.failedRequests ? `，${sync.failedRequests} 个请求失败` : ''}`}
            {networkTrouble && <span className="text-amber-400">。无法访问维基数据时，可在下方设置网络代理。</span>}
          </span>
          <button onClick={onSync} className="shrink-0 px-3 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 text-xs">
            {empty ? '同步题库' : '重新同步'}
          </button>
        </div>
      )}
      <ProxySettings defaultOpen={networkTrouble} />
      <div className="text-xs text-gray-500">数据来源：Wikidata（CC0）、维基百科“历史上的今天”（CC BY-SA）。按条目语言版本数筛选重要事件。</div>
    </div>
  )
}

function FlagButtons({ id, flag, onFlag }) {
  if (flag) return <span className="text-xs text-gray-500 shrink-0">{FLAG_LABELS[flag]}</span>
  return (
    <span className="flex gap-1 shrink-0">
      <button onClick={() => onFlag(id, 'UNIMPORTANT')} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-gray-200">不重要</button>
      <button onClick={() => onFlag(id, 'WRONG')} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-gray-200">数据有误</button>
    </span>
  )
}

export default function DatesTrainer() {
  const [config, setConfig] = usePersistentState('dates.v2.config', { scope: 'ALL', category: '', count: 10, memorizeTime: 120, exactDay: false })
  const [stats, setStats] = useState(null)
  const [sync, setSync] = useState(null)
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState('LEARN')
  const [events, setEvents] = useState([])
  const [order, setOrder] = useState([])
  const [known, setKnown] = useState(() => new Set())
  const [answers, setAnswers] = useState({})
  const [flags, setFlags] = useState({})
  const session = useTrainingSession({ moduleType: 'DATES' })

  const loadStats = useCallback(() => {
    api.getHistoryStats().then(setStats).catch(() => {})
  }, [])

  useEffect(() => {
    loadStats()
    api.getHistorySyncStatus().then(setSync).catch(() => {})
  }, [loadStats])

  useEffect(() => {
    if (!sync?.running) return
    const id = setInterval(() => {
      api.getHistorySyncStatus().then(s => {
        setSync(s)
        if (!s.running) loadStats()
      }).catch(() => {})
    }, 2000)
    return () => clearInterval(id)
  }, [sync?.running, loadStats])

  const startSync = () => api.startHistorySync().then(setSync).catch(() => {})

  const begin = (list, mode) => {
    setKind(mode)
    setEvents(list)
    setOrder(shuffle(list))
    setKnown(new Set())
    setAnswers({})
    setFlags({})
    setMessage('')
    // Review has no memorize phase: the events were learned before
    session.start({ memorizeSeconds: mode === 'REVIEW' ? 0 : config.memorizeTime })
  }

  const startLearning = async () => {
    try {
      const round = await api.getHistoryRound(config)
      if (round.events.length === 0) {
        setMessage('没有符合条件的事件，请调整范围、分类或难度。')
        return
      }
      begin(round.events, 'LEARN')
      if (round.includesLearned) setMessage('符合条件的新事件不足，本轮包含已学过的事件。')
    } catch {
      // api layer already shows the error
    }
  }

  const startReview = async () => {
    try {
      const due = await api.getHistoryDue(Math.max(config.count, 20))
      if (due.length === 0) {
        setMessage('今天没有需要复习的事件。')
        loadStats()
        return
      }
      begin(due, 'REVIEW')
    } catch {
      // api layer already shows the error
    }
  }

  const toggleKnown = (id) => setKnown(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const setAnswer = (id, field, value) => setAnswers(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))

  const recallEvents = order.filter(e => !known.has(e.wikidataId))
  const needDay = config.exactDay && kind === 'LEARN'

  const submit = () => {
    const comparison = recallEvents.map(e => {
      const answer = answers[e.wikidataId] ?? {}
      const yearOk = parseYearInput(answer.year) === e.year
      const md = parseMonthDayInput(answer.md)
      const dayOk = !needDay || (md != null && md.month === e.month && md.day === e.day)
      return { event: e, answer, isCorrect: yearOk && dayOk }
    })
    const correct = comparison.filter(c => c.isCorrect).length
    const knownEvents = events.filter(e => known.has(e.wikidataId))

    api.postHistoryAnswers([
      ...comparison.map(c => ({ wikidataId: c.event.wikidataId, outcome: c.isCorrect ? 'CORRECT' : 'WRONG' })),
      ...knownEvents.map(e => ({ wikidataId: e.wikidataId, outcome: 'KNOWN' })),
    ]).catch(() => {})

    session.finish({
      accuracyRate: comparison.length > 0 ? correct / comparison.length : 1,
      totalItems: comparison.length,
      score: correct,
      comparison,
      knownEvents,
    })
  }

  const flag = (id, status) => {
    api.putHistoryStatus(id, status).then(() => setFlags(prev => ({ ...prev, [id]: status }))).catch(() => {})
  }

  const backToConfig = () => {
    session.reset()
    loadStats()
  }

  if (session.phase === PHASES.CONFIG) {
    const empty = !stats || stats.active === 0
    return (
      <div className="h-full flex overflow-auto p-8">
        <div className="m-auto w-full max-w-lg">
          <h2 className="text-3xl font-bold text-cyan-400 mb-2 text-center">历史重要事件</h2>
          <p className="text-gray-400 mb-6 text-center">记住真实重要事件的准确年份，答错的事件按间隔重复安排复习</p>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5">
            <SyncPanel stats={stats} sync={sync} onSync={startSync} />

            <OptionGroup label="范围" value={config.scope} onChange={scope => setConfig(c => ({ ...c, scope }))} options={SCOPES} />

            <div>
              <label className="block text-sm text-gray-400 mb-2" htmlFor="dates-category">分类</label>
              <select id="dates-category" value={config.category} onChange={e => setConfig(c => ({ ...c, category: e.target.value }))}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-gray-200 focus:border-cyan-500 focus:outline-none">
                <option value="">全部分类</option>
                {stats?.categories.map(c => <option key={c.category} value={c.category}>{c.category}（{c.count}）</option>)}
              </select>
            </div>

            <OptionGroup label="每轮数量" value={config.count} onChange={count => setConfig(c => ({ ...c, count }))}
              options={[5, 10, 15, 20].map(n => ({ value: n, label: `${n}个` }))} />
            <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
              options={[60, 120, 180, 300].map(t => ({ value: t, label: `${t / 60}分钟` }))} />
            <OptionGroup label="难度" value={config.exactDay} onChange={exactDay => setConfig(c => ({ ...c, exactDay }))}
              options={[{ value: false, label: '年份' }, { value: true, label: '精确到日' }]} />

            {message && <p className="text-sm text-amber-300">{message}</p>}

            <div className="flex gap-3">
              <PrimaryButton onClick={startLearning} disabled={empty} className="flex-1">开始新学</PrimaryButton>
              <PrimaryButton onClick={startReview} disabled={empty || !stats?.due}
                className="flex-1 !bg-indigo-700 hover:!bg-indigo-600 disabled:!bg-gray-700">
                复习到期（{stats?.due ?? 0}）
              </PrimaryButton>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title="记忆阶段" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
          {message && <p className="text-sm text-amber-300 mb-3">{message}</p>}
          <p className="text-xs text-gray-500 mb-3">早就知道的事件点“已熟知”：不计分，直接加入复习计划。</p>
          <div className="space-y-2">
            {events.map(e => {
              const isKnown = known.has(e.wikidataId)
              return (
                <div key={e.wikidataId} className={`flex items-start gap-4 bg-gray-900 rounded-xl p-4 border border-gray-800 ${isKnown ? 'opacity-40' : ''}`}>
                  <span className="font-mono font-bold text-lg text-cyan-300 w-40 shrink-0">{formatEventDate(e, config.exactDay)}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-white font-medium">{e.title}</div>
                    {e.description && e.description !== e.title && <div className="text-sm text-gray-400 mt-1">{e.description}</div>}
                    <div className="text-xs text-gray-600 mt-1">{e.category}{e.china ? ' · 中国史' : ''}</div>
                  </div>
                  <button onClick={() => toggleKnown(e.wikidataId)}
                    className={`shrink-0 text-xs px-2 py-1 rounded ${isKnown ? 'bg-cyan-800 text-cyan-200' : 'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>
                    {isKnown ? '✓ 已熟知' : '已熟知'}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title={kind === 'REVIEW' ? '复习 - 写出每个事件的年份' : '回忆阶段 - 写出每个事件的年份'} />
          <p className="text-xs text-gray-500 mb-3">公元前的年份写成“前221”或“-221”。{needDay ? '日期写成“10-1”。' : ''}</p>
          {recallEvents.length === 0 && <p className="text-gray-400 mb-4">所有事件都标记为已熟知。</p>}
          <div className="space-y-2 mb-6">
            {recallEvents.map(e => (
              <div key={e.wikidataId} className="flex items-center gap-4 bg-gray-900 rounded-xl p-4 border border-gray-800">
                <span className="text-white font-medium flex-1">{maskYears(e.title)}</span>
                <input aria-label={`${maskYears(e.title)} 年份`} value={answers[e.wikidataId]?.year ?? ''}
                  onChange={ev => setAnswer(e.wikidataId, 'year', ev.target.value)} placeholder="年份"
                  className="w-24 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-center font-mono focus:border-cyan-500 focus:outline-none" />
                {needDay && (
                  <input aria-label={`${maskYears(e.title)} 日期`} value={answers[e.wikidataId]?.md ?? ''}
                    onChange={ev => setAnswer(e.wikidataId, 'md', ev.target.value)} placeholder="月-日"
                    className="w-20 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-center font-mono focus:border-cyan-500 focus:outline-none" />
                )}
              </div>
            ))}
          </div>
          <div className="text-center">
            <PrimaryButton onClick={submit}>提交答案</PrimaryButton>
          </div>
        </div>
      </div>
    )
  }

  const { result } = session
  if (session.phase === PHASES.RESULTS && result) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">{kind === 'REVIEW' ? '复习结果' : '训练结果'}</h2>
        <StatCards items={[
          { label: '正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-green-400' },
          { label: '正确/总数', value: `${result.score}/${result.totalItems}`, color: 'text-blue-400' },
          { label: '已熟知', value: result.knownEvents.length, color: 'text-gray-300' },
          ...(kind === 'LEARN' ? [{ label: '记忆用时', value: `${result.memorizeSeconds}s`, color: 'text-gray-200' }] : []),
        ]} />
        <p className="text-xs text-gray-500 mb-4">答错的事件明天会出现在复习里；觉得某条事件不重要或数据有误，可以标记，以后不再出现。</p>

        <div className="w-full max-w-3xl space-y-2 mb-8">
          {result.comparison.map(({ event: e, answer, isCorrect }) => (
            <div key={e.wikidataId} className={`flex items-center gap-4 px-4 py-3 rounded-lg ${isCorrect ? 'bg-green-900/20' : 'bg-red-900/20'}`}>
              <span className="text-lg">{isCorrect ? '✓' : '✗'}</span>
              <div className="flex-1 min-w-0">
                <div className="text-white">{e.title}</div>
                <div className="text-sm">
                  <span className="text-gray-400">正确：</span><span className="text-white font-mono">{formatEventDate(e, needDay)}</span>
                  {!isCorrect && (
                    <span className="text-red-400 ml-3 font-mono">你：{[answer.year, needDay ? answer.md : null].filter(Boolean).join(' ') || '(空)'}</span>
                  )}
                </div>
              </div>
              <FlagButtons id={e.wikidataId} flag={flags[e.wikidataId]} onFlag={flag} />
            </div>
          ))}
          {result.knownEvents.map(e => (
            <div key={e.wikidataId} className="flex items-center gap-4 px-4 py-3 rounded-lg bg-gray-900">
              <span className="text-gray-500 text-sm">熟知</span>
              <div className="flex-1 text-gray-400">{e.title} · <span className="font-mono">{formatEventDate(e, needDay)}</span></div>
              <FlagButtons id={e.wikidataId} flag={flags[e.wikidataId]} onFlag={flag} />
            </div>
          ))}
        </div>

        <PrimaryButton onClick={backToConfig}>返回</PrimaryButton>
      </div>
    )
  }

  return null
}
