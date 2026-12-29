import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { usePersistentState } from '../../hooks/usePersistentState'
import { OptionGroup, PrimaryButton, StatCards } from '../TrainingUI'
import { CORSI_BLOCKS, checkCorsi, longestSpan, makeCorsiSequence, nextCorsiSpan } from '../../utils/warmup'

const LIT_MS = 700
const GAP_MS = 300
const FEEDBACK_MS = 900

function Board({ lit, tapped, onTap, disabled }) {
  return (
    <div className="relative w-80 h-80 bg-gray-900 rounded-2xl border border-gray-800" aria-label="Corsi 方块">
      {CORSI_BLOCKS.map((b, i) => (
        <button key={i} onClick={() => onTap(i)} disabled={disabled} aria-label={`方块 ${i + 1}`} data-lit={lit === i || undefined}
          style={{ left: `${b.x}%`, top: `${b.y}%` }}
          className={`absolute w-12 h-12 rounded-lg border-2 transition-colors ${
            lit === i ? 'bg-amber-400 border-amber-200' : tapped.includes(i) ? 'bg-cyan-700 border-cyan-400' : 'bg-indigo-900 border-indigo-700 hover:border-indigo-400'
          } disabled:cursor-default`} />
      ))}
    </div>
  )
}

/**
 * Corsi block span: blocks light up one by one, then tap them in the same order (or reversed).
 * A correct trial makes the next sequence one block longer, a wrong one one block shorter.
 */
export default function Corsi({ onBest }) {
  const [config, setConfig] = usePersistentState('warmup.corsi', { startSpan: 3, trials: 12, backward: false })
  // CONFIG → SHOW → INPUT → FEEDBACK → (SHOW …) → RESULTS
  const [phase, setPhase] = useState('CONFIG')
  const [span, setSpan] = useState(config.startSpan)
  const [sequence, setSequence] = useState([])
  const [step, setStep] = useState(0)
  const [lit, setLit] = useState(null)
  const [taps, setTaps] = useState([])
  const [history, setHistory] = useState([])
  const run = useRef(null)

  const start = () => {
    run.current = { backward: config.backward, trials: config.trials, startedAt: Date.now() }
    setHistory([])
    setSpan(config.startSpan)
    setSequence(makeCorsiSequence(config.startSpan))
    setTaps([])
    setStep(0)
    setPhase('SHOW')
  }

  // Playback: light each block, then a short gap; afterwards wait for taps
  useEffect(() => {
    if (phase !== 'SHOW') return
    if (step >= sequence.length) {
      setPhase('INPUT')
      return
    }
    const startDelay = step === 0 ? 600 : 0
    const on = setTimeout(() => setLit(sequence[step]), startDelay)
    const off = setTimeout(() => setLit(null), startDelay + LIT_MS)
    const next = setTimeout(() => setStep(s => s + 1), startDelay + LIT_MS + GAP_MS)
    return () => { clearTimeout(on); clearTimeout(off); clearTimeout(next) }
  }, [phase, step, sequence])

  useEffect(() => {
    if (phase !== 'FEEDBACK') return
    const timer = setTimeout(() => {
      if (history.length >= run.current.trials) {
        setPhase('RESULTS')
        return
      }
      const last = history[history.length - 1]
      const nextSpan = nextCorsiSpan(last.span, last.correct)
      setSpan(nextSpan)
      setSequence(makeCorsiSequence(nextSpan))
      setTaps([])
      setStep(0)
      setPhase('SHOW')
    }, FEEDBACK_MS)
    return () => clearTimeout(timer)
  }, [phase, history])

  useEffect(() => {
    if (phase !== 'RESULTS') return
    const best = longestSpan(history)
    if (best > 0) onBest?.(run.current.backward ? 'corsiBackward' : 'corsi', best)
    api.saveRecord({
      moduleType: 'WARMUP',
      mode: 'PRACTICE',
      durationSeconds: Math.round((Date.now() - run.current.startedAt) / 1000),
      accuracyRate: history.filter(t => t.correct).length / history.length,
      avgResponseMs: null,
      totalItems: history.length,
    }).catch(() => {})
  }, [phase, history, onBest])

  const tap = (block) => {
    if (phase !== 'INPUT' || taps.includes(block)) return
    const next = [...taps, block]
    setTaps(next)
    if (next.length === sequence.length) {
      setHistory(h => [...h, { span, correct: checkCorsi(sequence, next, run.current.backward) }])
      setPhase('FEEDBACK')
    }
  }

  if (phase === 'CONFIG') {
    return (
      <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6 mx-auto">
        <OptionGroup label="方向" value={config.backward} onChange={backward => setConfig(c => ({ ...c, backward }))}
          options={[{ value: false, label: '顺序' }, { value: true, label: '倒序' }]} />
        <OptionGroup label="起始长度" value={config.startSpan} onChange={startSpan => setConfig(c => ({ ...c, startSpan }))}
          options={[2, 3, 4, 5].map(n => ({ value: n, label: `${n}个` }))} />
        <OptionGroup label="题数" value={config.trials} onChange={trials => setConfig(c => ({ ...c, trials }))}
          options={[8, 12, 16].map(n => ({ value: n, label: `${n}题` }))} />
        <p className="text-xs text-gray-500">
          方块依次亮起，看完后按{config.backward ? '相反的' : '相同的'}顺序点出来。做对下一题加长一个，做错缩短一个，记录做对过的最长长度。
        </p>
        <PrimaryButton onClick={start} className="w-full text-lg">开始</PrimaryButton>
      </div>
    )
  }

  if (phase === 'RESULTS') {
    const correct = history.filter(t => t.correct).length
    return (
      <div className="flex flex-col items-center">
        <StatCards items={[
          { label: `最长跨度（${run.current.backward ? '倒序' : '顺序'}）`, value: longestSpan(history), color: 'text-yellow-400' },
          { label: '做对', value: `${correct}/${history.length}`, color: 'text-green-400' },
        ]} />
        <div className="flex flex-wrap justify-center gap-1.5 max-w-md mb-6" aria-label="每题长度">
          {history.map((t, i) => (
            <span key={i} className={`w-9 h-9 rounded-lg flex items-center justify-center text-sm font-bold ${
              t.correct ? 'bg-green-900/40 text-green-300' : 'bg-red-900/40 text-red-300'
            }`}>{t.span}</span>
          ))}
        </div>
        <div className="flex gap-3">
          <PrimaryButton onClick={start}>再来一轮</PrimaryButton>
          <button onClick={() => setPhase('CONFIG')} className="px-6 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg text-white">设置</button>
        </div>
      </div>
    )
  }

  const last = history[history.length - 1]
  return (
    <div className="flex flex-col items-center select-none">
      <div className="flex justify-between w-80 text-sm text-gray-400 mb-3">
        <span>长度 {span}</span>
        <span>第 {Math.min(phase === 'FEEDBACK' ? history.length : history.length + 1, run.current.trials)} / {run.current.trials} 题</span>
      </div>
      <Board lit={lit} tapped={phase === 'SHOW' ? [] : taps} onTap={tap} disabled={phase !== 'INPUT'} />
      <div className="h-10 mt-4 text-sm flex items-center">
        {phase === 'SHOW' && <span className="text-gray-400">看清亮起的顺序…</span>}
        {phase === 'INPUT' && <span className="text-cyan-300">按{run.current.backward ? '倒序' : '顺序'}点出方块（{taps.length}/{span}）</span>}
        {phase === 'FEEDBACK' && (last.correct
          ? <span className="text-green-400 text-lg">✓ 正确</span>
          : <span className="text-red-400 text-lg">✗ 不对</span>)}
      </div>
    </div>
  )
}
