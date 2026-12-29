import { describe, it, expect } from 'vitest'
import {
  checkCorsi, longestSpan, makeCorsiSequence, makeNbackSequence, nbackTrialCount, nextCorsiSpan, nextNbackLevel, scoreNback,
} from './warmup'

/** Deterministic rng cycling through the given values. */
const cycle = (...values) => { let i = 0; return () => values[i++ % values.length] }

describe('N-back', () => {
  it('builds 20 + N trials whose matches follow the match rate per channel', () => {
    const always = makeNbackSequence(2, { dual: true, rng: () => 0 })
    expect(always).toHaveLength(nbackTrialCount(2))
    always.slice(2).forEach((item, i) => {
      expect(item.position).toBe(always[i].position)
      expect(item.letter).toBe(always[i].letter)
    })

    // Every match check draws 0.5 (> match rate), every pick draws 0.99
    const never = makeNbackSequence(1, { rng: cycle(0.99, 0.5) })
    never.slice(1).forEach((item, i) => expect(item.position).not.toBe(never[i].position))
    expect(never.every(item => item.letter === null)).toBe(true)
  })

  it('scores hits, misses and false alarms per channel; the block score is the weakest channel', () => {
    // positions: 0 1 0 1 2 -> 2-back targets at index 2 and 3; letters: 0 0 0 1 1 -> targets at index 2
    const sequence = [[0, 0], [1, 0], [0, 0], [1, 1], [2, 1]].map(([position, letter]) => ({ position, letter }))
    const responses = [
      {}, { position: true }, { position: true, letter: true }, { position: false }, { letter: true },
    ]
    const result = scoreNback(sequence, responses, 2, { dual: true })

    expect(result.channels.position).toMatchObject({ hits: 1, misses: 1, falseAlarms: 1, correctRejections: 2 })
    expect(result.channels.position.score).toBeCloseTo(1 / 3)
    expect(result.channels.letter).toMatchObject({ hits: 1, misses: 0, falseAlarms: 1, correctRejections: 3 })
    expect(result.score).toBeCloseTo(1 / 3)
    expect(result.accuracy).toBeCloseTo(7 / 10)
  })

  it('a block without targets or presses counts as perfect', () => {
    const sequence = [{ position: 0, letter: null }, { position: 1, letter: null }]
    expect(scoreNback(sequence, [], 1).score).toBe(1)
  })

  it('moves up at 80%, down below 50%, within 1..9', () => {
    expect(nextNbackLevel(2, 0.8)).toBe(3)
    expect(nextNbackLevel(2, 0.6)).toBe(2)
    expect(nextNbackLevel(2, 0.4)).toBe(1)
    expect(nextNbackLevel(1, 0)).toBe(1)
    expect(nextNbackLevel(9, 1)).toBe(9)
  })
})

describe('Corsi', () => {
  it('uses distinct blocks and checks forward or backward order', () => {
    const sequence = makeCorsiSequence(5, cycle(0.3, 0.7, 0.1))
    expect(new Set(sequence).size).toBe(5)

    expect(checkCorsi([3, 1, 4], [3, 1, 4])).toBe(true)
    expect(checkCorsi([3, 1, 4], [4, 1, 3], true)).toBe(true)
    expect(checkCorsi([3, 1, 4], [3, 4, 1])).toBe(false)
    expect(checkCorsi([3, 1, 4], [3, 1])).toBe(false)
  })

  it('staircase stays within 2..9 and the longest correct span is reported', () => {
    expect(nextCorsiSpan(4, true)).toBe(5)
    expect(nextCorsiSpan(4, false)).toBe(3)
    expect(nextCorsiSpan(2, false)).toBe(2)
    expect(nextCorsiSpan(9, true)).toBe(9)
    expect(longestSpan([{ span: 3, correct: true }, { span: 5, correct: false }, { span: 4, correct: true }])).toBe(4)
    expect(longestSpan([{ span: 3, correct: false }])).toBe(0)
  })
})
