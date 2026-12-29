import { describe, it, expect } from 'vitest'
import { advanceQueue, parseCardImport, summarizeReviews } from './knowledge'

describe('knowledge card import', () => {
  it('parses a JSON array and skips invalid entries', () => {
    const { cards, skipped } = parseCardImport('[{"question":"Q1","answer":"A1","note":"N"},{"question":"Q2"},{"question":" Q3 ","answer":" A3 "}]')
    expect(cards).toEqual([{ question: 'Q1', answer: 'A1', note: 'N' }, { question: 'Q3', answer: 'A3' }])
    expect(skipped).toBe(1)
  })

  it('parses tab, pipe and comma separated lines, one separator kind per line', () => {
    const { cards, skipped } = parseCardImport([
      'HTTP 默认端口？\t80\t明文',
      'TCP 握手几次？ | 三次 | SYN, SYN-ACK, ACK',
      'IPv4 地址长度,32 位',
      '',
      '只有问题',
    ].join('\r\n'))
    expect(cards).toEqual([
      { question: 'HTTP 默认端口？', answer: '80', note: '明文' },
      { question: 'TCP 握手几次？', answer: '三次', note: 'SYN, SYN-ACK, ACK' },
      { question: 'IPv4 地址长度', answer: '32 位' },
    ])
    expect(skipped).toBe(1)
  })

  it('falls back to lines when text in brackets is not JSON', () => {
    expect(parseCardImport('[注意] 这一行,不是 JSON').cards).toEqual([{ question: '[注意] 这一行', answer: '不是 JSON' }])
  })
})

describe('knowledge study queue', () => {
  it('moves a forgotten card to the end and drops the others', () => {
    expect(advanceQueue(['a', 'b', 'c'], 3)).toEqual(['b', 'c', 'a'])
    expect(advanceQueue(['a', 'b', 'c'], 2)).toEqual(['b', 'c'])
  })

  it('scores only the first rating of each card', () => {
    const summary = summarizeReviews([
      { cardId: 1, rating: 3 }, { cardId: 2, rating: 1 }, { cardId: 3, rating: 2 }, { cardId: 1, rating: 1 },
    ])
    expect(summary).toEqual({ cards: 3, remembered: 1, hesitant: 1, forgotten: 1, forgottenIds: [1] })
  })
})
