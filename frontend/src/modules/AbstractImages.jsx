import { useState } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import { useTrainingSession, PHASES, TRAIN_MODES } from '../hooks/useTrainingSession'
import { ModeToggle, OptionGroup, PhaseHeader, PrimaryButton, StatCards } from '../components/TrainingUI'
import { AbstractImage } from '../components/AbstractImage'
import { LociReport, LocusBadge, PalacePicker } from '../components/palace/PalaceTraining'
import { usePalaceRoute } from '../hooks/usePalaceRoute'
import { createImageSpec } from '../utils/abstractImages'
import { attributeToLoci, imageRowItems } from '../utils/loci'
import { shuffle } from '../utils/random'
import { scoreImageRows } from '../utils/scoring'

const ROW_SIZE = 5
// WMC abstract images: 5 min memorize, 15 min recall; a wrong row costs a point
const COMPETITION = { rows: 30, memorizeSeconds: 300, recallSeconds: 900 }
// One image per locus, or a whole row (linked into a story) per locus
const PER_LOCUS_OPTIONS = [{ value: 1, label: '1个图形' }, { value: ROW_SIZE, label: `一行（${ROW_SIZE}个）` }]

/** Next free position for a click: the smallest original position not chosen yet in the row. */
function nextPosition(row) {
  for (let p = 0; p < ROW_SIZE; p++) if (!row.includes(p)) return p
  return null
}

export default function AbstractImages() {
  const [config, setConfig] = usePersistentState('images.config',
    { mode: TRAIN_MODES.PRACTICE, rows: 5, memorizeTime: 120, palaceId: null, perLocus: ROW_SIZE })
  const [rows, setRows] = useState([])
  // order[i][k]: original position of the k-th image shown in recall row i
  const [order, setOrder] = useState([])
  // answers[i][k]: original position the user gave the k-th shown image (null = not chosen yet)
  const [answers, setAnswers] = useState([])
  const session = useTrainingSession({ moduleType: 'IMAGES', onRecallTimeout: () => submit() })
  const palace = usePalaceRoute(config.palaceId)
  const isCompetition = config.mode === TRAIN_MODES.COMPETITION
  const rowCount = isCompetition ? COMPETITION.rows : config.rows
  const perLocus = config.perLocus
  const lociPerRow = Math.ceil(ROW_SIZE / perLocus)

  const start = () => {
    palace.begin()
    const count = rowCount
    setRows(Array.from({ length: count }, () => Array.from({ length: ROW_SIZE }, () => createImageSpec())))
    setOrder(Array.from({ length: count }, () => shuffle([...Array(ROW_SIZE).keys()])))
    setAnswers(Array.from({ length: count }, () => new Array(ROW_SIZE).fill(null)))
    session.start(isCompetition
      ? { memorizeSeconds: COMPETITION.memorizeSeconds, recallSeconds: COMPETITION.recallSeconds, mode: config.mode }
      : { memorizeSeconds: config.memorizeTime, mode: config.mode })
  }

  const choose = (rowIndex, k) => setAnswers(prev => prev.map((row, i) => {
    if (i !== rowIndex) return row
    const next = [...row]
    next[k] = row[k] != null ? null : nextPosition(row)
    return next
  }))

  const submit = () => {
    const competition = session.mode === TRAIN_MODES.COMPETITION
    const graded = scoreImageRows(order, answers, { penalty: competition })
    const totalItems = competition ? graded.attemptedImages : rows.length * ROW_SIZE
    const lociReport = palace.route
      ? attributeToLoci(imageRowItems(order, answers, graded.rows, perLocus), palace.route.loci)
      : []
    palace.record(lociReport)
    session.finish({
      accuracyRate: totalItems > 0 ? graded.correctImages / totalItems : 0,
      totalItems,
      score: graded.score,
      graded,
      rows,
      order,
      answers,
      lociReport,
    })
  }

  if (session.phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">抽象图形</h2>
        <p className="text-gray-400 mb-8">记住每行 {ROW_SIZE} 个图形的顺序；回忆时每行被打乱，按原来的顺序依次点击</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          <ModeToggle mode={config.mode} onChange={mode => setConfig(c => ({ ...c, mode }))} />
          {isCompetition ? (
            <div className="text-sm text-gray-400 bg-gray-800/60 rounded-lg p-4 space-y-1">
              <p>记忆 5 分钟，回忆 15 分钟，共 {COMPETITION.rows} 行。</p>
              <p>整行顺序全对得 {ROW_SIZE} 分；作答但有错的行扣 1 分；没作答的行不扣分，总分不低于 0。</p>
            </div>
          ) : (
            <>
              <OptionGroup label="行数" value={config.rows} onChange={n => setConfig(c => ({ ...c, rows: n }))}
                options={[2, 5, 10, 20].map(n => ({ value: n, label: `${n}行` }))} />
              <OptionGroup label="记忆时间" value={config.memorizeTime} onChange={t => setConfig(c => ({ ...c, memorizeTime: t }))}
                options={[60, 120, 300].map(t => ({ value: t, label: `${t / 60}分钟` }))} />
            </>
          )}
          <p className="text-xs text-gray-500">技巧：给每个图形一个联想（像什么、什么质感），再把每行串成一个小故事。</p>
          <PalacePicker palaces={palace.palaces} palaceId={config.palaceId}
            onChange={palaceId => setConfig(c => ({ ...c, palaceId }))}
            needed={rowCount * lociPerRow}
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
          <PhaseHeader title="记忆阶段 - 记住每行从左到右的顺序" remaining={session.memorizeRemaining} actionLabel="记完了" onAction={session.enterRecall} />
          <div className="space-y-3">
            {rows.map((row, i) => (
              <div key={i} className="flex items-center gap-4 bg-gray-900 px-4 py-3 rounded-xl border border-gray-800">
                <span className="text-gray-500 font-mono w-8 text-right">{i + 1}</span>
                <div className="flex gap-3 flex-nowrap">
                  {row.map((spec, k) => (
                    <div key={k} className="flex flex-col items-center gap-1">
                      <AbstractImage spec={spec} size={72} />
                      {palace.route && perLocus === 1 && (
                        <span className="text-[11px] text-amber-300/80 max-w-[72px] truncate">
                          📍{palace.route.loci[i * ROW_SIZE + k]?.name ?? '—'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                {palace.route && perLocus === ROW_SIZE && <LocusBadge route={palace.route} index={i} className="text-xs" />}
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
        <div className="w-full max-w-3xl">
          <PhaseHeader title="回忆阶段 - 按原来的顺序依次点击" remaining={session.recallRemaining} actionLabel="提交答案" onAction={submit} />
          <p className="text-xs text-gray-500 mb-3">每行先点原来排第 1 的图形，再点第 2 个……再次点击可以取消。</p>
          <div className="space-y-3 mb-6">
            {order.map((positions, i) => (
              <div key={i} className="flex items-center gap-4 bg-gray-900 px-4 py-3 rounded-xl border border-gray-800">
                <span className="text-gray-500 font-mono w-8 text-right">{i + 1}</span>
                <div className="flex gap-2 flex-nowrap">
                  {positions.map((original, k) => {
                    const chosen = answers[i][k]
                    return (
                      <button key={k} onClick={() => choose(i, k)} aria-label={`第 ${i + 1} 行第 ${k + 1} 个图形`}
                        className={`relative rounded-lg border-2 ${chosen != null ? 'border-cyan-500' : 'border-transparent hover:border-gray-600'}`}>
                        <AbstractImage spec={rows[i][original]} size={72} />
                        {chosen != null && (
                          <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-cyan-500 text-white text-sm font-bold flex items-center justify-center">
                            {chosen + 1}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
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
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">训练结果{result.mode === TRAIN_MODES.COMPETITION ? '（比赛模式）' : ''}</h2>
        <StatCards items={[
          { label: '得分', value: result.score, color: 'text-yellow-400' },
          { label: '全对行数', value: `${graded.correctRows}/${result.rows.length}`, color: 'text-green-400' },
          { label: '图形正确率', value: `${Math.round(result.accuracyRate * 100)}%`, color: 'text-blue-400' },
          { label: '记忆用时', value: `${result.memorizeSeconds}s`, color: 'text-gray-200' },
        ]} />
        <LociReport route={palace.route} report={result.lociReport} itemLabel="个图形" />
        <p className="text-xs text-gray-500 mb-3">每行按原来的顺序显示；角标是你给出的位置，红色表示错误。</p>
        <div className="w-full max-w-3xl space-y-3 mb-8">
          {result.rows.map((row, i) => {
            const r = graded.rows[i]
            if (result.mode === TRAIN_MODES.COMPETITION && !r.attempted) return null
            // Position the user gave each image, indexed by the image's original position
            const given = new Array(ROW_SIZE).fill(null)
            result.order[i].forEach((original, k) => { given[original] = result.answers[i][k] })
            return (
              <div key={i} className={`flex items-center gap-4 px-4 py-3 rounded-xl border ${r.correct ? 'bg-green-900/20 border-green-800' : 'bg-red-900/20 border-red-900'}`}>
                <span className="text-gray-500 font-mono w-8 text-right">{i + 1}</span>
                <div className="flex gap-3 flex-nowrap flex-1">
                  {row.map((spec, p) => (
                    <div key={p} className="relative">
                      <AbstractImage spec={spec} size={64} />
                      <span className={`absolute -top-2 -right-2 w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center ${
                        given[p] === p ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
                      }`}>
                        {given[p] != null ? given[p] + 1 : '-'}
                      </span>
                    </div>
                  ))}
                </div>
                <span className={`font-bold w-8 text-right ${r.score > 0 ? 'text-green-400' : r.score < 0 ? 'text-red-400' : 'text-gray-500'}`}>{r.score}</span>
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
