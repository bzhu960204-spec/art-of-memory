import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { OptionGroup, PrimaryButton, StatCards } from '../TrainingUI'
import { sameLocusName } from '../../utils/loci'

/**
 * Route review (地点桩复习): walk the route in order (or backwards) and write the name of every locus,
 * to make sure the route itself is fluent before it is used in training. Results are not saved.
 */
export default function RouteReview({ palaces }) {
  const usable = palaces.filter(p => p.lociCount > 0)
  const [chosenId, setPalaceId] = useState(null)
  const palaceId = usable.some(p => p.id === chosenId) ? chosenId : usable[0]?.id ?? null
  const [direction, setDirection] = useState('FORWARD')
  const [loci, setLoci] = useState([])
  const [queue, setQueue] = useState(null)
  const [step, setStep] = useState(0)
  const [answer, setAnswer] = useState('')
  const [results, setResults] = useState([])
  const [feedback, setFeedback] = useState(null)
  const inputRef = useRef(null)

  useEffect(() => { inputRef.current?.focus() }, [step, queue])

  const start = async (indexes) => {
    let route = loci
    if (!indexes) {
      try {
        route = (await api.getMemoryPalace(palaceId)).loci
      } catch {
        return
      }
      setLoci(route)
      indexes = route.map((_, i) => i)
      if (direction === 'BACKWARD') indexes.reverse()
    }
    setQueue(indexes)
    setStep(0)
    setAnswer('')
    setResults([])
    setFeedback(null)
  }

  const judge = (given) => {
    const index = queue[step]
    const correct = given != null && sameLocusName(loci[index].name, given)
    setResults(prev => [...prev, { index, given: given ?? '', correct }])
    setFeedback({ index, correct, given })
    setAnswer('')
    setStep(s => s + 1)
  }

  if (usable.length === 0) {
    return <p className="text-center text-gray-500 py-10">先在“地点桩”页签建立宫殿并添加地点，再来复习路线。</p>
  }

  if (!queue) {
    return (
      <div className="max-w-md mx-auto bg-gray-900 rounded-xl p-6 border border-gray-800 space-y-5">
        <p className="text-sm text-gray-400">按路线顺序写出每个地点的名称，确认路线已经熟练。名称忽略空格和大小写；结果不会保存。</p>
        <div>
          <label htmlFor="review-palace" className="block text-sm text-gray-400 mb-2">宫殿</label>
          <select id="review-palace" value={palaceId ?? ''} onChange={e => setPalaceId(Number(e.target.value))}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white focus:border-cyan-500 focus:outline-none">
            {usable.map(p => <option key={p.id} value={p.id}>{p.name}（{p.lociCount} 个地点）</option>)}
          </select>
        </div>
        <OptionGroup label="方向" value={direction} onChange={setDirection}
          options={[{ value: 'FORWARD', label: '顺序' }, { value: 'BACKWARD', label: '倒序' }]} />
        <PrimaryButton onClick={() => start()} disabled={palaceId == null} className="w-full">开始复习</PrimaryButton>
      </div>
    )
  }

  if (step >= queue.length) {
    const wrong = results.filter(r => !r.correct)
    return (
      <div className="flex flex-col items-center">
        <StatCards items={[
          { label: '答对', value: `${results.length - wrong.length}/${results.length}`, color: 'text-green-400' },
          { label: '正确率', value: `${Math.round(((results.length - wrong.length) / results.length) * 100)}%`, color: 'text-yellow-400' },
        ]} />
        {wrong.length > 0 && (
          <div className="w-full max-w-xl space-y-1 mb-6">
            {wrong.map(r => (
              <div key={r.index} className="flex gap-3 bg-red-900/20 border border-red-900/50 rounded-lg px-3 py-1.5 text-sm">
                <span className="font-mono text-gray-500 w-8 text-right">{r.index + 1}</span>
                <span className="text-white">{loci[r.index].name}</span>
                <span className="text-red-400 ml-auto">{r.given ? `你写的：${r.given}` : '没想起来'}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-3">
          {wrong.length > 0 && <PrimaryButton onClick={() => start(wrong.map(r => r.index))}>再练错的 {wrong.length} 个</PrimaryButton>}
          <button onClick={() => setQueue(null)} className="px-6 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg text-white">返回</button>
        </div>
      </div>
    )
  }

  const index = queue[step]
  const previous = index - 1 >= 0 ? loci[index - 1] : null
  const following = index + 1 < loci.length ? loci[index + 1] : null
  const neighbour = direction === 'BACKWARD' ? following : previous
  return (
    <div className="max-w-md mx-auto text-center">
      <div className="text-sm text-gray-400 mb-2">{step + 1} / {queue.length}</div>
      <div className="w-full bg-gray-800 rounded-full h-2 mb-8">
        <div className="bg-cyan-500 h-2 rounded-full transition-all" style={{ width: `${(step / queue.length) * 100}%` }} />
      </div>
      {neighbour && <p className="text-xs text-gray-500 mb-1">{direction === 'BACKWARD' ? '后一个' : '前一个'}：{neighbour.name}</p>}
      <h3 className="text-3xl font-bold text-cyan-300 mb-6">第 {index + 1} 个地点是？</h3>
      <form onSubmit={e => { e.preventDefault(); if (answer.trim()) judge(answer) }} className="flex gap-2">
        <input ref={inputRef} value={answer} onChange={e => setAnswer(e.target.value)} aria-label="地点名称" autoComplete="off"
          className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-lg text-white focus:border-cyan-500 focus:outline-none" />
        <button type="submit" disabled={!answer.trim()}
          className="px-4 py-2 bg-cyan-700 hover:bg-cyan-600 disabled:bg-gray-700 rounded-lg text-white">确定</button>
        <button type="button" onClick={() => judge(null)} className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-gray-300">不记得</button>
      </form>
      <div className="h-8 mt-4 text-sm">
        {feedback && (feedback.correct
          ? <span className="text-green-400">✓ 第 {feedback.index + 1} 个：{loci[feedback.index].name}</span>
          : <span className="text-red-400">✗ 第 {feedback.index + 1} 个是“{loci[feedback.index].name}”</span>)}
      </div>
    </div>
  )
}
