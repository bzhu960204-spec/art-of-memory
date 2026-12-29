import { useState, useRef } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { LociReport, LocusBadge, PalacePicker } from '../components/palace/PalaceTraining'
import { usePalaceRoute } from '../hooks/usePalaceRoute'
import { attributeToLoci, gradedRowItems, lociNeeded } from '../utils/loci'
import { scoreRows } from '../utils/scoring'

const COLUMN = 20
// WMC style random words: 5 min memorize, 15 min recall, columns of 20, more words than anyone can finish
const COMPETITION = { count: 150, memorizeSeconds: 300, recallSeconds: 900 }
const STYLES = [{ value: 'LIST', label: '📋 列表' }, { value: 'FLASH', label: '⚡ 闪现' }]

const normalize = (w) => (w ?? '').trim().toLowerCase()
const sameWord = (a, b) => normalize(a) === normalize(b)

function toColumns(list) {
  const columns = []
  for (let i = 0; i < list.length; i += COLUMN) columns.push(list.slice(i, i + COLUMN))
  return columns
}

export default function WordsRecall() {
  const [config, setConfig] = usePersistentState('words.v2.config',
    { mode: TRAIN_MODES.PRACTICE, style: 'LIST', count: 40, memorizeTime: 120, interval: 2, palaceId: null, perLocus: 2 })
  const [words, setWords] = useState([])
  const [answers, setAnswers] = useState([])
  const [flashInterval, setFlashInterval] = useState(0)
  const inputRefs = useRef([])
  const session = useTrainingSession({ moduleType: 'WORDS', onRecallTimeout: () => submit() })
  const palace = usePalaceRoute(config.palaceId)
  const isCompetition = config.mode === TRAIN_MODES.COMPETITION
  const flash = !isCompetition && config.style === 'FLASH'
  const perLocus = config.perLocus

  const start = async () => {
    const count = isCompetition ? COMPETITION.count : config.count
    let list
    try {
      list = await api.getWordsRandom(count, true)
    } catch {
      return
    }
    palace.begin()
    setWords(list)
    setAnswers(new Array(list.length).fill(''))
    setFlashInterval(flash ? config.interval : 0)
    if (isCompetition) {
      session.start({ memorizeSeconds: COMPETITION.memorizeSeconds, recallSeconds: COMPETITION.recallSeconds, mode: config.mode })
    } else {
      session.start({ memorizeSeconds: flash ? list.length * config.interval : config.memorizeTime, mode: config.mode })
    }
  }

  const submit = () => {
    const graded = scoreRows(toColumns(words), toColumns(answers), { equals: sameWord })
    // The competition list is deliberately long, so accuracy is measured on what was attempted
    const totalItems = session.mode === TRAIN_MODES.COMPETITION ? graded.attemptedItems : graded.totalItems
    const lociReport = palace.route
      ? attributeToLoci(gradedRowItems(toColumns(words), toColumns(answers), graded.rows, { perLocus, equals: sameWord }), palace.route.loci)
      : []
    palace.record(lociReport)
    session.finish({
      accuracyRate: totalItems > 0 ? graded.correctItems / totalItems : 0,
      totalItems,
      score: graded.score,
      graded,
      words,
      answers,
      lociReport,
    })
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">随机词汇</h2>
        <p className="text-gray-400 mb-8">按顺序记住词语（以具体名词为主，夹杂少量抽象词和动词），回忆时按顺序写出</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />
          {isCompetition ? (
            <div className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4 space-y-1">
              <p>记忆 5 分钟，回忆 15 分钟，共 {COMPETITION.count} 个词，每列 {COLUMN} 个。</p>
              <p>按列计分：整列全对得 {COLUMN} 分，错 1 个得 {COLUMN / 2} 分，错 2 个及以上得 0 分；最后一列只按已填部分计分。</p>
            </div>
          ) : (
            <>
              <OptionGroup label="展示方式" value={config.style} onChange={style => setConfig(c => ({ ...c, style }))} options={STYLES} />
              <OptionGroup label="词语数量" value={config.count} onChange={count => setConfig(c => ({ ...c, count }))}
                options={[20, 40, 60, 100].map(n => ({ value: n, label: `${n}个` }))} />
              {flash ? (
                <OptionGroup label="每个词停留" value={config.interval} onChange={interval => setConfig(c => ({ ...c, interval }))}
                  options={[1, 2, 3].map(n => ({ value: n, label: `${n}秒` }))} />
              ) : (
                <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
                  options={[60, 120, 300, 600].map(t => ({ value: t, label: `${t / 60}分钟` }))} />
              )}
            </>
          )}
          <PalacePicker palaces={palace.palaces} palaceId={config.palaceId}
            onChange={palaceId => setConfig(c => ({ ...c, palaceId }))}
            needed={lociNeeded(isCompetition ? COMPETITION.count : config.count, perLocus)}
            perLocus={{ label: '每个地点放', value: perLocus, options: [1, 2, 3].map(n => ({ value: n, label: `${n}个词` })),
              onChange: n => setConfig(c => ({ ...c, perLocus: n })) }} />
          <PrimaryButton onClick={start} className="w-full text-lg">开始训练</PrimaryButton>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE && flashInterval > 0) {
    const elapsed = words.length * flashInterval - session.memorizeRemaining
    const index = Math.min(words.length - 1, Math.floor(elapsed / flashInterval))
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <div className="text-sm text-gray-400 mb-4">{index + 1} / {words.length}</div>
        <div className="w-full max-w-md bg-gray-800 rounded-full h-2 mb-12">
          <div className="bg-cyan-500 h-2 rounded-full transition-all duration-300" style={{ width: `${((index + 1) / words.length) * 100}%` }} />
        </div>
        <div className="text-7xl font-bold text-white">{words[index]}</div>
        {palace.route
          ? <LocusBadge route={palace.route} index={Math.floor(index / perLocus)} className="mt-8 text-base" />
          : <p className="text-gray-500 mt-8 text-sm">专注记忆，将词语挂载到你的记忆桩上</p>}
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-5xl">
          <PhaseHeader title="记忆阶段 - 按列从上到下" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
          <div className="flex flex-wrap gap-4">
            {toColumns(words).map((column, c) => (
              <div key={c} className="bg-gray-900 rounded-xl border border-gray-800 p-3 w-44">
                <div className="text-xs text-gray-500 mb-2">第 {c + 1} 列</div>
                {column.map((word, k) => {
                  const i = c * COLUMN + k
                  const locus = palace.route && i % perLocus === 0 ? palace.route.loci[i / perLocus] : null
                  return (
                    <div key={k}>
                      {locus && <div className="text-[11px] text-amber-300/80 pl-10 pt-1 truncate">📍{i / perLocus + 1} {locus.name}</div>}
                      <div className="flex gap-2 py-0.5">
                        <span className="text-gray-600 font-mono text-xs w-8 text-right pt-1">{i + 1}</span>
                        <span className="text-white text-lg">{word}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-5xl">
          <PhaseHeader title="回忆阶段 - 按顺序写出词语" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />
          <p className="text-xs text-gray-500 mb-3">回车跳到下一个；想不起来的可以留空，继续往后写。</p>
          <div className="flex flex-wrap gap-4 mb-6">
            {toColumns(answers).map((column, c) => (
              <div key={c} className="bg-gray-900 rounded-xl border border-gray-800 p-3 w-48">
                <div className="text-xs text-gray-500 mb-2">第 {c + 1} 列</div>
                {column.map((value, k) => {
                  const i = c * COLUMN + k
                  return (
                    <div key={k} className="flex items-center gap-2 py-0.5">
                      <span className="text-gray-600 font-mono text-xs w-8 text-right">{i + 1}</span>
                      <input
                        ref={el => { inputRefs.current[i] = el }}
                        aria-label={`第 ${i + 1} 个词`}
                        value={value}
                        autoFocus={i === 0}
                        onChange={e => setAnswers(prev => prev.map((a, j) => (j === i ? e.target.value : a)))}
                        onKeyDown={e => { if (e.key === 'Enter') inputRefs.current[i + 1]?.focus() }}
                        className="flex-1 min-w-0 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-white focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  )
                })}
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
    const { graded } = result
    const answerColumns = toColumns(result.answers)
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">训练结果{result.mode === TRAIN_MODES.COMPETITION ? '（比赛模式）' : ''}</h2>
        <StatCards items={[
          { label: '得分', value: result.score, color: 'text-yellow-400' },
          { label: '正确词数', value: graded.correctItems, color: 'text-green-400' },
          { label: '正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-blue-400' },
          { label: '记忆用时', value: `${result.memorizeSeconds}s`, color: 'text-gray-200' },
        ]} />
        <LociReport route={palace.route} report={result.lociReport} itemLabel="个词" />
        <div className="flex flex-wrap gap-4 justify-center w-full max-w-5xl mb-8">
          {toColumns(result.words).map((column, c) => {
            const r = graded.rows[c]
            if (result.mode === TRAIN_MODES.COMPETITION && !r.attempted) return null
            return (
              <div key={c} className="bg-gray-900 rounded-xl border border-gray-800 p-3 w-56">
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-gray-500">第 {c + 1} 列</span>
                  <span className={r.score === column.length ? 'text-green-400' : r.score > 0 ? 'text-yellow-400' : 'text-red-400'}>{r.score} 分</span>
                </div>
                {column.map((word, k) => {
                  const given = answerColumns[c]?.[k] ?? ''
                  const checked = k < r.length
                  const correct = sameWord(word, given)
                  return (
                    <div key={k} className="flex items-center gap-2 py-0.5 text-sm">
                      <span className={`w-4 ${!checked ? 'text-gray-600' : correct ? 'text-green-400' : 'text-red-400'}`}>{!checked ? '·' : correct ? '✓' : '✗'}</span>
                      <span className="text-white">{word}</span>
                      {checked && !correct && <span className="text-red-400 text-xs truncate">（{given || '空'}）</span>}
                    </div>
                  )
                })}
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
