import { describe, it, expect } from 'vitest'
import { scoreCards, scoreImageRows, scoreRows, scoreSpoken } from './scoring'

const ROW = '010101'

describe('scoreRows', () => {
  it('scores full rows: no mistake = full, one mistake = half, two mistakes = 0', () => {
    const result = scoreRows([ROW, ROW, ROW], [ROW, '110101', '111101'])

    expect(result.rows.map(r => r.score)).toEqual([6, 3, 0])
    expect(result.score).toBe(9)
    expect(result.correctItems).toBe(6 + 5 + 4)
    expect(result.attemptedItems).toBe(18)
  })

  it('counts a blank or short row before the last attempted row as mistakes', () => {
    const result = scoreRows([ROW, ROW], ['', ROW])

    expect(result.rows[0]).toMatchObject({ score: 0, errors: 6, attempted: true })
    expect(result.rows[1].score).toBe(6)
  })

  it('scores only the filled items of a partial last row and ignores later blank rows', () => {
    const result = scoreRows([ROW, ROW, ROW, ROW], [ROW, '01010', '', ''])

    expect(result.rows[1]).toMatchObject({ score: 5, length: 5 })
    expect(result.rows[2]).toMatchObject({ score: 0, attempted: false })
    expect(result.score).toBe(11)
    expect(result.attemptedItems).toBe(11)
    expect(result.totalItems).toBe(24)
  })

  it('rounds half points up on a partial last row with one mistake', () => {
    expect(scoreRows([ROW], ['11010']).score).toBe(3)
  })

  it('scores nothing when nothing was answered', () => {
    expect(scoreRows([ROW, ROW], [])).toMatchObject({ score: 0, attemptedItems: 0, correctItems: 0 })
  })

  it('scores word columns with blanks inside as mistakes and a custom comparison', () => {
    const columns = [['猫', '狗', 'Apple', '鱼'], ['马', '牛', '羊', '猪']]
    const sameWord = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

    const result = scoreRows(columns, [['猫', '', ' apple ', '鱼'], ['马', '牛', '', '']], { equals: sameWord })

    expect(result.rows[0]).toMatchObject({ errors: 1, score: 2 })
    expect(result.rows[1]).toMatchObject({ length: 2, score: 2 })
    expect(result.correctItems).toBe(5)
  })
})

describe('scoreSpoken', () => {
  it('counts correct digits up to the first mistake', () => {
    expect(scoreSpoken('31415926', '31475926')).toEqual({ score: 3, correctDigits: 7, firstError: 3 })
    expect(scoreSpoken('314', '314')).toEqual({ score: 3, correctDigits: 3, firstError: -1 })
    expect(scoreSpoken('314', '')).toMatchObject({ score: 0, firstError: 0 })
  })
})

describe('scoreImageRows', () => {
  const order = [[2, 0, 1], [0, 1, 2], [1, 2, 0]]

  it('scores fully correct rows and optionally penalises attempted wrong rows', () => {
    const answers = [[2, 0, 1], [0, 2, 1], [null, null, null]]

    expect(scoreImageRows(order, answers)).toMatchObject({ score: 3, correctRows: 1, correctImages: 4, attemptedImages: 6 })
    expect(scoreImageRows(order, answers, { penalty: true }).score).toBe(2)
  })

  it('never goes below zero', () => {
    expect(scoreImageRows(order, [[0, 1, 2], [2, 1, 0]], { penalty: true }).score).toBe(0)
  })
})

describe('scoreCards', () => {
  const deck = ['SA', 'H2', 'C3', 'D4', 'SK', 'HQ']

  it('speed cards count the cards before the first error', () => {
    const result = scoreCards([deck], [['SA', 'H2', 'D4', 'C3', 'SK', 'HQ']], { speed: true })

    expect(result.score).toBe(2)
    expect(result.correctCards).toBe(4)
    expect(result.missed).toEqual(['C3', 'D4'])
  })

  it('scores each deck like a row and only reports misses up to the last attempted card', () => {
    const decks = [deck, ['DK', 'SQ', 'HJ']]
    const perfectFirstPartialSecond = scoreCards(decks, [deck, ['DK', 'SJ']])

    expect(perfectFirstPartialSecond.score).toBe(6 + 1)
    expect(perfectFirstPartialSecond.missed).toEqual(['SQ'])
    expect(perfectFirstPartialSecond.totalCards).toBe(9)

    const blankInTheMiddle = scoreCards([deck], [['SA', '', 'C3']])
    expect(blankInTheMiddle.missed).toEqual(['H2'])
  })
})