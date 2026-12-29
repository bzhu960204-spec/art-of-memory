import { useState } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { GradedRows, MemorizeRows, RecallRows } from '../components/DigitSheet'
import { LociReport, PalacePicker, RowLociBadges, RowLociRange } from '../components/palace/PalaceTraining'
import { usePalaceRoute } from '../hooks/usePalaceRoute'
import { scoreRows } from '../utils/scoring'
import { attributeToLoci, gradedRowItems, lociNeeded } from '../utils/loci'
import NumberMemory from './NumberMemory'

const ROW_LENGTH = 40
const DIGIT = /^\d$/
const PER_LOCUS_OPTIONS = [2, 3, 4, 6, 8].map(n => ({ value: n, label: `${n}位` }))
const FORMATS = [
  { value: 'SPEED', label: '⚡ 快速数字' },
  { value: 'MARATHON', label: '🏃 马拉松' },
  { value: 'SPRINT', label: '🎯 冲刺' },
]
// WMC speed numbers: 5 min memorize, 15 min recall, rows of 40. The sheet is larger than anyone can finish.
const SPEED_COMPETITION = { rows: 25, memorizeSeconds: 300, recallSeconds: 900 }
// Marathon (hour numbers style): recall time is twice the memorize time, about 100 digits per minute on the sheet
const MARATHON_MINUTES = [15, 30, 60]
const marathonRows = minutes => Math.min(150, minutes * 3)

function generateRows(count) {
  return Array.from({ length: count }, () =>
    Array.from({ length: ROW_LENGTH }, () => Math.floor(Math.random() * 10)).join(''))
}

function FormatTabs({ format, onChange }) {
  return (
    <div className="flex gap-2 justify-center">
      {FORMATS.map(f => (
        <button key={f.value} onClick={() => onChange(f.value)}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            format === f.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
          }`}>
          {f.label}
        </button>
      ))}
    </div>
  )
}

function RowNumbers({ format, tabs }) {
  const [config, setConfig] = usePersistentState('numbers.config',
    { mode: TRAIN_MODES.PRACTICE, rows: 5, memorizeTime: 300, marathonMinutes: 15, group: 2, palaceId: null, perLocus: 4 })
  const [rows, setRows] = useState([])
  const [answers, setAnswers] = useState([])
  const session = useTrainingSession({ moduleType: 'NUMBERS', onRecallTimeout: () => submit() })
  const palace = usePalaceRoute(config.palaceId)
  const marathon = format === 'MARATHON'
  const isCompetition = !marathon && config.mode === TRAIN_MODES.COMPETITION
  // Large sheets are only partly attempted, so accuracy is measured on what was attempted
  const oversized = marathon || isCompetition
  const rowCount = marathon ? marathonRows(config.marathonMinutes) : isCompetition ? SPEED_COMPETITION.rows : config.rows
  const perLocus = config.perLocus

  const start = () => {
    let timing
    if (marathon) {
      timing = { memorizeSeconds: config.marathonMinutes * 60, recallSeconds: config.marathonMinutes * 120, mode: TRAIN_MODES.PRACTICE }
    } else if (isCompetition) {
      timing = { memorizeSeconds: SPEED_COMPETITION.memorizeSeconds, recallSeconds: SPEED_COMPETITION.recallSeconds, mode: TRAIN_MODES.COMPETITION }
    } else {
      timing = { memorizeSeconds: config.memorizeTime, mode: TRAIN_MODES.PRACTICE }
    }
    palace.begin()
    setRows(generateRows(rowCount))
    setAnswers(new Array(rowCount).fill(''))
    session.start(timing)
  }

  const submit = () => {
    const graded = scoreRows(rows, answers)
    const totalItems = oversized ? graded.attemptedItems : graded.totalItems
    const lociReport = palace.route
      ? attributeToLoci(gradedRowItems(rows, answers, graded.rows, { perLocus }), palace.route.loci)
      : []
    palace.record(lociReport)
    session.finish({
      accuracyRate: totalItems > 0 ? graded.correctItems / totalItems : 0,
      totalItems,
      score: graded.score,
      graded,
      expected: rows,
      answers,
      oversized,
      lociReport,
    })
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">数字记忆</h2>
        <p className="text-gray-400 mb-6">随机数字每行 {ROW_LENGTH} 位，按行回忆，按比赛规则逐行计分</p>
        <div className="mb-6">{tabs}</div>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          {marathon ? (
            <>
              <OptionGroup label="记忆时间" value={config.marathonMinutes} onChange={m => setConfig(c => ({ ...c, marathonMinutes: m }))}
                options={MARATHON_MINUTES.map(m => ({ value: m, label: `${m}分钟` }))} />
              <p className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4">
                试卷共 {marathonRows(config.marathonMinutes)} 行（{marathonRows(config.marathonMinutes) * ROW_LENGTH} 位），回忆时间为记忆时间的 2 倍。
                60 分钟即世界脑力锦标赛“马拉松数字”的时长。
              </p>
            </>
          ) : (
            <>
              <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />
              {isCompetition ? (
                <div className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4 space-y-1">
                  <p>记忆 5 分钟，回忆 15 分钟，共 {SPEED_COMPETITION.rows} 行（{SPEED_COMPETITION.rows * ROW_LENGTH} 位）。</p>
                  <p>按行计分：整行全对得 {ROW_LENGTH} 分，错 1 位得 {ROW_LENGTH / 2} 分，错 2 位及以上得 0 分；最后一行只按已填部分计分。</p>
                </div>
              ) : (
                <>
                  <OptionGroup label="行数" value={config.rows} onChange={n => setConfig(c => ({ ...c, rows: n }))}
                    options={[1, 2, 5, 10, 25].map(n => ({ value: n, label: `${n}行` }))} />
                  <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
                    options={[60, 120, 300, 600].map(t => ({ value: t, label: `${t / 60}分钟` }))} />
                </>
              )}
            </>
          )}

          <OptionGroup label="分组显示" value={config.group} onChange={group => setConfig(c => ({ ...c, group }))}
            options={[{ value: 2, label: '2位（物品编码）' }, { value: 3, label: '3位' }, { value: 4, label: '4位' }]} />

          <PalacePicker palaces={palace.palaces} palaceId={config.palaceId}
            onChange={palaceId => setConfig(c => ({ ...c, palaceId }))}
            needed={lociNeeded(rowCount * ROW_LENGTH, perLocus)}
            perLocus={{ label: '每个地点放', value: perLocus, options: PER_LOCUS_OPTIONS,
              onChange: n => setConfig(c => ({ ...c, perLocus: n })) }} />

          <PrimaryButton onClick={start} className="w-full text-lg">开始训练</PrimaryButton>
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.MEMORIZE) {
    return (
      <div className="flex flex-col items-center p-6">
        <div className="w-full max-w-4xl">
          <PhaseHeader title="记忆阶段" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
          <p className="text-xs text-gray-500 mb-3">
            点击某一行可以高亮，帮助定位当前进度{palace.route ? `；每个地点放 ${perLocus} 位，高亮行下方列出这一行用到的地点` : ''}。
          </p>
          <MemorizeRows rows={rows} group={config.group}
            rowAside={palace.route ? (i) => <RowLociRange row={i} rowLength={ROW_LENGTH} perLocus={perLocus} /> : undefined}
            rowDetail={palace.route ? (i) => <RowLociBadges route={palace.route} row={i} rowLength={ROW_LENGTH} perLocus={perLocus} /> : undefined} />
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center p-6">
        <div className="w-full max-w-4xl">
          <PhaseHeader title="回忆阶段 - 按行写出数字" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />
          <p className="text-xs text-gray-500 mb-3">只能输入数字；一行写满会自动跳到下一行，回车也可以换行。</p>
          <div className="mb-6">
            <RecallRows answers={answers} rowLength={ROW_LENGTH} allowed={DIGIT} onChange={setAnswers} />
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
    const perfectRows = result.graded.rows.filter(r => r.attempted && r.errors === 0 && r.length === ROW_LENGTH).length
    return (
      <div className="flex flex-col items-center p-6">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">
          训练结果{result.mode === TRAIN_MODES.COMPETITION ? '（比赛模式）' : ''}
        </h2>
        <StatCards items={[
          { label: '得分', value: result.score, color: 'text-yellow-400' },
          { label: '逐位正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-green-400' },
          { label: '全对行数', value: perfectRows, color: 'text-blue-400' },
          { label: '记忆用时', value: `${result.memorizeSeconds}s`, color: 'text-gray-200' },
        ]} />
        <LociReport route={palace.route} report={result.lociReport} itemLabel="位" />
        <div className="w-full max-w-4xl mb-8">
          <GradedRows expected={result.expected} answers={result.answers} graded={result.graded} group={config.group}
            onlyAttempted={result.oversized} />
        </div>
        <PrimaryButton onClick={session.reset}>重新开始</PrimaryButton>
      </div>
    )
  }

  return null
}

/** Numbers: speed numbers and marathon (row sheets, competition scoring) plus the self-paced sprint. */
export default function NumbersTrainer() {
  const [format, setFormat] = usePersistentState('numbers.format', 'SPEED')
  const tabs = <FormatTabs format={format} onChange={setFormat} />

  if (format === 'SPRINT') {
    return (
      <div className="h-full flex flex-col">
        <div className="pt-6 shrink-0">{tabs}</div>
        <div className="flex-1 min-h-0"><NumberMemory /></div>
      </div>
    )
  }
  return (
    <div className="h-full overflow-auto">
      <RowNumbers key={format} format={format} tabs={tabs} />
    </div>
  )
}
