import { describe, it, expect } from 'vitest'
import { planReminders } from './reminders'

const summaries = {
  '2026-12-29': { total: 5, modules: [{ label: '数字编码', due: 3 }, { label: '物品编码', due: 0 }, { label: '知识卡片', due: 2 }] },
  '2026-12-30': { total: 0, modules: [] },
  '2026-12-31': { total: 8, modules: [{ label: '知识卡片', due: 8 }] },
}
const summaryFor = async (date) => summaries[date] ?? { total: 0, modules: [] }

describe('review reminders', () => {
  it('plans one reminder per time on days with reviews due, with the day count, skipping times already past', async () => {
    const plan = await planReminders({ times: ['08:00', '20:30'], now: new Date(2026, 11, 29, 12, 0), summaryFor, days: 3 })

    expect(plan.map(n => [n.id, n.schedule.at.toString()])).toEqual([
      [1001, new Date(2026, 11, 29, 20, 30).toString()],
      [1020, new Date(2026, 11, 31, 8, 0).toString()],
      [1021, new Date(2026, 11, 31, 20, 30).toString()],
    ])
    expect(plan[0].body).toBe('今日待复习 5 项（数字编码 3 · 知识卡片 2）')
    expect(plan[0]).toEqual(expect.objectContaining({ title: '闪电记忆 · 该复习了', extra: { route: 'quick' } }))
    expect(plan[0].schedule.allowWhileIdle).toBe(true)
  })

  it('does not remind today once today’s reviews are done', async () => {
    const plan = await planReminders({
      times: ['20:30'], now: new Date(2026, 11, 29, 9, 0), days: 1,
      summaryFor: async () => ({ total: 0, modules: [] }),
    })

    expect(plan).toEqual([])
  })
})
