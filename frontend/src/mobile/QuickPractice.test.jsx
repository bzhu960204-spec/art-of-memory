import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import QuickPractice from './QuickPractice'
import { recordsOf } from '../utils/quickPractice'
import { api } from '../api'

vi.mock('../api', () => ({
  api: {
    postPaoReview: vi.fn(() => Promise.resolve()),
    postCardCodeReview: vi.fn(() => Promise.resolve()),
    postKnowledgeReviews: vi.fn(() => Promise.resolve()),
    postHistoryAnswers: vi.fn(() => Promise.resolve()),
    saveRecord: vi.fn(() => Promise.resolve()),
  },
}))
vi.mock('../api/local/quickPractice', () => ({
  getDueSummary: () => Promise.resolve({ total: 4, modules: [{ module: 'PAO', due: 1 }, { module: 'DATES', due: 1 }, { module: 'KNOWLEDGE', due: 1 }, { module: 'CARD_CODE', due: 1 }] }),
  getQuickPracticeItems: () => Promise.resolve([
    { module: 'DATES', key: 'Q7', front: '秦统一六国', back: null, hint: null, date: { year: -221, month: null, day: null } },
    { module: 'PAO', key: '42', front: '42', back: '柿儿 · 摘下 · 竹篮', hint: null },
    { module: 'KNOWLEDGE', key: '5', front: '光速？', back: '30 万千米/秒', hint: null },
    { module: 'CARD_CODE', key: 'HQ', front: 'HQ', back: '红桃王后', hint: null },
  ]),
}))

beforeEach(() => vi.clearAllMocks())

describe('QuickPractice', () => {
  it('reviews the mixed due items, scheduling every rating in its own module', async () => {
    render(<QuickPractice />)
    fireEvent.click(await screen.findByRole('button', { name: /开始（4 项待复习）/ }))

    expect(await screen.findByText('秦统一六国')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '认识' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '显示答案' }))
    expect(screen.getByText('公元前221年')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '不会' }))

    for (const rating of ['认识', '模糊', '认识']) {
      fireEvent.click(screen.getByRole('button', { name: '显示答案' }))
      fireEvent.click(screen.getByRole('button', { name: rating }))
    }

    expect(await screen.findByText('练习完成')).toBeInTheDocument()
    expect(api.postHistoryAnswers).toHaveBeenCalledWith([{ wikidataId: 'Q7', outcome: 'WRONG' }])
    expect(api.postPaoReview).toHaveBeenCalledWith([expect.objectContaining({ numberString: '42', rating: 1 })])
    expect(api.postKnowledgeReviews).toHaveBeenCalledWith([{ cardId: 5, rating: 2 }])
    expect(api.postCardCodeReview).toHaveBeenCalledWith([expect.objectContaining({ cardKey: 'HQ', rating: 1 })])
    expect(api.saveRecord.mock.calls.map(([r]) => r.moduleType).sort()).toEqual(['CARD_CODE', 'DATES', 'KNOWLEDGE', 'PAO'])
  })

  it('rates a flipped card by swiping: right = 认识, up = 模糊, left = 不会', async () => {
    render(<QuickPractice />)
    fireEvent.click(await screen.findByRole('button', { name: /开始/ }))
    await screen.findByTestId('quick-card')
    const swipe = (dx, dy) => {
      const card = screen.getByTestId('quick-card')
      fireEvent.pointerDown(card, { clientX: 100, clientY: 300 })
      fireEvent.pointerUp(card, { clientX: 100 + dx, clientY: 300 + dy })
    }

    swipe(150, 0)
    expect(api.postHistoryAnswers).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: '显示答案' }))
    swipe(-150, 10)
    fireEvent.click(screen.getByRole('button', { name: '显示答案' }))
    swipe(5, -120)
    fireEvent.click(screen.getByRole('button', { name: '显示答案' }))
    swipe(20, 0)

    expect(api.postHistoryAnswers).toHaveBeenCalledWith([{ wikidataId: 'Q7', outcome: 'WRONG' }])
    expect(api.postPaoReview).toHaveBeenCalledWith([expect.objectContaining({ numberString: '42', rating: 2 })])
    expect(api.postKnowledgeReviews).not.toHaveBeenCalled()
  })

  it('saves one training record per module with the share of known items', () => {
    expect(recordsOf([
      { module: 'PAO', rating: 1, responseMs: 1000 },
      { module: 'PAO', rating: 3, responseMs: 3000 },
      { module: 'OBJECT', rating: 1, responseMs: 500 },
    ])).toEqual([
      { moduleType: 'PAO', durationSeconds: 4, accuracyRate: 0.5, avgResponseMs: 2000, totalItems: 2, mode: 'PRACTICE' },
      { moduleType: 'OBJECT', durationSeconds: 1, accuracyRate: 1, avgResponseMs: 500, totalItems: 1, mode: 'PRACTICE' },
    ])
  })
})
