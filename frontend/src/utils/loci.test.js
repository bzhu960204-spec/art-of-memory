import { describe, it, expect } from 'vitest'
import { attributeToLoci, gradedRowItems, imageRowItems, isBadLocus, sameLocusName, usagePayload, worstLoci } from './loci'
import { scoreRows } from './scoring'

const loci = [{ id: 11, name: '门口' }, { id: 12, name: '鞋柜' }, { id: 13, name: '沙发' }]

describe('gradedRowItems + attributeToLoci', () => {
  it('places items in reading order across rows and ignores unattempted items and items beyond the route', () => {
    const rows = ['1234', '5678']
    const answers = ['1239', '5']
    const graded = scoreRows(rows, answers)
    const items = gradedRowItems(rows, answers, graded.rows, { perLocus: 3 })

    expect(items.map(i => i.locus)).toEqual([0, 0, 0, 1, 1, 1, 2, 2])
    expect(items.map(i => i.status)).toEqual(['correct', 'correct', 'correct', 'wrong', 'correct', 'skipped', 'skipped', 'skipped'])

    const report = attributeToLoci(items, loci.slice(0, 2))
    expect(report).toEqual([
      { index: 0, locus: loci[0], total: 3, wrong: 0, wrongItems: [] },
      { index: 1, locus: loci[1], total: 2, wrong: 1, wrongItems: [3] },
    ])
    expect(usagePayload(report)).toEqual({ used: [11, 12], wrong: [12] })
  })

  it('row-aligned groups start a new locus at every row (a group of cards never spans two decks)', () => {
    const decks = [['SA', 'S2', 'S3'], ['HA', 'H2', 'H3']]
    const answers = [['SA', 'S2', 'S3'], ['HA', 'H3']]
    const graded = scoreRows(decks, answers)
    const items = gradedRowItems(decks, answers, graded.rows, { perLocus: 2, rowAligned: true })

    expect(items.map(i => i.locus)).toEqual([0, 0, 1, 2, 2, 3])
    expect(attributeToLoci(items, [...loci, { id: 14, name: '餐桌' }]).filter(r => r.wrong).map(r => r.index)).toEqual([2])
  })

  it('treats blanks as wrong and uses the given comparison', () => {
    const columns = [['老虎', '钢琴', '雨伞']]
    const answers = [['老虎 ', '', '雨伞']]
    const graded = scoreRows(columns, answers, { equals: (a, b) => a.trim() === b.trim() })
    const items = gradedRowItems(columns, answers, graded.rows, { perLocus: 1, equals: (a, b) => a.trim() === b.trim() })

    expect(items.map(i => i.status)).toEqual(['correct', 'wrong', 'correct'])
  })
  it('abstract images are attributed by their original position, not the shuffled recall position', () => {
    // Row 0 shown as originals [2, 0, 1]; the user swapped the first two originals; row 1 not attempted
    const order = [[2, 0, 1], [0, 1, 2]]
    const answers = [[2, 1, 0], [null, null, null]]
    const gradedRows = [{ attempted: true }, { attempted: false }]

    const perImage = imageRowItems(order, answers, gradedRows, 1)
    expect(perImage.map(i => i.status)).toEqual(['wrong', 'wrong', 'correct', 'skipped', 'skipped', 'skipped'])
    expect(perImage.map(i => i.locus)).toEqual([0, 1, 2, 3, 4, 5])

    expect(imageRowItems(order, answers, gradedRows, 3).map(i => i.locus)).toEqual([0, 0, 0, 1, 1, 1])
  })
})

describe('bad loci', () => {
  it('needs at least 3 uses and a 40% error rate', () => {
    expect(isBadLocus({ useCount: 2, errorCount: 2 })).toBe(false)
    expect(isBadLocus({ useCount: 5, errorCount: 2 })).toBe(true)
    expect(isBadLocus({ useCount: 5, errorCount: 1 })).toBe(false)
  })

  it('lists loci with mistakes, worst rate first', () => {
    const route = [
      { id: 1, position: 0, useCount: 4, errorCount: 1 },
      { id: 2, position: 1, useCount: 2, errorCount: 2 },
      { id: 3, position: 2, useCount: 4, errorCount: 0 },
      { id: 4, position: 3, useCount: 4, errorCount: 2 },
    ]
    expect(worstLoci(route).map(l => l.id)).toEqual([2, 4, 1])
  })
})

it('route review ignores spaces and case but not empty answers', () => {
  expect(sameLocusName('Living Room 沙发', ' livingroom沙发 ')).toBe(true)
  expect(sameLocusName('沙发', '')).toBe(false)
  expect(sameLocusName('沙发', '茶几')).toBe(false)
})
