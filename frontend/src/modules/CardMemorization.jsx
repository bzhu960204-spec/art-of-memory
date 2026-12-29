import { useEffect, useState } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { CardLabel, PlayingCard } from '../components/PlayingCard'
import { LociReport, LocusBadge, PalacePicker } from '../components/palace/PalaceTraining'
import { CARD_CODES } from '../constants/codeSystems'
import { usePalaceRoute } from '../hooks/usePalaceRoute'
import { CARD_KEYS, SUITS, dealDecks } from '../utils/cards'
import { attributeToLoci, gradedRowItems, lociNeeded } from '../utils/loci'
import { scoreCards } from '../utils/scoring'

// WMC speed cards: one deck, at most 5 min to memorize (the memorization time is recorded), 5 min to recall
const COMPETITION = { count: 52, memorizeSeconds: 300, recallSeconds: 300 }
const PHONE = import.meta.env.VITE_TARGET === 'mobile'

/** Phone recall picker, fixed at the bottom: one suit at a time (docs/mobile-app-design.md §6.4). */
function SuitTabPicker({ used, onPick }) {
  const [suit, setSuit] = useState(SUITS[0].letter)
  return (
    <>
      <div className="h-72" aria-hidden="true" />
      <div className="fixed inset-x-0 bottom-0 z-40 bg-gray-900 border-t border-gray-800 p-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        <div className="grid grid-cols-4 gap-1 mb-2" role="tablist" aria-label="花色">
          {SUITS.map(s => {
            const left = CARD_KEYS.filter(k => k[0] === s.letter && !used.has(k)).length
            return (
              <button key={s.letter} role="tab" aria-selected={suit === s.letter} onClick={() => setSuit(s.letter)}
                className={`py-2 rounded-lg text-lg ${suit === s.letter ? 'bg-cyan-800 text-white' : 'bg-gray-800 text-gray-400'}`}>
                <span className={s.red ? 'text-red-400' : ''}>{s.symbol}</span>
                <span className="text-xs ml-1">{left}</span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-7 gap-1 justify-items-center">
          {CARD_KEYS.filter(k => k[0] === suit).map(key => (
            <button key={key} onClick={() => onPick(key)} disabled={used.has(key)} aria-label={`选择 ${key}`}
              className="disabled:opacity-20">
              <PlayingCard cardKey={key} size="sm" />
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
const COUNT_OPTIONS = [
  { value: 13, label: '13张' },
  { value: 26, label: '26张' },
  { value: 52, label: '1副' },
  { value: 104, label: '2副' },
  { value: 208, label: '4副' },
]
const TIME_OPTIONS = [120, 300, 600, 1800, 3600]

/** Splits every deck into groups of size cards; a group never spans two decks. */
function groupDecks(decks, size) {
  return decks.flatMap((deck, d) => {
    const groups = []
    for (let i = 0; i < deck.length; i += size) groups.push({ deck: d, start: i, cards: deck.slice(i, i + size) })
    return groups
  })
}

function minutesLabel(seconds) {
  return `${seconds / 60}分钟`
}

/** Loci needed when each group of cards goes on one locus (groups restart at every deck). */
function cardLociNeeded(count, group) {
  return count <= 52 ? lociNeeded(count, group) : (count / 52) * lociNeeded(52, group)
}

export default function CardMemorization() {
  const [config, setConfig] = usePersistentState('cards.config',
    { mode: TRAIN_MODES.PRACTICE, count: 52, group: 1, memorizeTime: 300, palaceId: null })
  const [decks, setDecks] = useState([])
  const [groupIndex, setGroupIndex] = useState(0)
  const [answers, setAnswers] = useState([])
  const [recallDeck, setRecallDeck] = useState(0)
  const [images, setImages] = useState({})
  const [reviewState, setReviewState] = useState('idle')
  const session = useTrainingSession({ moduleType: 'CARDS', onRecallTimeout: () => submit() })
  const palace = usePalaceRoute(config.palaceId)
  const isCompetition = config.mode === TRAIN_MODES.COMPETITION
  const group = config.group
  const groups = groupDecks(decks, group)

  const start = () => {
    palace.begin()
    const dealt = dealDecks(isCompetition ? COMPETITION.count : config.count)
    setDecks(dealt)
    setAnswers(dealt.map(() => []))
    setGroupIndex(0)
    setRecallDeck(0)
    setReviewState('idle')
    // Card images are only needed for the results; a failure just hides them
    CARD_CODES.load()
      .then(codes => setImages(Object.fromEntries(codes.map(c => [c.key, c.name]))))
      .catch(() => setImages({}))
    session.start(isCompetition
      ? { memorizeSeconds: COMPETITION.memorizeSeconds, recallSeconds: COMPETITION.recallSeconds, mode: config.mode }
      : { memorizeSeconds: config.memorizeTime, mode: config.mode })
  }

  const step = (delta) => setGroupIndex(i => Math.min(Math.max(0, i + delta), Math.max(0, groups.length - 1)))

  useEffect(() => {
    if (session.phase !== PHASES.MEMORIZE) return
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  })

  const place = (key) => setAnswers(prev => prev.map((deck, i) =>
    i === recallDeck && deck.length < decks[i].length && !deck.includes(key) ? [...deck, key] : deck))
  const remove = (index) => setAnswers(prev => prev.map((deck, i) =>
    i === recallDeck ? deck.filter((_, k) => k !== index) : deck))

  const submit = () => {
    const speed = session.mode === TRAIN_MODES.COMPETITION
    const graded = scoreCards(decks, answers, { speed })
    const lociReport = palace.route
      ? attributeToLoci(gradedRowItems(decks, answers, graded.decks, { perLocus: group, rowAligned: true }), palace.route.loci)
      : []
    palace.record(lociReport)
    session.finish({
      accuracyRate: graded.totalCards > 0 ? graded.correctCards / graded.totalCards : 0,
      totalItems: graded.totalCards,
      score: graded.score,
      graded,
      decks,
      answers,
      lociReport,
    })
  }

  const addMissedToReview = async (missed) => {
    setReviewState('saving')
    try {
      await CARD_CODES.postReview(missed.map(key => ({ key, rating: 3, responseMs: 0 })))
      await CARD_CODES.postWeights(missed.map(key => ({ key, delta: 3 })))
      setReviewState('done')
    } catch {
      setReviewState('idle')
    }
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">扑克记忆</h2>
        <p className="text-gray-400 mb-8">按顺序记住洗乱的牌，回忆时从牌堆中依次选出</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />
          {isCompetition ? (
            <div className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4 space-y-1">
              <p>快速扑克：1 副牌，最多记忆 5 分钟（记完可提前结束，记录用时），回忆 5 分钟。</p>
              <p>得分为从第一张开始、遇到第一个错误之前答对的张数；全对时比较记忆用时。</p>
            </div>
          ) : (
            <>
              <OptionGroup label="张数" value={config.count} onChange={count => setConfig(c => ({ ...c, count }))} options={COUNT_OPTIONS} />
              <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
                options={TIME_OPTIONS.map(t => ({ value: t, label: minutesLabel(t) }))} />
            </>
          )}
          <OptionGroup label="每次显示" value={group} onChange={g => setConfig(c => ({ ...c, group: g }))}
            options={[1, 2, 3].map(n => ({ value: n, label: `${n}张` }))} />
          <p className="text-xs text-gray-500">
            每次显示 2 或 3 张，对应“一个地点桩放 2 / 3 张牌”的记法。多副牌时按副计分：整副全对得满分，错 1 张得一半。
          </p>
          <PalacePicker palaces={palace.palaces} palaceId={config.palaceId}
            onChange={palaceId => setConfig(c => ({ ...c, palaceId }))}
            needed={cardLociNeeded(isCompetition ? COMPETITION.count : config.count, group)} />
          <PrimaryButton onClick={start} className="w-full text-lg">开始训练</PrimaryButton>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE) {
    const current = groups[groupIndex]
    const total = decks.reduce((sum, d) => sum + d.length, 0)
    const deckOffset = decks.slice(0, current.deck).reduce((sum, d) => sum + d.length, 0)
    const first = deckOffset + current.start + 1
    const last = first + current.cards.length - 1
    return (
      <div className="flex flex-col items-center h-full p-8">
        <div className="w-full max-w-2xl">
          <PhaseHeader title="记忆阶段" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
        </div>
        <div className="flex justify-between w-full max-w-md mb-2 text-sm text-gray-400">
          <span>
            第 <span className="text-cyan-400 font-bold">{first}{last > first ? `–${last}` : ''}</span> / {total} 张
          </span>
          {decks.length > 1 && <span>第 {current.deck + 1} / {decks.length} 副</span>}
        </div>
        <div className="w-full max-w-md bg-gray-800 rounded-full h-2 mb-10">
          <div className="bg-cyan-500 h-2 rounded-full transition-all" style={{ width: `${(last / total) * 100}%` }} />
        </div>
        {palace.route && <LocusBadge route={palace.route} index={groupIndex} className="mb-6 -mt-4 text-base" />}

        <div className="flex flex-wrap justify-center gap-4 mb-8" aria-label="当前的牌">
          {current.cards.map((key, i) => (
            <PlayingCard key={`${groupIndex}-${i}`} cardKey={key} size={group >= 3 ? 'md' : 'lg'} className="border-4 rounded-2xl shadow-2xl" />
          ))}
        </div>
        <div className="flex gap-4 mb-4">
          <button onClick={() => step(-1)} disabled={groupIndex === 0}
            className="px-6 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-40 rounded-lg text-white transition-colors">
            ← 上一组
          </button>
          <button onClick={() => step(1)} disabled={groupIndex >= groups.length - 1}
            className="px-6 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-40 rounded-lg text-white transition-colors">
            下一组 →
          </button>
        </div>
        <p className="text-gray-500 text-sm">使用 ← → 方向键切牌</p>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    const deck = decks[recallDeck]
    const answer = answers[recallDeck]
    const used = new Set(answer)
    return (
      <div className="flex flex-col h-full p-6 overflow-auto">
        <PhaseHeader title="回忆阶段 - 按顺序选牌" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />

        {decks.length > 1 && (
          <div className="flex gap-2 mb-4">
            {decks.map((d, i) => (
              <button key={i} onClick={() => setRecallDeck(i)}
                className={`px-4 py-1.5 rounded-lg text-sm ${i === recallDeck ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}>
                第 {i + 1} 副 · {answers[i].length}/{d.length}
              </button>
            ))}
          </div>
        )}

        <div className="mb-6">
          <p className="text-sm text-gray-400 mb-2">你的牌序（已放置 {answer.length}/{deck.length}，点击已放置的牌可以移除）：</p>
          <div className="flex flex-wrap gap-1 min-h-[80px] bg-gray-900/50 rounded-xl p-3 border border-gray-800">
            {answer.map((key, i) => (
              <button key={key} onClick={() => remove(i)} className="relative" aria-label={`移除第 ${i + 1} 张`}>
                <span className="absolute -top-1 -left-1 text-[10px] bg-gray-700 rounded-full w-4 h-4 flex items-center justify-center text-gray-300">{i + 1}</span>
                <PlayingCard cardKey={key} size="sm" className="hover:border-red-500" />
              </button>
            ))}
            {answer.length < deck.length && (
              <div className="w-12 h-16 rounded-lg border-2 border-dashed border-gray-700 flex items-center justify-center text-gray-600 text-xs">
                {answer.length + 1}
              </div>
            )}
          </div>
        </div>

        <div>
          <p className="text-sm text-gray-400 mb-2">牌堆（点击添加到末尾）：</p>
          {PHONE ? <SuitTabPicker used={used} onPick={place} /> : SUITS.map(suit => (
            <div key={suit.letter} className="flex flex-wrap gap-1 mb-2">
              {CARD_KEYS.filter(k => k[0] === suit.letter).map(key => (
                <button key={key} onClick={() => place(key)} disabled={used.has(key)} aria-label={`选择 ${key}`}
                  className="disabled:opacity-30">
                  <PlayingCard cardKey={key} size="sm" className="hover:border-cyan-500" />
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    )
  }

  const { result } = session
  if (session.phase === PHASES.RESULTS && result) {
    const { graded } = result
    const competition = result.mode === TRAIN_MODES.COMPETITION
    const perfect = graded.correctCards === graded.totalCards
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">扑克记忆结果{competition ? '（快速扑克）' : ''}</h2>
        <StatCards items={[
          { label: competition ? '得分（首错前张数）' : '得分（按副计分）', value: result.score, color: 'text-yellow-400' },
          { label: '正确/总数', value: `${graded.correctCards}/${graded.totalCards}`, color: 'text-blue-400' },
          { label: '正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-green-400' },
          { label: perfect ? '全对 · 记忆用时' : '记忆用时', value: `${result.memorizeSeconds}s`, color: perfect ? 'text-green-300' : 'text-gray-200' },
        ]} />
        <LociReport route={palace.route} report={result.lociReport} itemLabel="张" />

        {graded.missed.length > 0 && (
          <div className="flex items-center gap-3 mb-6">
            <span className="text-sm text-gray-400">错了 {graded.missed.length} 张牌</span>
            <button onClick={() => addMissedToReview(graded.missed)} disabled={reviewState !== 'idle'}
              className="px-4 py-2 bg-orange-700 hover:bg-orange-600 disabled:bg-gray-700 disabled:text-gray-400 rounded-lg text-white text-sm font-medium transition-colors">
              {reviewState === 'done' ? '已加入扑克编码复习 ✓' : reviewState === 'saving' ? '保存中...' : '错牌加入扑克编码复习'}
            </button>
          </div>
        )}

        <div className="w-full max-w-3xl space-y-6 mb-8">
          {result.decks.map((deck, d) => {
            const length = graded.decks[d].length
            if (length === 0 && competition) return null
            return (
              <div key={d}>
                {result.decks.length > 1 && (
                  <h3 className="text-sm text-gray-400 mb-2">第 {d + 1} 副 · 得分 {graded.decks[d].score}</h3>
                )}
                <div className="grid grid-cols-1 gap-1">
                  {deck.map((key, i) => {
                    const given = result.answers[d][i]
                    const correct = given === key
                    // Cards after the last one written were not attempted: not scored as misses, shown neutral
                    const skipped = i >= length
                    return (
                      <div key={i} className={`flex items-center gap-3 px-3 py-1 rounded ${correct ? 'bg-green-900/20' : skipped ? 'bg-gray-900/60' : 'bg-red-900/20'}`}>
                        <span className="text-gray-500 font-mono w-8 text-right text-sm">{i + 1}</span>
                        <span className="w-12">
                          {given ? <CardLabel cardKey={given} className={correct ? '' : 'line-through'} /> : <span className="text-gray-600">{skipped ? '未作答' : '(空)'}</span>}
                        </span>
                        {!correct && (
                          <span className="text-gray-400 text-sm flex-1 min-w-0 truncate">
                            → <CardLabel cardKey={key} />
                            {images[key] && <span className="ml-2 text-orange-300">{images[key]}</span>}
                            {given && images[given] && <span className="ml-2 text-gray-500">（你写的是 {images[given]}）</span>}
                          </span>
                        )}
                        <span className={`ml-auto ${skipped ? 'text-gray-600' : ''}`}>{correct ? '✓' : skipped ? '–' : '✗'}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        <PrimaryButton onClick={session.reset}>重新开始</PrimaryButton>
      </div>
    )
  }

  return null
}
