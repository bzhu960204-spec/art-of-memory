import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react'
import MobileShell from './MobileShell'
import { useTrainingGuard } from '../platform/session'

vi.mock('../api', () => ({
  api: {
    getSrsStats: vi.fn(() => Promise.resolve({ due: 7, learned: 30 })),
    getPaoSession: vi.fn(() => Promise.resolve([])),
    getDailyChallenge: vi.fn(() => Promise.resolve({ challengeDate: '2026-12-29', moduleType: 'CARDS', attempts: 0, bestAccuracy: null })),
    getStreak: vi.fn(() => Promise.resolve({ currentStreak: 3, longestStreak: 9, lastTrainDate: '2026-12-28' })),
  },
  onApiError: () => () => {},
}))
vi.mock('../api/local/info', () => ({
  getDatabaseInfo: () => Promise.resolve({ schemaVersion: 1, paoCodes: 100, objectCodes: 100, words: 1280, trainRecords: 0 }),
}))
vi.mock('./desktopSync/autoSync', () => ({
  autoSyncIfDue: () => Promise.resolve(),
  onSyncDone: () => () => {},
}))
vi.mock('../api/local/quickPractice', () => ({
  getDueSummary: () => Promise.resolve({
    total: 7,
    modules: [{ module: 'PAO', due: 3 }, { module: 'OBJECT', due: 0 }, { module: 'KNOWLEDGE', due: 4 }],
  }),
  getQuickPracticeItems: () => Promise.resolve([]),
}))

beforeEach(() => {
  window.location.hash = ''
})

describe('MobileShell', () => {
  it('opens on the today tab with the reviews due in every module', async () => {
    render(<MobileShell />)

    expect(await screen.findByRole('heading', { name: '今日' })).toBeInTheDocument()
    expect(await screen.findByTestId('due-total')).toHaveTextContent('7')
    expect(screen.getByRole('button', { name: /知识卡片\s*4/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /知识卡片/ }))
    await waitFor(() => expect(window.location.hash).toBe('#/knowledge'))
  })

  it('shows the daily challenge and streak, opening the challenge module', async () => {
    render(<MobileShell />)

    const challenge = await screen.findByTestId('daily-challenge')
    expect(challenge).toHaveTextContent('扑克记忆')
    expect(challenge).toHaveTextContent('连续 3 天 · 最长 9 天')
    fireEvent.click(challenge)
    await waitFor(() => expect(window.location.hash).toBe('#/cards'))
  })

  it('offers every module on the phone', async () => {
    render(<MobileShell />)
    fireEvent.click(await screen.findByRole('button', { name: /训练/ }))

    expect(await screen.findByRole('button', { name: /扑克记忆/ })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /知识库/ }))
    expect(await screen.findByRole('button', { name: /记忆宫殿/ })).toBeEnabled()
    expect(screen.queryByText(/即将推出/)).not.toBeInTheDocument()
  })

  it('asks before leaving a training session with the back button', async () => {
    window.location.hash = '#/settings'
    render(<MobileShell />)
    await screen.findByRole('heading', { name: '设置' })
    const session = renderHook(() => useTrainingGuard(true))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe('#/settings')

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    await waitFor(() => expect(window.location.hash).toBe('#/me'))
    session.unmount()
    confirm.mockRestore()
  })

  it('quick practice opens from the today tab and goes back to it', async () => {
    render(<MobileShell />)
    fireEvent.click(await screen.findByRole('button', { name: '⚡ 快速练习' }))

    expect(await screen.findByRole('heading', { name: '快速练习' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    await waitFor(() => expect(window.location.hash).toBe('#/today'))
  })

  it('opens a module full screen and the back button returns to its tab', async () => {
    window.location.hash = '#/train'
    render(<MobileShell />)
    fireEvent.click(await screen.findByRole('button', { name: /数字编码大师/ }))

    await waitFor(() => expect(window.location.hash).toBe('#/pao'))
    expect(await screen.findByRole('button', { name: '返回' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '主导航' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '返回' }))

    await waitFor(() => expect(window.location.hash).toBe('#/train'))
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument()
  })
})
