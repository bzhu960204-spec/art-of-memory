import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import { OptionGroup, PrimaryButton, StatCards } from '../components/TrainingUI'
import { RATINGS, advanceQueue, parseCardImport, summarizeReviews } from '../utils/knowledge'
import { SAMPLE_CARDS, SAMPLE_DECK } from '../constants/knowledgeSamples'

const inputClass = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-gray-200 focus:border-cyan-500 focus:outline-none'

function DeckForm({ initial, topics, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState({ name: initial?.name ?? '', description: initial?.description ?? '', topic: initial?.topic ?? '' })
  const set = (field) => (e) => setForm(f => ({ ...f, [field]: e.target.value }))
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (form.name.trim()) onSubmit(form) }}>
      <input aria-label="卡组名称" value={form.name} onChange={set('name')} placeholder="卡组名称，例如“云计算基础”" maxLength={100} className={inputClass} />
      <input aria-label="卡组说明" value={form.description} onChange={set('description')} placeholder="说明（可选）" maxLength={500} className={inputClass} />
      <select aria-label="所属主题" value={form.topic} onChange={set('topic')} className={inputClass}>
        <option value="">不关联学习主题</option>
        {topics.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}
      </select>
      <div className="flex gap-2">
        <button type="submit" disabled={!form.name.trim()} className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-sm">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">取消</button>}
      </div>
    </form>
  )
}

function DeckList({ decks, topics, newLimit, setNewLimit, onStudy, onManage, onCreated }) {
  const [creating, setCreating] = useState(false)
  const topicName = (key) => topics.find(t => t.key === key)?.name
  const totalDue = decks.reduce((n, d) => n + d.due, 0)
  const totalFresh = decks.reduce((n, d) => n + d.fresh, 0)

  const create = (form) => api.createKnowledgeDeck(form).then(() => { setCreating(false); onCreated() }).catch(() => {})
  const addSample = async () => {
    try {
      const deck = await api.createKnowledgeDeck(SAMPLE_DECK)
      await api.importKnowledgeCards(deck.id, SAMPLE_CARDS)
      onCreated()
    } catch {
      // api layer already shows the error
    }
  }

  return (
    <div className="h-full flex overflow-auto p-8">
      <div className="m-auto w-full max-w-2xl">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2 text-center">知识卡片</h2>
        <p className="text-gray-400 mb-6 text-center">问答卡片按间隔重复复习，适合记概念、术语、人物和行业知识</p>

        <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5 mb-6">
          <OptionGroup label="每次新学卡片数" value={newLimit} onChange={setNewLimit}
            options={[5, 10, 20, 30].map(n => ({ value: n, label: `${n}张` }))} />
          <PrimaryButton onClick={() => onStudy(null)} disabled={totalDue + totalFresh === 0} className="w-full">
            学习全部卡组（待复习 {totalDue} · 新卡 {Math.min(totalFresh, newLimit)}）
          </PrimaryButton>
        </div>

        <div className="space-y-3 mb-6">
          {decks.map(d => (
            <div key={d.id} className="flex items-center gap-4 bg-gray-900 rounded-xl p-4 border border-gray-800">
              <div className="flex-1 min-w-0">
                <div className="text-white font-medium">{d.name}{d.topic && <span className="ml-2 text-xs text-cyan-400">{topicName(d.topic) ?? d.topic}</span>}</div>
                {d.description && <div className="text-sm text-gray-400 mt-1">{d.description}</div>}
                <div className="text-xs text-gray-500 mt-1">共 {d.cards} 张 · 新卡 {d.fresh} · 已学 {d.learned} · 今日待复习 {d.due}</div>
              </div>
              <button onClick={() => onStudy(d.id)} disabled={d.due + d.fresh === 0}
                className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-sm">学习</button>
              <button onClick={() => onManage(d.id)} className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">管理</button>
            </div>
          ))}
          {decks.length === 0 && (
            <div className="text-center text-gray-500 py-6 space-y-3">
              <p>还没有卡组。可以新建卡组后粘贴或导入卡片，也可以先试试示例卡组。</p>
              <button onClick={addSample} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-cyan-300 text-sm">添加示例卡组：科技常识</button>
            </div>
          )}
        </div>

        <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
          {creating
            ? <DeckForm topics={topics} submitLabel="创建" onSubmit={create} onCancel={() => setCreating(false)} />
            : <button onClick={() => setCreating(true)} className="text-sm text-cyan-300 hover:text-cyan-200">＋ 新建卡组</button>}
        </div>
      </div>
    </div>
  )
}

function CardRow({ card, onChanged }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(card)
  const save = () => api.updateKnowledgeCard(card.id, form).then(() => { setEditing(false); onChanged() }).catch(() => {})
  const toggleSuspended = () => api.updateKnowledgeCard(card.id, { ...card, suspended: !card.suspended }).then(onChanged).catch(() => {})
  const remove = () => {
    if (window.confirm(`删除卡片“${card.question}”？`)) api.deleteKnowledgeCard(card.id).then(onChanged).catch(() => {})
  }
  const reset = () => api.deleteKnowledgeProgress(card.id).then(onChanged).catch(() => {})

  if (editing) {
    const set = (field) => (e) => setForm(f => ({ ...f, [field]: e.target.value }))
    return (
      <div className="bg-gray-900 rounded-lg p-3 border border-cyan-800 space-y-2">
        <textarea aria-label="问题" value={form.question} onChange={set('question')} rows={2} maxLength={500} className={inputClass} />
        <textarea aria-label="答案" value={form.answer} onChange={set('answer')} rows={2} maxLength={1000} className={inputClass} />
        <input aria-label="备注" value={form.note ?? ''} onChange={set('note')} placeholder="备注 / 记忆提示（可选）" maxLength={1000} className={inputClass} />
        <div className="flex gap-2">
          <button onClick={save} disabled={!form.question.trim() || !form.answer.trim()} className="px-3 py-1.5 rounded bg-cyan-700 disabled:opacity-40 text-white text-sm">保存</button>
          <button onClick={() => { setForm(card); setEditing(false) }} className="px-3 py-1.5 rounded bg-gray-800 text-gray-300 text-sm">取消</button>
        </div>
      </div>
    )
  }
  return (
    <div className={`flex items-start gap-3 bg-gray-900 rounded-lg p-3 border border-gray-800 ${card.suspended ? 'opacity-50' : ''}`}>
      <div className="flex-1 min-w-0">
        <div className="text-white">{card.question}</div>
        <div className="text-sm text-cyan-300 mt-1">{card.answer}</div>
        {card.note && <div className="text-xs text-gray-500 mt-1">{card.note}</div>}
        <div className="text-xs text-gray-600 mt-1">
          {card.suspended ? '已暂停 · ' : ''}{card.dueDate ? `下次复习 ${card.dueDate}（间隔 ${card.intervalDays} 天）` : '新卡'}
        </div>
      </div>
      <div className="flex flex-wrap gap-1 shrink-0 justify-end max-w-48">
        <button onClick={() => setEditing(true)} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-gray-200">编辑</button>
        <button onClick={toggleSuspended} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-gray-200">{card.suspended ? '恢复' : '暂停'}</button>
        <button onClick={reset} disabled={!card.dueDate} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-amber-300 disabled:opacity-30">重置进度</button>
        <button onClick={remove} className="text-xs px-2 py-1 rounded bg-gray-800 text-gray-400 hover:text-red-400">删除</button>
      </div>
    </div>
  )
}

function DeckManager({ deck, topics, onBack, onDeleted }) {
  const [cards, setCards] = useState([])
  const [editingDeck, setEditingDeck] = useState(false)
  const [newCard, setNewCard] = useState({ question: '', answer: '', note: '' })
  const [importText, setImportText] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const fileInput = useRef(null)

  const reload = useCallback(() => {
    api.getKnowledgeCards(deck.id).then(setCards).catch(() => {})
  }, [deck.id])
  useEffect(() => { reload() }, [reload])

  const addCard = () => api.addKnowledgeCard(deck.id, newCard)
    .then(() => { setNewCard({ question: '', answer: '', note: '' }); reload() }).catch(() => {})
  const runImport = (text) => {
    const { cards: parsed, skipped } = parseCardImport(text)
    if (parsed.length === 0) {
      setNotice('没有识别出卡片：每行写“问题<Tab>答案”，或“问题 | 答案 | 备注”，或粘贴 JSON 数组。')
      return
    }
    api.importKnowledgeCards(deck.id, parsed).then(r => {
      setNotice(`导入完成：新增 ${r.added} 张，更新 ${r.updated} 张${skipped ? `，跳过 ${skipped} 行无法识别的内容` : ''}。`)
      setImportText('')
      reload()
    }).catch(() => {})
  }
  const readFile = (e) => {
    const file = e.target.files?.[0]
    if (file) file.text().then(runImport)
    e.target.value = ''
  }
  const exportCards = () => {
    const data = cards.map(({ question, answer, note }) => ({ question, answer, ...(note ? { note } : {}) }))
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${deck.name}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const saveDeck = (form) => api.updateKnowledgeDeck(deck.id, form).then(() => { setEditingDeck(false); onBack() }).catch(() => {})
  const deleteDeck = () => {
    if (window.confirm(`删除卡组“${deck.name}”及其全部 ${cards.length} 张卡片和学习进度？`)) {
      api.deleteKnowledgeDeck(deck.id).then(onDeleted).catch(() => {})
    }
  }
  const q = query.trim().toLowerCase()
  const shown = q ? cards.filter(c => `${c.question} ${c.answer} ${c.note ?? ''}`.toLowerCase().includes(q)) : cards

  return (
    <div className="flex flex-col items-center h-full p-6 overflow-auto">
      <div className="w-full max-w-3xl space-y-5">
        <div className="flex justify-between items-center">
          <h2 className="text-2xl font-bold text-cyan-400">{deck.name}</h2>
          <button onClick={onBack} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm">返回</button>
        </div>

        <div className="bg-gray-900 rounded-xl p-4 border border-gray-800">
          {editingDeck
            ? <DeckForm initial={deck} topics={topics} submitLabel="保存" onSubmit={saveDeck} onCancel={() => setEditingDeck(false)} />
            : (
              <div className="flex gap-3 text-sm">
                <button onClick={() => setEditingDeck(true)} className="text-cyan-300 hover:text-cyan-200">修改卡组信息</button>
                <button onClick={exportCards} disabled={cards.length === 0} className="text-cyan-300 hover:text-cyan-200 disabled:opacity-40">导出 JSON</button>
                <button onClick={deleteDeck} className="text-red-400 hover:text-red-300 ml-auto">删除卡组</button>
              </div>
            )}
        </div>

        <div className="bg-gray-900 rounded-xl p-4 border border-gray-800 space-y-2">
          <h3 className="text-sm font-bold text-gray-300">添加卡片</h3>
          <textarea aria-label="新卡片问题" value={newCard.question} onChange={e => setNewCard(c => ({ ...c, question: e.target.value }))}
            placeholder="问题" rows={2} maxLength={500} className={inputClass} />
          <textarea aria-label="新卡片答案" value={newCard.answer} onChange={e => setNewCard(c => ({ ...c, answer: e.target.value }))}
            placeholder="答案" rows={2} maxLength={1000} className={inputClass} />
          <input aria-label="新卡片备注" value={newCard.note} onChange={e => setNewCard(c => ({ ...c, note: e.target.value }))}
            placeholder="备注 / 记忆提示（可选）" maxLength={1000} className={inputClass} />
          <button onClick={addCard} disabled={!newCard.question.trim() || !newCard.answer.trim()}
            className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-sm">添加</button>
        </div>

        <div className="bg-gray-900 rounded-xl p-4 border border-gray-800 space-y-2">
          <h3 className="text-sm font-bold text-gray-300">批量导入</h3>
          <p className="text-xs text-gray-500">
            每行一张：“问题&lt;Tab&gt;答案&lt;Tab&gt;备注”（可直接从表格复制），或“问题 | 答案 | 备注”，或“问题,答案”；也可以粘贴 JSON 数组
            <code className="text-gray-400"> {'[{"question","answer","note"}]'}</code>。问题相同的卡片会更新答案，不会重复。
          </p>
          <textarea aria-label="导入内容" value={importText} onChange={e => setImportText(e.target.value)} rows={5} className={`${inputClass} font-mono text-sm`} />
          <div className="flex gap-2">
            <button onClick={() => runImport(importText)} disabled={!importText.trim()}
              className="px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-sm">导入</button>
            <button onClick={() => fileInput.current?.click()} className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">从文件导入（.txt / .csv / .json）</button>
            <input ref={fileInput} type="file" accept=".txt,.csv,.tsv,.json" onChange={readFile} className="hidden" aria-label="导入文件" />
          </div>
          {notice && <p className="text-sm text-amber-300">{notice}</p>}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-bold text-gray-300 shrink-0">卡片（{cards.length}）</h3>
            <input aria-label="搜索卡片" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索问题、答案或备注"
              className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-gray-200 text-sm focus:border-cyan-500 focus:outline-none" />
          </div>
          {shown.map(c => <CardRow key={`${c.id}-${c.dueDate}-${c.suspended}`} card={c} onChanged={reload} />)}
        </div>
      </div>
    </div>
  )
}

function Study({ cards, onFinish }) {
  const [queue, setQueue] = useState(cards)
  const [revealed, setRevealed] = useState(false)
  const [reviews, setReviews] = useState([])
  const shownAt = useRef(0)
  const current = queue[0]

  useEffect(() => {
    // Performance.now is not pure, so the timer starts when a card is shown, not while rendering
    shownAt.current = performance.now()
  }, [current])

  const rate = useCallback((rating) => {
    const next = [...reviews, { cardId: current.id, rating, ms: Math.round(performance.now() - shownAt.current) }]
    setReviews(next)
    setRevealed(false)
    const rest = advanceQueue(queue, rating)
    setQueue(rest)
    if (rest.length === 0) onFinish(next)
  }, [current, queue, reviews, onFinish])

  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed) {
        const r = RATINGS.find(x => x.key === e.key)
        if (r) rate(r.value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [revealed, rate])

  if (!current) return null
  const isRetry = reviews.some(r => r.cardId === current.id)
  return (
    <div className="flex flex-col items-center h-full p-6 overflow-auto">
      <div className="w-full max-w-2xl">
        <div className="flex justify-between text-sm text-gray-500 mb-4">
          <span>剩余 {queue.length} 张{isRetry ? ' · 重新学习忘记的卡片' : ''}</span>
          <span>{current.dueDate ? '复习' : '新卡'}</span>
        </div>
        <div className="bg-gray-900 rounded-2xl border border-gray-800 p-8 min-h-64 flex flex-col justify-center text-center">
          <div className="text-2xl text-white whitespace-pre-wrap">{current.question}</div>
          {revealed && (
            <div className="mt-8 pt-6 border-t border-gray-800">
              <div className="text-xl text-cyan-300 whitespace-pre-wrap">{current.answer}</div>
              {current.note && <div className="text-sm text-gray-400 mt-3 whitespace-pre-wrap">{current.note}</div>}
            </div>
          )}
        </div>
        <div className="flex justify-center gap-3 mt-6">
          {revealed
            ? RATINGS.map(r => (
              <button key={r.value} onClick={() => rate(r.value)} className={`px-6 py-3 rounded-lg text-white font-bold ${r.className}`}>
                {r.label} <span className="text-xs opacity-70">({r.key})</span>
              </button>
            ))
            : <PrimaryButton onClick={() => setRevealed(true)}>显示答案（空格）</PrimaryButton>}
        </div>
        <p className="text-xs text-gray-600 text-center mt-4">先在心里回答，再看答案。忘记的卡片本轮最后会再出现一次，明天再复习。</p>
      </div>
    </div>
  )
}

function Results({ cards, reviews, onBack }) {
  const summary = summarizeReviews(reviews)
  const byId = Object.fromEntries(cards.map(c => [c.id, c]))
  return (
    <div className="flex flex-col items-center h-full p-6 overflow-auto">
      <h2 className="text-2xl font-bold text-cyan-400 mb-4">学习结果</h2>
      <StatCards items={[
        { label: '卡片', value: summary.cards, color: 'text-blue-400' },
        { label: '记得', value: summary.remembered, color: 'text-green-400' },
        { label: '模糊', value: summary.hesitant, color: 'text-amber-400' },
        { label: '忘记', value: summary.forgotten, color: 'text-red-400' },
      ]} />
      {summary.forgottenIds.length > 0 && (
        <div className="w-full max-w-2xl space-y-2 mb-6">
          <h3 className="text-sm text-gray-400">忘记的卡片（明天复习）</h3>
          {summary.forgottenIds.map(id => (
            <div key={id} className="px-4 py-3 rounded-lg bg-red-900/20">
              <div className="text-white">{byId[id]?.question}</div>
              <div className="text-sm text-cyan-300 mt-1">{byId[id]?.answer}</div>
            </div>
          ))}
        </div>
      )}
      <PrimaryButton onClick={onBack}>返回</PrimaryButton>
    </div>
  )
}

/** Question / answer decks studied with spaced repetition, e.g. for a field such as technology. */
export default function KnowledgeCards() {
  const [decks, setDecks] = useState([])
  const [topics, setTopics] = useState([])
  const [newLimit, setNewLimit] = usePersistentState('knowledge.newLimit', 10)
  const [view, setView] = useState({ name: 'decks' })

  const loadDecks = useCallback(() => {
    api.getKnowledgeDecks().then(setDecks).catch(() => {})
  }, [])
  useEffect(() => {
    loadDecks()
    api.getHistoryStats().then(s => setTopics(s?.topics ?? [])).catch(() => {})
  }, [loadDecks])

  const backToDecks = () => {
    setView({ name: 'decks' })
    loadDecks()
  }

  const study = async (deckId) => {
    try {
      const session = await api.getKnowledgeSession({ deckId, newLimit })
      const cards = [...session.due, ...session.fresh]
      if (cards.length > 0) setView({ name: 'study', cards, startedAt: Date.now() })
    } catch {
      // api layer already shows the error
    }
  }

  const finish = (reviews) => {
    const summary = summarizeReviews(reviews)
    api.postKnowledgeReviews(reviews.map(({ cardId, rating }) => ({ cardId, rating }))).catch(() => {})
    const firstTimes = reviews.filter((r, i) => reviews.findIndex(x => x.cardId === r.cardId) === i).map(r => r.ms)
    api.saveRecord({
      moduleType: 'KNOWLEDGE',
      durationSeconds: Math.round((Date.now() - view.startedAt) / 1000),
      accuracyRate: summary.cards > 0 ? summary.remembered / summary.cards : 1,
      avgResponseMs: firstTimes.length > 0 ? Math.round(firstTimes.reduce((a, b) => a + b, 0) / firstTimes.length) : 0,
      totalItems: summary.cards,
      score: summary.remembered,
    }).catch(() => {})
    setView(v => ({ name: 'results', cards: v.cards, reviews }))
  }

  if (view.name === 'study') return <Study cards={view.cards} onFinish={finish} />
  if (view.name === 'results') return <Results cards={view.cards} reviews={view.reviews} onBack={backToDecks} />
  if (view.name === 'manage') {
    const deck = decks.find(d => d.id === view.deckId)
    if (deck) return <DeckManager deck={deck} topics={topics} onBack={backToDecks} onDeleted={backToDecks} />
  }
  return <DeckList decks={decks} topics={topics} newLimit={newLimit} setNewLimit={setNewLimit}
    onStudy={study} onManage={deckId => setView({ name: 'manage', deckId })} onCreated={loadDecks} />
}
