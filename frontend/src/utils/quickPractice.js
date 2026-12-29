/** Lengths offered for a quick practice session: a number of cards, or minutes (the current card is still finished). */
export const QUICK_LENGTHS = [
  { id: 'n10', label: '10 题', count: 10 },
  { id: 'n20', label: '20 题', count: 20 },
  { id: 't3', label: '3 分钟', seconds: 180, count: 200 },
]

/** One training record per module, so streaks, the dashboard and the daily challenge count quick practice too. */
export function recordsOf(results) {
  const byModule = new Map()
  for (const r of results) {
    if (!byModule.has(r.module)) byModule.set(r.module, [])
    byModule.get(r.module).push(r)
  }
  return [...byModule].map(([moduleType, list]) => {
    const totalMs = list.reduce((sum, r) => sum + r.responseMs, 0)
    return {
      moduleType,
      durationSeconds: Math.round(totalMs / 1000),
      accuracyRate: list.filter(r => r.rating === 1).length / list.length,
      avgResponseMs: Math.round(totalMs / list.length),
      totalItems: list.length,
      mode: 'PRACTICE',
    }
  })
}
