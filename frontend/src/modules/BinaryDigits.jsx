import { useState } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { GradedRows, MemorizeRows, RecallRows } from '../components/DigitSheet'
import { LociReport, PalacePicker, RowLociBadges, RowLociRange } from '../components/palace/PalaceTraining'
import { usePalaceRoute } from '../hooks/usePalaceRoute'
import { attributeToLoci, gradedRowItems, lociNeeded } from '../utils/loci'
import { scoreRows } from '../utils/scoring'

const ROW_LENGTH = 30
const GROUP = 3
const BINARY_DIGIT = /^[01]$/
// 6 bits = two 0-7 digits = one two-digit image of the number system
const PER_LOCUS_OPTIONS = [3, 6, 9, 12].map(n => ({ value: n, label: `${n}位` }))
// WMC 5-minute binary: 5 min memorize, 15 min recall, rows of 30 digits.
// The sheet has more rows than anyone can finish so it never limits the score.
const COMPETITION = { rows: 40, memorizeSeconds: 300, recallSeconds: 900 }

function generateRows(count) {
  return Array.from({ length: count }, () =>
    Array.from({ length: ROW_LENGTH }, () => (Math.random() < 0.5 ? '0' : '1')).join(''))
}

export default function BinaryDigits() {
  const [config, setConfig] = usePersistentState('binaryDigits.config',
    { mode: TRAIN_MODES.PRACTICE, rows: 2, memorizeTime: 120, palaceId: null, perLocus: 6 })
  const [rows, setRows] = useState([])
  const [answers, setAnswers] = useState([])
  const session = useTrainingSession({ moduleType: 'BINARY', onRecallTimeout: () => submit() })
  const palace = usePalaceRoute(config.palaceId)
  const isCompetition = config.mode === TRAIN_MODES.COMPETITION
  const rowCount = isCompetition ? COMPETITION.rows : config.rows
  const perLocus = config.perLocus

  const start = () => {
    palace.begin()
    setRows(generateRows(rowCount))
    setAnswers(new Array(rowCount).fill(''))
    session.start(isCompetition
      ? { memorizeSeconds: COMPETITION.memorizeSeconds, recallSeconds: COMPETITION.recallSeconds, mode: config.mode }
      : { memorizeSeconds: config.memorizeTime, mode: config.mode })
  }

  const submit = () => {
    const graded = scoreRows(rows, answers)
    // In competition the sheet is deliberately oversized, so accuracy is measured on what was attempted
    const totalItems = session.mode === TRAIN_MODES.COMPETITION ? graded.attemptedItems : graded.totalItems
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
      lociReport,
    })
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">二进制数字</h2>
        <p className="text-gray-400 mb-8">按顺序记忆 0/1 序列，每行 {ROW_LENGTH} 位，回忆时按行写出</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />

          {isCompetition ? (
            <div className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4 space-y-1">
              <p>记忆 5 分钟，回忆 15 分钟，共 {COMPETITION.rows} 行。</p>
              <p>按行计分：整行全对得 {ROW_LENGTH} 分，错 1 位得 {ROW_LENGTH / 2} 分，错 2 位及以上得 0 分；最后一行只按已填部分计分。</p>
            </div>
          ) : (
            <>
              <OptionGroup label="行数" value={config.rows} onChange={n => setConfig(c => ({ ...c, rows: n }))}
                options={[1, 2, 5, 10, 20].map(n => ({ value: n, label: `${n}行` }))} />
              <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
                options={[60, 120, 300, 600].map(t => ({ value: t, label: `${t / 60}分钟` }))} />
            </>
          )}

          <p className="text-xs text-gray-500">提示：每 {GROUP} 位一组，可以转换成 0–7 的数字，再用数字编码记忆。</p>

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
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title="记忆阶段" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
          <p className="text-xs text-gray-500 mb-3">
            点击某一行可以高亮，帮助定位当前进度{palace.route ? `；每个地点放 ${perLocus} 位，高亮行下方列出这一行用到的地点` : ''}。
          </p>
          <MemorizeRows rows={rows} group={GROUP}
            rowAside={palace.route ? (i) => <RowLociRange row={i} rowLength={ROW_LENGTH} perLocus={perLocus} /> : undefined}
            rowDetail={palace.route ? (i) => <RowLociBadges route={palace.route} row={i} rowLength={ROW_LENGTH} perLocus={perLocus} /> : undefined} />
        </div>
      </div>
    )
  }

  if (session.phase === PHASES.RECALL) {
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <div className="w-full max-w-3xl">
          <PhaseHeader title="回忆阶段 - 按行写出 0/1" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />
          <p className="text-xs text-gray-500 mb-3">只能输入 0 和 1；一行写满会自动跳到下一行，回车也可以换行。</p>
          <div className="mb-6">
            <RecallRows answers={answers} rowLength={ROW_LENGTH} allowed={BINARY_DIGIT} onChange={setAnswers} />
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
    const perfectRows = graded.rows.filter(r => r.attempted && r.errors === 0 && r.length === ROW_LENGTH).length
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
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

        <div className="w-full max-w-3xl mb-8">
          <GradedRows expected={result.expected} answers={result.answers} graded={graded} group={GROUP}
            onlyAttempted={result.mode === TRAIN_MODES.COMPETITION} />
        </div>

        <PrimaryButton onClick={session.reset}>重新开始</PrimaryButton>
      </div>
    )
  }

  return null
}
