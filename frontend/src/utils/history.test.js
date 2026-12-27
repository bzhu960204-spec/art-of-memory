import { describe, it, expect } from 'vitest'
import { formatEventDate, formatYear, gradeChronologicalOrder, maskYears, moveItem, parseMonthDayInput, parseYearInput } from './history'

describe('history date helpers', () => {
  it('formats AD and BC years and optional exact days', () => {
    expect(formatYear(1949)).toBe('1949年')
    expect(formatYear(-221)).toBe('公元前221年')
    expect(formatEventDate({ year: 1949, month: 10, day: 1 })).toBe('1949年10月1日')
    expect(formatEventDate({ year: 1949, month: 10, day: 1 }, false)).toBe('1949年')
    expect(formatEventDate({ year: 208, month: null, day: null })).toBe('208年')
  })

  it('parses typed years including BC notations', () => {
    expect(parseYearInput('1949')).toBe(1949)
    expect(parseYearInput(' 1949年 ')).toBe(1949)
    expect(parseYearInput('-221')).toBe(-221)
    expect(parseYearInput('前221')).toBe(-221)
    expect(parseYearInput('公元前221年')).toBe(-221)
    expect(parseYearInput('BC 221')).toBe(-221)
    expect(parseYearInput('')).toBeNull()
    expect(parseYearInput('0')).toBeNull()
    expect(parseYearInput('19a9')).toBeNull()
  })

  it('masks years in titles but keeps other numbers', () => {
    expect(maskYears('1917年俄国革命')).toBe('□□□□年俄国革命')
    expect(maskYears('公元前221年秦统一六国')).toBe('□□□□年秦统一六国')
    expect(maskYears('第2次世界大战')).toBe('第2次世界大战')
  })

  it('parses month and day', () => {
    expect(parseMonthDayInput('10-1')).toEqual({ month: 10, day: 1 })
    expect(parseMonthDayInput('10月1日')).toEqual({ month: 10, day: 1 })
    expect(parseMonthDayInput('7/07')).toEqual({ month: 7, day: 7 })
    expect(parseMonthDayInput('13-1')).toBeNull()
    expect(parseMonthDayInput('1001')).toBeNull()
  })

  it('grades a chronological ordering by position, accepting same-year events in either order', () => {
    const e = (id, year) => ({ wikidataId: id, year })
    expect(gradeChronologicalOrder([e('a', -221), e('b', 1911), e('c', 1949)])).toEqual([true, true, true])
    expect(gradeChronologicalOrder([e('b', 1911), e('a', -221), e('c', 1949)])).toEqual([false, false, true])
    expect(gradeChronologicalOrder([e('x', 1911), e('y', 1911), e('a', -221)])).toEqual([false, true, false])
    expect(gradeChronologicalOrder([e('y', 1911), e('x', 1911)])).toEqual([true, true])
  })

  it('moves an item within a list', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b'])
    const list = ['a', 'b']
    expect(moveItem(list, 0, -1)).toBe(list)
  })
})
