import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES } from '../hooks/useTrainingSession'
import { OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import ProxySettings from '../components/ProxySettings'
import { capabilities } from '../platform/target'
import EventLibrary from '../components/history/EventLibrary'
import ChronologyBoard from '../components/history/ChronologyBoard'
import { shuffle } from '../utils/random'
import { chronological, formatEventDate, gradeChronologicalOrder, maskYears, parseMonthDayInput, parseYearInput, topicNames } from '../utils/history'

const ALL_TOPICS = 'ALL'
const PRACTICE_DAYS = [
  { value: 1, label: '今天' },
  { value: 3, label: '3天' },
  { value: 7, label: '7天' },
  { value: 14, label: '14天' },
  { value: 30, label: '30天' },
]
const PURPOSES = [
  { value: 'EXERCISE', label: '锻炼记忆（全部）' },
  { value: 'LEARN', label: '针对学习（错题）' },
]
const QUIZ_TYPES = [
  { value: 'YEAR', label: '写年份' },
  { value: 'SORT', label: '时间排序' },
]
const RESULT_TITLES = { LEARN: '训练结果', REVIEW: '复习结果', PRACTICE: '巩固练习结果' }
/** A chronology quiz needs at least two events to order. */
const minEvents = (type) => (type === 'SORT' ? 2 : 1)

/** Learning topic to focus on: every training, review and practice below only uses its events. */
function TopicPicker({ topics, value, onChange }) {
  const options = [{ key: ALL_TOPICS, name: '全部', description: '所有主题的事件' }, ...topics]
  return (
    <div>
      <label className="block text-sm text-gray-400 mb-2">学习主题</label>
      <div className="flex flex-wrap gap-2" role="group" aria-label="学习主题">
        {options.map(t => (
          <button key={t.key} onClick={() => onChange(t.key)} aria-pressed={value === t.key} title={t.description}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              value === t.key ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}>
            {t.name}{t.key !== ALL_TOPICS && <span className="ml-1 text-xs opacity-70">{t.count}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Phone app: the bank cannot be synced here, it is exported on the desktop and imported (docs/mobile-app-design.md §4). */
function BankImportPanel({ stats }) {
  const empty = stats && stats.active === 0
  return (
    <div className={`rounded-xl p-4 border text-sm space-y-2 ${empty ? 'bg-amber-900/20 border-amber-800' : 'bg-gray-800/60 border-gray-700'}`}>
      {stats && !empty && (
        <div className="text-gray-300">
          本主题 <b className="text-white">{stats.active}</b> 条
          <span className="text-gray-500"> · 已学 {stats.learned} · 今日待复习 {stats.due}</span>
        </div>
      )}
      <div className={empty ? 'text-amber-300' : 'text-xs text-gray-500'}>
        {empty ? '这个主题还没有事件。' : ''}
        题库在电脑端同步：在电脑端「训练仪表盘」点「⬇ 导出历史题库」，再到手机「我的 → 导入 / 导出」中导入。
      </div>
    </div>
  )
}

function SyncPanel({ stats, sync, selected, onToggle, onSync }) {
  const topics = stats?.topics ?? []
  const running = sync?.running
  const empty = stats && stats.active === 0
  const bankEmpty = empty && topics.every(t => t.count === 0)
  const networkTrouble = !running && (!!sync?.error || sync?.failedRequests > 0)
  return (
    <div className={`rounded-xl p-4 border text-sm space-y-2 ${empty ? 'bg-amber-900/20 border-amber-800' : 'bg-gray-800/60 border-gray-700'}`}>
      {stats && !empty && (
        <div className="text-gray-300">
          本主题 <b className="text-white">{stats.active}</b> 条
          <span className="text-gray-500"> · 已学 {stats.learned} · 今日待复习 {stats.due}</span>
        </div>
      )}
      {empty && !running && (
        <div className="text-amber-300">
          {bankEmpty
            ? '题库为空：请勾选要学习的主题，从维基数据同步（需要联网，约需几分钟）。'
            : '这个主题还没有事件：请在下方勾选它并同步。'}
        </div>
      )}
      {running ? (
        <div className="text-cyan-300 animate-pulse">
          正在同步{sync.topics?.length ? `（${topicNames(sync.topics, topics)}）` : ''}：{sync.phase} {sync.total > 0 ? `${sync.done}/${sync.total}` : ''}
          {sync.failedRequests > 0 && <span className="text-amber-400">（{sync.failedRequests} 个请求失败）</span>}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="要同步的主题">
            <span className="text-xs text-gray-500">同步主题：</span>
            {topics.map(t => (
              <button key={t.key} onClick={() => onToggle(t.key)} aria-pressed={selected.includes(t.key)}
                className={`text-xs px-2 py-1 rounded ${selected.includes(t.key) ? 'bg-cyan-800 text-cyan-100' : 'bg-gray-800 text-gray-500 hover:text-gray-300'}`}>
                {selected.includes(t.key) ? '✓ ' : ''}{t.name}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-gray-500">
              {sync?.error && <span className="text-red-400">上次同步失败：{sync.error}</span>}
              {!sync?.error && sync?.eventCount != null && `上次同步${sync.topics?.length ? `（${topicNames(sync.topics, topics)}）` : ''}：${sync.eventCount} 条（新增 ${sync.added}${sync.removed ? `，移除 ${sync.removed}` : ''}）${sync.failedRequests ? `，${sync.failedRequests} 个请求失败` : ''}`}
              {networkTrouble && <span className="text-amber-400">。无法访问维基数据时，可在下方设置网络代理。</span>}
            </span>
            <button onClick={onSync} disabled={selected.length === 0}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 disabled:opacity-40 text-gray-200 text-xs">
              同步所选主题（{selected.length}）
            </button>
          </div>
        </>
      )}
      <ProxySettings defaultOpen={networkTrouble} />
      <div className="text-xs text-gray-500">
        数据来源：Wikidata（CC0）、维基百科“历史上的今天”（CC BY-SA）。按条目语言版本数筛选重要事件；只同步所选主题，其他主题的事件和学习进度不受影响。
      </div>
    </div>
  )
}

/** Flags an event as unimportant / wrong; clicking the active flag again removes it. */
function FlagButtons({ id, flag, onFlag }) {
  const button = (status, label) => (
    <button onClick={() => onFlag(id, flag === status ? 'ACTIVE' : status)} aria-pressed={flag === status}
      title={flag === status ? '再点一次取消标记' : undefined}
      className={`text-xs px-2 py-1 rounded ${flag === status ? 'bg-amber-800 text-amber-100' : 'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>
      {flag === status ? `✓ ${label}` : label}
    </button>
  )
  return (
    <span className="flex gap-1 shrink-0">
      {button('UNIMPORTANT', '不重要')}
      {button('WRONG', '数据有误')}
    </span>
  )
}

export default function DatesTrainer() {
  const [topic, setTopic] = usePersistentState('dates.topic', ALL_TOPICS)
  // null = every topic
  const [syncSelection, setSyncSelection] = usePersistentState('dates.syncTopics', null)
  const [config, setConfig] = usePersistentState('dates.v2.config', { category: '', count: 10, memorizeTime: 120, exactDay: false })
  const [practice, setPractice] = usePersistentState('dates.practice', { days: 7, includeKnown: false, purpose: 'EXERCISE', type: 'YEAR', count: 0 })
  const [stats, setStats] = useState(null)
  const [sync, setSync] = useState(null)
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState('LEARN')
  const [quizType, setQuizType] = useState('YEAR')
  const [isRetry, setIsRetry] = useState(false)
  const [showLibrary, setShowLibrary] = useState(false)
  const [recentCount, setRecentCount] = useState(null)
  const [events, setEvents] = useState([])
  const [order, setOrder] = useState([])
  const [known, setKnown] = useState(() => new Set())
  const [answers, setAnswers] = useState({})
  const [flags, setFlags] = useState({})
  const session = useTrainingSession({ moduleType: 'DATES' })

  const loadStats = useCallback(() => {
    api.getHistoryStats(topic).then(setStats).catch(() => {})
  }, [topic])

  useEffect(() => {
    loadStats()
  }, [loadStats])

  useEffect(() => {
    if (capabilities.historySync) api.getHistorySyncStatus().then(setSync).catch(() => {})
  }, [])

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

  const allTopicKeys = (stats?.topics ?? []).map(t => t.key)
  const syncTopics = (syncSelection ?? allTopicKeys).filter(k => allTopicKeys.includes(k))
  const toggleSyncTopic = (key) => setSyncSelection(syncTopics.includes(key) ? syncTopics.filter(k => k !== key) : [...syncTopics, key])
  const startSync = () => api.startHistorySync(syncTopics).then(setSync).catch(() => {})

  const recentQuery = { days: practice.days, topic, includeKnown: practice.includeKnown, wrongOnly: practice.purpose === 'LEARN' }
  const atConfig = session.phase === PHASES.CONFIG && !showLibrary
  useEffect(() => {
    if (!atConfig) return
    let cancelled = false
    api.getHistoryRecent(recentQuery)
      .then(list => { if (!cancelled) setRecentCount(list?.length ?? 0) })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recentQuery is rebuilt every render from these fields
  }, [atConfig, recentQuery.days, recentQuery.topic, recentQuery.includeKnown, recentQuery.wrongOnly])

  const begin = (list, mode, { type = 'YEAR', retry = false } = {}) => {
    setKind(mode)
    setQuizType(type)
    setIsRetry(retry)
    setEvents(list)
    setOrder(shuffle(list))
    setKnown(new Set())
    setAnswers({})
    setFlags({})
    setMessage('')
    // Only new events have a memorize phase: review and practice test events learned before
    session.start({ memorizeSeconds: mode === 'LEARN' ? config.memorizeTime : 0 })
  }

  const startLearning = async () => {
    try {
      const round = await api.getHistoryRound({ ...config, topic })
      if (round.events.length === 0) {
        setMessage('没有符合条件的事件，请调整主题、分类或难度。')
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
      const due = await api.getHistoryDue(Math.max(config.count, 20), topic)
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

  const startPractice = async () => {
    try {
      const recent = await api.getHistoryRecent(recentQuery)
      if (recent.length < minEvents(practice.type)) {
        setMessage(practice.type === 'SORT' ? '时间排序至少需要 2 个事件，请扩大时间范围。' : '这段时间内没有可练习的事件。')
        setRecentCount(recent.length)
        return
      }
      begin(practice.count > 0 ? shuffle(recent).slice(0, practice.count) : recent, 'PRACTICE', { type: practice.type })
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
    const comparison = quizType === 'SORT'
      ? gradeChronologicalOrder(order).map((isCorrect, i) => ({ event: order[i], answer: { position: i }, isCorrect }))
      : recallEvents.map(e => {
        const answer = answers[e.wikidataId] ?? {}
        const yearOk = parseYearInput(answer.year) === e.year
        const md = parseMonthDayInput(answer.md)
        const dayOk = !needDay || (md != null && md.month === e.month && md.day === e.day)
        return { event: e, answer, isCorrect: yearOk && dayOk }
      })
    const correct = comparison.filter(c => c.isCorrect).length
    const knownEvents = events.filter(e => known.has(e.wikidataId))

    // Exercise practice and retries of a practice never touch the review schedule
    const schedules = kind !== 'PRACTICE' || (practice.purpose === 'LEARN' && !isRetry)
    if (schedules) {
      api.postHistoryAnswers([
        ...comparison.map(c => ({ wikidataId: c.event.wikidataId, outcome: c.isCorrect ? 'CORRECT' : 'WRONG' })),
        ...knownEvents.map(e => ({ wikidataId: e.wikidataId, outcome: 'KNOWN' })),
      ]).catch(() => {})
    }

    session.finish({
      accuracyRate: comparison.length > 0 ? correct / comparison.length : 1,
      totalItems: comparison.length,
      score: correct,
      comparison,
      knownEvents,
      scheduled: schedules,
    })
  }

  const flag = (id, status) => {
    api.putHistoryStatus(id, status).then(() => setFlags(prev => ({ ...prev, [id]: status }))).catch(() => {})
  }

  const retryWrong = () => {
    const wrong = session.result.comparison.filter(c => !c.isCorrect).map(c => c.event)
    begin(wrong, 'PRACTICE', { type: quizType, retry: true })
  }

  const backToConfig = () => {
    session.reset()
    loadStats()
  }

  if (session.phase === PHASES.CONFIG && showLibrary) {
    return <EventLibrary topics={stats?.topics ?? []} initialTopic={topic} onClose={() => { setShowLibrary(false); loadStats() }} />
  }

  if (session.phase === PHASES.CONFIG) {
    const empty = !stats || stats.active === 0
    const practiceReady = recentCount != null && recentCount >= minEvents(practice.type)
    const changeTopic = (key) => {
      setTopic(key)
      setConfig(c => ({ ...c, category: '' }))
      setMessage('')
    }
    return (
      <div className="h-full flex overflow-auto p-8">
        <div className="m-auto w-full max-w-lg">
          <h2 className="text-3xl font-bold text-cyan-400 mb-2 text-center">历史重要事件</h2>
          <p className="text-gray-400 mb-6 text-center">选一个主题专注学习：记住真实重要事件的准确年份，答错的事件按间隔重复安排复习</p>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5">
            <TopicPicker topics={stats?.topics ?? []} value={topic} onChange={changeTopic} />
            {capabilities.historySync
              ? <SyncPanel stats={stats} sync={sync} selected={syncTopics} onToggle={toggleSyncTopic} onSync={startSync} />
              : <BankImportPanel stats={stats} />}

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

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5 mt-6">
            <div>
              <h3 className="text-lg font-bold text-cyan-300">巩固练习</h3>
              <p className="text-xs text-gray-500 mt-1">打乱顺序测验本主题最近学过的事件，趁还没忘记时巩固。</p>
            </div>
            <OptionGroup label="最近学过" value={practice.days} onChange={days => setPractice(p => ({ ...p, days }))} options={PRACTICE_DAYS} />
            <OptionGroup label="目的" value={practice.purpose} onChange={purpose => setPractice(p => ({ ...p, purpose }))} options={PURPOSES} />
            <p className="text-xs text-gray-500 -mt-3">
              {practice.purpose === 'LEARN'
                ? '只练上次答错的事件；答错的明天复习，答对的按间隔推后。'
                : '练习全部事件，只为锻炼记忆，不影响复习计划。'}
            </p>
            <OptionGroup label="题型" value={practice.type} onChange={type => setPractice(p => ({ ...p, type }))} options={QUIZ_TYPES} />
            <OptionGroup label="数量" value={practice.count} onChange={count => setPractice(p => ({ ...p, count }))}
              options={[{ value: 0, label: '全部' }, { value: 10, label: '10个' }, { value: 20, label: '20个' }]} />
            <OptionGroup label="已熟知的事件" value={practice.includeKnown} onChange={includeKnown => setPractice(p => ({ ...p, includeKnown }))}
              options={[{ value: false, label: '不包含' }, { value: true, label: '包含' }]} />
            <PrimaryButton onClick={startPractice} disabled={empty || !practiceReady}
              className="w-full !bg-emerald-700 hover:!bg-emerald-600 disabled:!bg-gray-700">
              开始巩固练习（{recentCount ?? 0}）
            </PrimaryButton>
          </div>

          <div className="text-center mt-4">
            <button onClick={() => setShowLibrary(true)} className="text-sm text-gray-400 hover:text-cyan-300">
              📚 管理事件库（修改标记、重置学习进度）
            </button>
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
                    <div className="text-xs text-gray-600 mt-1">{e.category} · {topicNames(e.topics, stats?.topics)}</div>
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

  if (session.phase === PHASES.RECALL && quizType === 'SORT') {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title="时间排序 - 从早到晚排列事件" />
          <div className="mb-6">
            <ChronologyBoard events={order} onChange={setOrder} />
          </div>
          <div className="text-center">
            <PrimaryButton onClick={submit}>提交答案</PrimaryButton>
          </div>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title={kind === 'LEARN' ? '回忆阶段 - 写出每个事件的年份' : `${kind === 'REVIEW' ? '复习' : '巩固练习'} - 写出每个事件的年份`} />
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
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">{RESULT_TITLES[kind]}</h2>
        <StatCards items={[
          { label: '正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-green-400' },
          { label: '正确/总数', value: `${result.score}/${result.totalItems}`, color: 'text-blue-400' },
          ...(kind === 'LEARN' ? [
            { label: '已熟知', value: result.knownEvents.length, color: 'text-gray-300' },
            { label: '记忆用时', value: `${result.memorizeSeconds}s`, color: 'text-gray-200' },
          ] : []),
        ]} />
        <p className="text-xs text-gray-500 mb-4">
          {result.scheduled ? '答错的事件明天会出现在复习里' : '本次练习不影响复习计划'}；觉得某条事件不重要或数据有误，可以标记，以后不再出现（再点一次取消）。
        </p>

        <div className="w-full max-w-3xl space-y-2 mb-8">
          {result.comparison.map(({ event: e, answer, isCorrect }) => (
            <div key={e.wikidataId} className={`flex items-center gap-4 px-4 py-3 rounded-lg ${isCorrect ? 'bg-green-900/20' : 'bg-red-900/20'}`}>
              <span className="text-lg">{isCorrect ? '✓' : '✗'}</span>
              <div className="flex-1 min-w-0">
                <div className="text-white">{e.title}</div>
                <div className="text-sm">
                  <span className="text-gray-400">正确：</span><span className="text-white font-mono">{formatEventDate(e, needDay)}</span>
                  {!isCorrect && quizType === 'SORT' && (
                    <span className="text-red-400 ml-3">你排在第 {answer.position + 1} 位</span>
                  )}
                  {!isCorrect && quizType !== 'SORT' && (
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

        {quizType === 'SORT' && result.score < result.totalItems && (
          <div className="w-full max-w-3xl mb-8">
            <h3 className="text-sm text-gray-400 mb-2">正确顺序</h3>
            <ol className="space-y-1">
              {chronological(result.comparison.map(c => c.event)).map((e, i) => (
                <li key={e.wikidataId} className="flex gap-4 px-4 py-2 rounded-lg bg-gray-900 text-sm">
                  <span className="font-mono text-gray-500 w-6 text-right">{i + 1}</span>
                  <span className="font-mono text-cyan-300 w-28 shrink-0">{formatEventDate(e, false)}</span>
                  <span className="text-gray-200">{e.title}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="flex gap-3">
          {kind === 'PRACTICE' && result.totalItems - result.score >= minEvents(quizType) && (
            <PrimaryButton onClick={retryWrong} className="!bg-emerald-700 hover:!bg-emerald-600">
              再练错题（{result.totalItems - result.score}）
            </PrimaryButton>
          )}
          <PrimaryButton onClick={backToConfig}>返回</PrimaryButton>
        </div>
      </div>
    )
  }

  return null
}
