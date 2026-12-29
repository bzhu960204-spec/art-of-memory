import { OptionGroup } from '../TrainingUI'

// Optional memory palace for the memorize-then-recall trainers (state lives in hooks/usePalaceRoute):
// pick a route in the config, see the current locus while memorising, and find the loci with mistakes in the results.

/**
 * Config block: palace picker plus, when a palace is chosen, the optional items-per-locus choice.
 * `needed` is the number of loci the session needs (null when unknown); a shorter route only gets a warning.
 */
export function PalacePicker({ palaces, palaceId, onChange, needed, perLocus }) {
  if (palaces == null) return null
  const chosen = palaces.find(p => p.id === palaceId) ?? null
  return (
    <div className="space-y-3">
      <div>
        <label className="block text-sm text-gray-400 mb-2" htmlFor="palace-picker">记忆宫殿（地点桩）</label>
        <select id="palace-picker" value={chosen ? String(chosen.id) : ''}
          onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
          className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white focus:border-cyan-500 focus:outline-none">
          <option value="">不使用</option>
          {palaces.map(p => (
            <option key={p.id} value={p.id} disabled={p.lociCount === 0}>
              {p.name}（{p.lociCount} 个地点）
            </option>
          ))}
        </select>
        {palaces.length === 0 && (
          <p className="text-xs text-gray-500 mt-1">还没有宫殿，可以在“记忆宫殿”页面建立路线。</p>
        )}
      </div>
      {chosen && perLocus && (
        <OptionGroup label={perLocus.label} value={perLocus.value} onChange={perLocus.onChange} options={perLocus.options} />
      )}
      {chosen && needed != null && needed > chosen.lociCount && (
        <p className="text-xs text-amber-300 bg-amber-900/20 border border-amber-800/50 rounded-lg px-3 py-2">
          这一轮最多需要 {needed} 个地点，“{chosen.name}”只有 {chosen.lociCount} 个；超出路线的部分不标地点，也不计入地点统计。
        </p>
      )}
    </div>
  )
}

/** "📍 第 N 桩 · 名称" shown while memorising. */
export function LocusBadge({ route, index, className = '' }) {
  if (!route) return null
  const locus = route.loci[index]
  return (
    <span className={`inline-flex items-center gap-1 text-sm px-3 py-1 rounded-full border ${
      locus ? 'bg-amber-900/30 border-amber-700/60 text-amber-200' : 'bg-gray-800 border-gray-700 text-gray-500'
    } ${className}`}>
      <span aria-hidden>📍</span>
      {locus ? <>第 {index + 1} 桩 · {locus.name}</> : <>第 {index + 1} 桩（超出路线）</>}
    </span>
  )
}

/** Digit sheets: the range of loci a row of `rowLength` digits covers, shown at the end of the row. */
function rowLociRange(row, rowLength, perLocus) {
  return [Math.floor((row * rowLength) / perLocus), Math.floor((row * rowLength + rowLength - 1) / perLocus)]
}

export function RowLociRange({ row, rowLength, perLocus }) {
  const [first, last] = rowLociRange(row, rowLength, perLocus)
  return <span className="text-xs text-amber-300/80 font-mono shrink-0">📍{first + 1}{last > first ? `–${last + 1}` : ''}</span>
}

/** Digit sheets: the loci of the highlighted row, listed under it. */
export function RowLociBadges({ route, row, rowLength, perLocus }) {
  const [first, last] = rowLociRange(row, rowLength, perLocus)
  return (
    <div className="flex flex-wrap gap-1.5 pl-12">
      {Array.from({ length: last - first + 1 }, (_, k) => (
        <LocusBadge key={k} route={route} index={first + k} className="text-xs !px-2 !py-0.5" />
      ))}
    </div>
  )
}

/** Results: the loci that held mistakes, with the item numbers that went wrong. */
export function LociReport({ route, report, itemLabel = '项' }) {
  if (!route || report.length === 0) return null
  const wrong = report.filter(r => r.wrong > 0)
  return (
    <div className="w-full max-w-4xl bg-gray-900 rounded-xl border border-gray-800 p-4 mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="text-amber-300 font-bold">📍 地点桩：{route.name}</h3>
        <span className="text-sm text-gray-400">
          用了 {report.length} 个地点，{wrong.length > 0 ? <span className="text-red-400">{wrong.length} 个出错</span> : <span className="text-green-400">全部正确</span>}
        </span>
      </div>
      {wrong.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {wrong.map(r => (
            <span key={r.index} className="text-sm bg-red-900/20 border border-red-800/60 rounded-lg px-3 py-1 text-red-200"
              title={`第 ${r.wrongItems.map(i => i + 1).join('、')} ${itemLabel}`}>
              第 {r.index + 1} 桩 · {r.locus.name}
              <span className="text-red-400 ml-2">错 {r.wrong}/{r.total}</span>
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-gray-500 mt-3">出错次数已计入地点统计，可在“记忆宫殿”页面查看经常出错的“坏桩”。</p>
    </div>
  )
}
