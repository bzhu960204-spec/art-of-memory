import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { usePersistentState } from '../hooks/usePersistentState'
import { OptionGroup, PrimaryButton, StatCards } from '../components/TrainingUI'
import { answerOf, binaryOf, makeQueue, summarize } from '../utils/binaryCode'

const PHASES = { CONFIG: 'CONFIG', RUNNING: 'RUNNING', RESULTS: 'RESULTS' }
// Average response time to count as "seeing is knowing", per 3 bits
const FLUENT_MS_PER_GROUP = 1000
const FEEDBACK_MS = 700
const KEYPAD = ['0', '1', '2', '3', '4', '5', '6', '7']

export default function BinaryCodeTrainer() {
  const [config, setConfig] = usePersistentState('binaryCode.config', { bits: 3, count: 24 })
  const [phase, setPhase] = useState(PHASES.CONFIG)
  const [queue, setQueue] = useState([])
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [results, setResults] = useState([])
  const [summary, setSummary] = useState(null)
  const shownAt = useRef(0)
  const feedbackTimer = useRef(null)
  const { bits } = config
  const digits = bits / 3

  useEffect(() => () => clearTimeout(feedbackTimer.current), [])

  const start = () => {
    setQueue(makeQueue(config.count, bits))
    setIndex(0)
    setTyped('')
    setFeedback(null)
    setResults([])
    setSummary(null)
    setPhase(PHASES.RUNNING)
    shownAt.current = performance.now()
  }

  const next = (newResults) => {
    setFeedback(null)
    setTyped('')
    if (newResults.length >= queue.length) {
      const s = summarize(newResults, bits)
      setSummary(s)
      setPhase(PHASES.RESULTS)
      api.saveRecord({
        moduleType: 'BINARY_CODE',
        mode: 'PRACTICE',
        durationSeconds: s.totalSeconds,
        accuracyRate: s.accuracyRate,
        avgResponseMs: s.avgResponseMs,
        totalItems: s.total,
      }).catch(() => {})
      return
    }
    setIndex(newResults.length)
    shownAt.current = performance.now()
  }

  const type = (digit) => {
    if (phase !== PHASES.RUNNING || feedback) return
    const answer = typed + digit
    if (answer.length < digits) {
      setTyped(answer)
      return
    }
    const value = queue[index]
    const correct = answer === answerOf(value, bits)
    const newResults = [...results, { value, correct, responseMs: Math.round(performance.now() - shownAt.current) }]
    setResults(newResults)
    setTyped(answer)
    if (correct) {
      next(newResults)
    } else {
      // Show the right answer briefly so the mistake is corrected right away
      setFeedback({ answer: answerOf(value, bits) })
      feedbackTimer.current = setTimeout(() => next(newResults), FEEDBACK_MS)
    }
  }

  useEffect(() => {
    if (phase !== PHASES.RUNNING) return
    const handler = (e) => {
      if (/^[0-7]$/.test(e.key)) type(e.key)
      else if (e.key === 'Backspace') setTyped(t => t.slice(0, -1))
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  if (phase === PHASES.CONFIG) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <h2 className="text-3xl font-bold text-cyan-400 mb-2">二进制编码</h2>
        <p className="text-gray-400 mb-8">看到 3 位二进制立刻说出 0–7，这是二进制项目转成数字编码的基本功</p>

        <div className="bg-gray-900 rounded-xl p-8 border border-gray-800 w-full max-w-md space-y-6">
          <OptionGroup label="每题位数" value={bits} onChange={b => setConfig(c => ({ ...c, bits: b }))}
            options={[{ value: 3, label: '3位 → 1个数字' }, { value: 6, label: '6位 → 2个数字' }]} />
          <OptionGroup label="题数" value={config.count} onChange={n => setConfig(c => ({ ...c, count: n }))}
            options={[24, 48, 96].map(n => ({ value: n, label: `${n}题` }))} />
          <div className="text-xs text-gray-500 space-y-1">
            <p>对照：000=0 001=1 010=2 011=3 100=4 101=5 110=6 111=7（三位的权重从左到右是 4、2、1）。</p>
            <p>6 位模式把每 3 位转成一个数字，例如 101 110 → 56，对应数字编码里的一个两位数形象。</p>
            <p>用键盘 0–7 作答；目标是平均每组 {FLUENT_MS_PER_GROUP / 1000} 秒以内。</p>
          </div>
          <PrimaryButton onClick={start} className="w-full text-lg">开始训练</PrimaryButton>
        </div>
      </div>
    )
  }

  if (phase === PHASES.RUNNING) {
    const value = queue[index]
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 select-none">
        <div className="w-full max-w-md mb-8">
          <div className="flex justify-between text-sm text-gray-400 mb-2">
            <span>进度：{index + 1} / {queue.length}</span>
            <span>正确 {results.filter(r => r.correct).length}</span>
          </div>
          <div className="w-full bg-gray-800 rounded-full h-2">
            <div className="bg-cyan-500 h-2 rounded-full transition-all" style={{ width: `${(index / queue.length) * 100}%` }} />
          </div>
        </div>

        <div className={`px-10 h-44 bg-gray-900 border-2 rounded-2xl flex items-center justify-center mb-6 shadow-2xl ${feedback ? 'border-red-600' : 'border-cyan-700'}`}>
          <span className={`${bits === 6 ? 'text-6xl' : 'text-8xl'} whitespace-nowrap font-bold text-white font-mono tracking-widest`} aria-label="二进制">{binaryOf(value, bits)}</span>
        </div>

        <div className="h-16 flex items-center gap-4 mb-6 font-mono text-5xl">
          <span className={feedback ? 'text-red-400 line-through' : 'text-cyan-300'}>{typed.padEnd(digits, '_')}</span>
          {feedback && <span className="text-green-400">{feedback.answer}</span>}
        </div>

        <div className="grid grid-cols-4 gap-2">
          {KEYPAD.map(d => (
            <button key={d} onClick={() => type(d)}
              className="w-16 h-12 bg-gray-800 hover:bg-gray-700 rounded-lg text-xl font-mono text-white transition-colors">
              {d}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-600 mt-5">键盘 0–7 作答 · Backspace 删除</p>
      </div>
    )
  }

  if (phase === PHASES.RESULTS && summary) {
    const fluent = summary.avgResponseMs <= FLUENT_MS_PER_GROUP * digits && summary.accuracyRate === 1
    return (
      <div className="flex flex-col items-center h-full p-6 overflow-auto">
        <h2 className="text-2xl font-bold text-cyan-400 mb-4">训练结果</h2>
        <StatCards items={[
          { label: '正确率', value: `${Math.round(summary.accuracyRate * 100)}%`, color: 'text-green-400' },
          { label: '平均反应', value: `${(summary.avgResponseMs / 1000).toFixed(2)}s`, color: 'text-yellow-400' },
          { label: '正确/总数', value: `${summary.correct}/${summary.total}`, color: 'text-blue-400' },
          { label: '总用时', value: `${summary.totalSeconds}s`, color: 'text-gray-200' },
        ]} />
        <p className={`text-sm mb-6 ${fluent ? 'text-green-400' : 'text-gray-400'}`}>
          {fluent ? '✅ 全对且平均反应达标，已经接近"看到即反应"' : `目标：全对，且平均每题 ${digits} 秒以内`}
        </p>

        <div className="w-full max-w-md mb-8">
          <h3 className="text-sm text-gray-400 mb-2">答错的在前，其余按平均反应时间从慢到快</h3>
          <div className="rounded-xl border border-gray-800 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-900 text-gray-400">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">二进制</th>
                  <th className="px-4 py-2 text-left font-medium">答案</th>
                  <th className="px-4 py-2 text-right font-medium">平均反应</th>
                  <th className="px-4 py-2 text-right font-medium">错误</th>
                </tr>
              </thead>
              <tbody>
                {summary.patterns.slice(0, 16).map(p => (
                  <tr key={p.value} className="border-t border-gray-800">
                    <td className="px-4 py-1.5 font-mono text-white">{p.binary}</td>
                    <td className="px-4 py-1.5 font-mono text-cyan-300">{p.answer}</td>
                    <td className={`px-4 py-1.5 text-right font-mono ${p.avgMs > FLUENT_MS_PER_GROUP * digits ? 'text-red-400' : 'text-green-400'}`}>
                      {(p.avgMs / 1000).toFixed(2)}s
                    </td>
                    <td className={`px-4 py-1.5 text-right ${p.errors > 0 ? 'text-red-400' : 'text-gray-500'}`}>{p.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <PrimaryButton onClick={() => setPhase(PHASES.CONFIG)}>再来一轮</PrimaryButton>
      </div>
    )
  }

  return null
}
