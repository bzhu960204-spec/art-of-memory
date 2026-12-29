import { useEffect, useState } from 'react'
import { api } from '../../api'
import { getDueSummary } from '../../api/local/quickPractice'
import { moduleTypeInfo } from '../../constants/modules'
import { feedback } from '../../platform/session'

/** Home tab: what to review today, quick practice, the daily challenge and the streak. */
export default function TodayTab({ navigate }) {
  const [summary, setSummary] = useState(null)
  const [challenge, setChallenge] = useState(null)
  const [streak, setStreak] = useState(null)

  useEffect(() => {
    let active = true
    getDueSummary().then(s => active && setSummary(s)).catch(() => {})
    api.getDailyChallenge().then(c => active && setChallenge(c)).catch(() => {})
    api.getStreak().then(s => active && setStreak(s)).catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const open = (route) => {
    feedback.haptic('tap')
    navigate(route)
  }

  return (
    <div className="px-4 pb-6 space-y-4">
      <section className="rounded-2xl bg-gradient-to-br from-cyan-900/60 to-gray-900 border border-cyan-800/60 p-5">
        <div className="text-sm text-cyan-200/80">今日待复习</div>
        <div className="mt-1 text-4xl font-bold text-cyan-300" data-testid="due-total">{summary?.total ?? '–'}</div>
        <button onClick={() => open('quick')}
          className="mt-4 w-full py-3 rounded-xl bg-cyan-600 active:bg-cyan-500 text-white font-semibold">
          ⚡ 快速练习
        </button>
      </section>

      <ul className="rounded-xl border border-gray-800 divide-y divide-gray-800 bg-gray-900/60" aria-label="各模块待复习">
        {(summary?.modules ?? []).map(m => {
          const info = moduleTypeInfo(m.module)
          return (
            <li key={m.module}>
              <button onClick={() => open(info.route)} className="w-full flex items-center gap-3 px-4 py-3 text-left active:bg-gray-800">
                <span className="text-xl" aria-hidden="true">{info.icon}</span>
                <span className="flex-1 text-sm text-gray-200">{info.label}</span>
                <span className={m.due > 0 ? 'text-cyan-300 font-semibold' : 'text-gray-600'}>{m.due}</span>
                <span className="text-gray-600" aria-hidden="true">›</span>
              </button>
            </li>
          )
        })}
      </ul>

      {challenge && (
        <button onClick={() => open(moduleTypeInfo(challenge.moduleType).route)} data-testid="daily-challenge"
          className="w-full rounded-xl border border-amber-800/70 bg-amber-900/20 p-4 text-left active:bg-amber-900/40">
          <div className="flex items-center justify-between">
            <span className="text-sm text-amber-300">🏆 今日挑战</span>
            {streak && <span className="text-xs text-gray-400">🔥 连续 {streak.currentStreak} 天 · 最长 {streak.longestStreak} 天</span>}
          </div>
          <div className="mt-1 text-lg font-semibold text-gray-100">
            {moduleTypeInfo(challenge.moduleType).icon} {moduleTypeInfo(challenge.moduleType).label}
          </div>
          <div className="text-xs text-gray-400">
            {challenge.attempts > 0
              ? `已完成 ${challenge.attempts} 次 · 最佳正确率 ${Math.round((challenge.bestAccuracy ?? 0) * 100)}%`
              : '今天还没有挑战，点这里开始'}
          </div>
        </button>
      )}
    </div>
  )
}
