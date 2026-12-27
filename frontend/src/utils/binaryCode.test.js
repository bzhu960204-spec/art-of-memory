import { describe, it, expect } from 'vitest'
import { answerOf, binaryOf, makeQueue, summarize } from './binaryCode'

describe('binaryCode', () => {
  it('converts values to grouped binary and to one digit per 3 bits', () => {
    expect(binaryOf(5, 3)).toBe('101')
    expect(binaryOf(46, 6)).toBe('101 110')
    expect(answerOf(46, 6)).toBe('56')
    expect(answerOf(3, 6)).toBe('03')
  })

  it('deals every value equally often without showing the same value twice in a row', () => {
    for (let run = 0; run < 50; run++) {
      const queue = makeQueue(24, 3)
      expect(queue).toHaveLength(24)
      for (let v = 0; v < 8; v++) expect(queue.filter(x => x === v)).toHaveLength(3)
      queue.forEach((v, i) => { if (i > 0) expect(v).not.toBe(queue[i - 1]) })
    }
  })

  it('summarizes accuracy and lists missed patterns first, then the slowest', () => {
    const summary = summarize([
      { value: 5, correct: true, responseMs: 1800 },
      { value: 2, correct: false, responseMs: 600 },
      { value: 5, correct: true, responseMs: 600 },
    ], 3)

    expect(summary).toMatchObject({ total: 3, correct: 2, avgResponseMs: 1000, totalSeconds: 3 })
    expect(summary.patterns.map(p => [p.binary, p.answer, p.avgMs, p.errors])).toEqual([
      ['010', '2', 600, 1],
      ['101', '5', 1200, 0],
    ])
  })
})
