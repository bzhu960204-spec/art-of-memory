import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { usePersistentState } from '../../hooks/usePersistentState'
import { OptionGroup, PrimaryButton, StatCards } from '../TrainingUI'
import {
  NBACK_GRID, NBACK_LETTERS, NBACK_MAX_LEVEL, makeNbackSequence, nbackChannels, nbackTrialCount, nextNbackLevel, scoreNback,
} from '../../utils/warmup'

const STIMULUS_MS = 1000
const KEYS = { position: 'a', letter: 'l' }
const CHANNEL_LABEL = { position: '位置', letter: '字母' }

function Grid({ item, visible }) {
  return (
    <div className="grid grid-cols-3 gap-2 w-72 h-72" aria-label="N-back 方格">
      {Array.from({ length: NBACK_GRID }, (_, i) => {
        const lit = visible && item?.position === i
        return (
          <div key={i} data-lit={lit || undefined}
            className={`rounded-xl border-2 flex items-center justify-center text-5xl font-bold transition-colors ${
              lit ? 'bg-cyan-500 border-cyan-300 text-gray-950' : i === 4 ? 'bg-gray-900 border-gray-700' : 'bg-gray-900 border-gray-800'
            }`}>
            {lit && item.letter != null ? NBACK_LETTERS[item.letter] : i === 4 && !lit ? <span className="text-gray-700 text-xl">+</span> : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * N-back: each trial lights one square (and shows a letter in dual mode); press when the position (A) or the letter (L)
 * is the same as N trials ago. With "adaptive" the level moves up at 80% and down below 50%.
 */
export default function NBack({ onBest }) {
  const [config, setConfig] = usePersistentState('warmup.nback', { level: 2, dual: false, adaptive: true, intervalMs: 2500 })
  const [phase, setPhase] = useState('CONFIG')
  const [sequence, setSequence] = useState([])
  const [index, setIndex] = useState(0)
  const [visible, setVisible] = useState(false)
  const [responses, setResponses] = useState([])
  const [result, setResult] = useState(null)
  const block = useRef(null)
  const channels = nbackChannels(phase === 'CONFIG' ? config.dual : block.current?.dual)

  const start = () => {
    const n = config.level
    block.current = { n, dual: config.dual, intervalMs: config.intervalMs }
    setSequence(makeNbackSequence(n, { dual: config.dual }))
    setResponses([])
    setIndex(0)
    setResult(null)
    setPhase('RUNNING')
  }

  // One trial per interval: show the stimulus briefly, then move on; the block ends after the last trial
  useEffect(() => {
    if (phase !== 'RUNNING') return
    setVisible(true)
    const hide = setTimeout(() => setVisible(false), Math.min(STIMULUS_MS, block.current.intervalMs - 300))
    const next = setTimeout(() => {
      if (index + 1 < sequence.length) setIndex(index + 1)
      else setPhase('DONE')
    }, block.current.intervalMs)
    return () => { clearTimeout(hide); clearTimeout(next) }
  }, [phase, index, sequence.length])

  useEffect(() => {
    if (phase !== 'DONE') return
    const { n, dual, intervalMs } = block.current
    const scored = scoreNback(sequence, responses, n, { dual })
    const next = config.adaptive ? nextNbackLevel(n, scored.score) : n
    setResult({ ...scored, n, next })
    if (config.adaptive) setConfig(c => ({ ...c, level: next }))
    if (scored.score >= 0.8) onBest?.('nback', n)
    setPhase('RESULTS')
    api.saveRecord({
      moduleType: 'WARMUP',
      mode: 'PRACTICE',
      durationSeconds: Math.round((sequence.length * intervalMs) / 1000),
      accuracyRate: scored.accuracy,
      avgResponseMs: null,
      totalItems: sequence.length,
    }).catch(() => {})
  }, [phase, sequence, responses, config.adaptive, setConfig, onBest])

  const press = (channel) => {
    if (phase !== 'RUNNING' || !channels.includes(channel)) return
    setResponses(prev => {
      if (prev[index]?.[channel]) return prev
      const next = [...prev]
      next[index] = { ...next[index], [channel]: true }
      return next
    })
  }

  useEffect(() => {
    if (phase !== 'RUNNING') return
    const onKey = (e) => {
      const channel = Object.keys(KEYS).find(c => KEYS[c] === e.key.toLowerCase())
      if (channel) press(channel)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (phase === 'CONFIG') {
    return (
      <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6 mx-auto">
        <OptionGroup label={config.adaptive ? '起始难度' : '难度'} value={config.level} onChange={level => setConfig(c => ({ ...c, level }))}
          options={[1, 2, 3, 4].map(n => ({ value: n, label: `${n}-back` }))} />
        {config.level > 4 && <p className="text-xs text-cyan-300 -mt-4">当前自适应难度：{config.level}-back</p>}
        <OptionGroup label="通道" value={config.dual} onChange={dual => setConfig(c => ({ ...c, dual }))}
          options={[{ value: false, label: '单通道（位置）' }, { value: true, label: '双通道（位置 + 字母）' }]} />
        <OptionGroup label="每题间隔" value={config.intervalMs} onChange={intervalMs => setConfig(c => ({ ...c, intervalMs }))}
          options={[2000, 2500, 3000].map(ms => ({ value: ms, label: `${ms / 1000}秒` }))} />
        <OptionGroup label="难度调整" value={config.adaptive} onChange={adaptive => setConfig(c => ({ ...c, adaptive }))}
          options={[{ value: true, label: '自适应' }, { value: false, label: '固定' }]} />
        <div className="text-xs text-gray-500 space-y-1">
          <p>方格依次亮起{config.dual ? '并显示字母' : ''}。位置和 {config.level} 步之前相同时按 <kbd className="text-gray-300">A</kbd>
            {config.dual && <>，字母相同时按 <kbd className="text-gray-300">L</kbd></>}；不同就不按。</p>
          <p>每轮 {nbackTrialCount(config.level)} 题。自适应：得分 ≥ 80% 升一级，低于 50% 降一级（最高 {NBACK_MAX_LEVEL}-back）。</p>
        </div>
        <PrimaryButton onClick={start} className="w-full text-lg">开始</PrimaryButton>
      </div>
    )
  }

  if (phase === 'RUNNING' || phase === 'DONE') {
    const { n } = block.current
    return (
      <div className="flex flex-col items-center select-none">
        <div className="flex justify-between w-72 text-sm text-gray-400 mb-3">
          <span>{n}-back</span>
          <span>{index + 1} / {sequence.length}</span>
        </div>
        <Grid item={sequence[index]} visible={visible} />
        <div className="flex gap-3 mt-6">
          {channels.map(channel => {
            const pressed = responses[index]?.[channel]
            const target = index >= n && sequence[index][channel] === sequence[index - n][channel]
            return (
              <button key={channel} onClick={() => press(channel)}
                className={`px-6 py-3 rounded-lg font-medium transition-colors ${
                  !pressed ? 'bg-gray-800 hover:bg-gray-700 text-gray-200' : target ? 'bg-green-700 text-white' : 'bg-red-700 text-white'
                }`}>
                {CHANNEL_LABEL[channel]}相同（{KEYS[channel].toUpperCase()}）
              </button>
            )
          })}
        </div>
        <p className="text-xs text-gray-600 mt-4">按下后变绿表示正确，变红表示这一题其实不同</p>
      </div>
    )
  }

  if (phase === 'RESULTS' && result) {
    const levelText = result.next > result.n ? `升到 ${result.next}-back` : result.next < result.n ? `降到 ${result.next}-back` : `保持 ${result.n}-back`
    return (
      <div className="flex flex-col items-center">
        <StatCards items={[
          { label: `${result.n}-back 得分`, value: `${Math.round(result.score * 100)}%`, color: 'text-yellow-400' },
          { label: '判断正确率', value: `${Math.round(result.accuracy * 100)}%`, color: 'text-green-400' },
          { label: '下一轮', value: config.adaptive ? levelText : '固定难度', color: 'text-cyan-300' },
        ]} />
        <div className="w-full max-w-md rounded-xl border border-gray-800 overflow-hidden mb-6">
          <table className="w-full text-sm">
            <thead className="bg-gray-900 text-gray-400">
              <tr>
                <th className="px-4 py-2 text-left font-medium">通道</th>
                <th className="px-4 py-2 text-right font-medium">命中</th>
                <th className="px-4 py-2 text-right font-medium">漏按</th>
                <th className="px-4 py-2 text-right font-medium">误按</th>
                <th className="px-4 py-2 text-right font-medium">得分</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(result.channels).map(([channel, c]) => (
                <tr key={channel} className="border-t border-gray-800">
                  <td className="px-4 py-1.5 text-white">{CHANNEL_LABEL[channel]}</td>
                  <td className="px-4 py-1.5 text-right text-green-400">{c.hits}</td>
                  <td className="px-4 py-1.5 text-right text-amber-300">{c.misses}</td>
                  <td className="px-4 py-1.5 text-right text-red-400">{c.falseAlarms}</td>
                  <td className="px-4 py-1.5 text-right text-white">{Math.round(c.score * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500 mb-6">得分 = 命中 ÷（命中 + 漏按 + 误按），双通道取较低的一项。</p>
        <div className="flex gap-3">
          <PrimaryButton onClick={start}>再来一轮</PrimaryButton>
          <button onClick={() => setPhase('CONFIG')} className="px-6 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg text-white">设置</button>
        </div>
      </div>
    )
  }

  return null
}
