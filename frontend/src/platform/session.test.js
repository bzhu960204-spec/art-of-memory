import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { feedback, installFeedback, isTrainingActive, onTrainingActiveChange, useTrainingGuard } from './session'
import { usePersistentState } from '../hooks/usePersistentState'
import { setStorageBackend } from '../utils/storage'

describe('training session state', () => {
  it('is active while any guarded session runs and notifies on changes', () => {
    const changes = []
    const stop = onTrainingActiveChange(active => changes.push(active))
    const first = renderHook(({ active }) => useTrainingGuard(active), { initialProps: { active: true } })
    const second = renderHook(() => useTrainingGuard(true))

    expect(isTrainingActive()).toBe(true)
    first.rerender({ active: false })
    expect(isTrainingActive()).toBe(true)
    second.unmount()
    expect(isTrainingActive()).toBe(false)
    expect(changes).toEqual([true, false])
    stop()
    first.unmount()
  })

  it('feedback does nothing until the phone installs it', () => {
    expect(() => feedback.tick(3)).not.toThrow()
    const tick = vi.fn()
    installFeedback({ tick })
    feedback.tick(3)
    expect(tick).toHaveBeenCalledWith(3)
    installFeedback({ tick: () => {} })
  })
})

describe('persistent state storage', () => {
  afterEach(() => setStorageBackend({ get: k => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) }))

  it('reads and writes through the installed backend (Preferences on the phone)', () => {
    const store = new Map([['aom:numbers.config', JSON.stringify({ digits: 80 })]])
    setStorageBackend({ get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v) })

    const { result } = renderHook(() => usePersistentState('numbers.config', { digits: 40, rows: 3 }))
    expect(result.current[0]).toEqual({ digits: 80, rows: 3 })

    act(() => result.current[1]({ digits: 120, rows: 3 }))
    expect(JSON.parse(store.get('aom:numbers.config'))).toEqual({ digits: 120, rows: 3 })
  })
})
