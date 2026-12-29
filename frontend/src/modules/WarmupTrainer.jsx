import { useCallback } from 'react'
import { usePersistentState } from '../hooks/usePersistentState'
import NBack from '../components/warmup/NBack'
import Corsi from '../components/warmup/Corsi'

const TABS = [
  { value: 'NBACK', label: '🔲 N-back' },
  { value: 'CORSI', label: '🟪 空间序列' },
]

/**
 * Working-memory warm-ups (not competition events): N-back and Corsi block span.
 * Sessions are saved as WARMUP practice records; the personal bests below are kept in this browser.
 */
export default function WarmupTrainer() {
  const [tab, setTab] = usePersistentState('warmup.tab', 'NBACK')
  const [bests, setBests] = usePersistentState('warmup.bests', { nback: 0, corsi: 0, corsiBackward: 0 })

  const onBest = useCallback((key, value) => {
    setBests(b => (value > (b[key] ?? 0) ? { ...b, [key]: value } : b))
  }, [setBests])

  return (
    <div className="flex flex-col items-center h-full p-8 overflow-auto">
      <h2 className="text-3xl font-bold text-cyan-400 mb-2">工作记忆热身</h2>
      <p className="text-gray-400 mb-4 text-center max-w-xl">
        训练前几分钟的热身，锻炼注意力和短时记忆的容量。不是比赛项目，成绩按练习记录，不计入比赛个人最佳。
      </p>
      <div className="flex gap-4 text-sm text-gray-400 mb-6">
        <span>N-back 最高：<span className="text-yellow-400 font-bold">{bests.nback ? `${bests.nback}-back` : '—'}</span></span>
        <span>空间序列最长：<span className="text-yellow-400 font-bold">{bests.corsi || '—'}</span></span>
        <span>倒序最长：<span className="text-yellow-400 font-bold">{bests.corsiBackward || '—'}</span></span>
      </div>
      <div className="flex gap-2 mb-8">
        {TABS.map(t => (
          <button key={t.value} onClick={() => setTab(t.value)}
            className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              tab === t.value ? 'bg-cyan-700 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="w-full">
        {tab === 'NBACK' ? <NBack onBest={onBest} /> : <Corsi onBest={onBest} />}
      </div>
    </div>
  )
}
