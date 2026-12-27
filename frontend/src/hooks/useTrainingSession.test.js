import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useTrainingSession, PHASES, TRAIN_MODES } from './useTrainingSession'
import { api } from '../api'

vi.mock('../api', () => ({ api: { saveRecord: vi.fn(() => Promise.resolve()) } }))

beforeEach(() => {
  vi.useFakeTimers()
  api.saveRecord.mockClear()
})
afterEach(() => vi.useRealTimers())

const tick = (seconds) => act(() => { vi.advanceTimersByTime(seconds * 1000) })

describe('useTrainingSession', () => {
  it('moves to recall when the memorize time is up and saves the record on finish', () => {
    const { result } = renderHook(() => useTrainingSession({ moduleType: 'BINARY' }))

    act(() => result.current.start({ memorizeSeconds: 5, mode: TRAIN_MODES.COMPETITION }))
    expect(result.current.phase).toBe(PHASES.MEMORIZE)

    tick(5)
    expect(result.current.phase).toBe(PHASES.RECALL)
    expect(result.current.recallRemaining).toBeNull()

    tick(3)
    act(() => result.current.finish({ accuracyRate: 0.5, totalItems: 30, score: 15, rows: [] }))

    expect(result.current.phase).toBe(PHASES.RESULTS)
    expect(result.current.result).toMatchObject({ score: 15, mode: 'COMPETITION', memorizeSeconds: 5, recallSeconds: 3, rows: [] })
    expect(api.saveRecord).toHaveBeenCalledWith({
      moduleType: 'BINARY', mode: 'COMPETITION', durationSeconds: 5, accuracyRate: 0.5, avgResponseMs: null, totalItems: 30, score: 15,
    })
  })

  it('records the actual memorize time when the user finishes early', () => {
    const { result } = renderHook(() => useTrainingSession({ moduleType: 'DATES' }))

    act(() => result.current.start({ memorizeSeconds: 60 }))
    tick(12)
    act(() => result.current.enterRecall())
    act(() => result.current.finish({ accuracyRate: 1, totalItems: 5 }))

    expect(api.saveRecord).toHaveBeenCalledWith(expect.objectContaining({ durationSeconds: 12, mode: 'PRACTICE', score: null }))
  })

  it('calls onRecallTimeout when the recall limit expires and saves only once', () => {
    let session
    const onRecallTimeout = vi.fn(() => session.finish({ accuracyRate: 0, totalItems: 0 }))
    const { result } = renderHook(() => {
      session = useTrainingSession({ moduleType: 'BINARY', onRecallTimeout })
      return session
    })

    act(() => result.current.start({ memorizeSeconds: 1, recallSeconds: 4 }))
    tick(1)
    expect(result.current.recallRemaining).toBe(4)

    tick(4)
    expect(onRecallTimeout).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe(PHASES.RESULTS)

    act(() => result.current.finish({ accuracyRate: 1, totalItems: 1 }))
    expect(api.saveRecord).toHaveBeenCalledTimes(1)
  })
})
