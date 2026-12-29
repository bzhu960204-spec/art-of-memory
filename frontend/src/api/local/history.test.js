// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, setMeta } from './db/database'
import { initDatabase } from './db'
import { addDays, today } from './time'
import { ValidationError } from './validation'
import * as history from './services/history'

// Ported from backend HistoryEventServiceTest and HistoryControllerTest (sync excluded)
const TODAY = '2026-10-31'
const TOPICS = [
  { key: 'WORLD', name: '世界史', description: '全球范围的重大事件' },
  { key: 'CHINA', name: '中国史', description: '中国及历代王朝' },
  { key: 'FRANCE', name: '法国史', description: '法国' },
]

let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
  await setMeta(db, 'history.topics', JSON.stringify(TOPICS))
  await event('Q101', '辛亥革命', 1911, 100, 'CHINA,WORLD', null, 'ACTIVE')
  await event('Q102', '武昌起义', 1911, 90, 'WORLD', 'Q101', 'ACTIVE')
  await event('Q103', '法国大革命', 1789, 80, 'WORLD,FRANCE', null, 'ACTIVE')
  await event('Q104', '琐碎事件', 1890, 200, 'WORLD', null, 'UNIMPORTANT')
})

function event(id, title, year, importance, topics, parent, status, category = '革命与起义') {
  return db.run(`INSERT INTO history_events (wikidata_id, title, event_year, importance, category, topics, source, parent_wikidata_id, status)
    VALUES (?, ?, ?, ?, ?, ?, 'WIKIDATA', ?, ?)`, [id, title, year, importance, category, topics, parent, status])
}

const ids = (events) => events.map(e => e.wikidataId)
const answer = (wikidataId, outcome) => ({ wikidataId, outcome })

describe('history ranking', () => {
  it('ranks events within their category so highly linked categories do not crowd out others', () => {
    const events = []
    for (let i = 0; i < 60; i++) events.push({ wikidataId: `Q${1000 + i}`, category: '建国与独立', importance: 300 + i })
    events.push({ wikidataId: 'Q1', category: '战役', importance: 20 })
    events.push({ wikidataId: 'Q2', category: '战役', importance: 22 })
    events.push({ wikidataId: 'Q3', category: '战役', importance: 21 })

    const ordered = ids(history.byCategoryRank(events))

    // Rank 0 of both categories first, most linked first
    expect(ordered.slice(0, 2)).toEqual(['Q1059', 'Q2'])
    // The second battle (rank 1/3) comes before two thirds of the independence days
    expect(ordered.indexOf('Q3')).toBeLessThan(25)
    expect(ordered).toHaveLength(63)
  })
})

describe('history service', () => {
  it('round skips hidden events and never pairs parent with child', async () => {
    const round = await history.getRound(db, { count: 10 })

    expect(round.includesLearned).toBe(false)
    expect(round.events).toHaveLength(2)
    expect(ids(round.events)).toContain('Q103')
    expect(ids(round.events)).not.toContain('Q104')
    expect(ids(round.events).filter(id => id === 'Q101' || id === 'Q102')).toHaveLength(1)
    expect(round.events.find(e => e.wikidataId === 'Q103')).toEqual({
      wikidataId: 'Q103', title: '法国大革命', description: null, year: 1789, month: null, day: null,
      importance: 80, category: '革命与起义', topics: ['FRANCE', 'WORLD'],
    })

    expect(ids((await history.getRound(db, { count: 10, topic: 'CHINA' })).events)).toEqual(['Q101'])
  })

  it('round filters by category and exact day', async () => {
    await event('Q105', '攻占巴士底狱', 1789, 70, 'FRANCE', null, 'ACTIVE', '战役')
    await db.run("UPDATE history_events SET event_month = 7, event_day = 14 WHERE wikidata_id = 'Q105'")

    expect(ids((await history.getRound(db, { count: 10, category: '战役' })).events)).toEqual(['Q105'])
    expect(ids((await history.getRound(db, { count: 10, exactDay: true })).events)).toEqual(['Q105'])
  })

  it('answered events are scheduled and new events come first', async () => {
    expect(await history.recordAnswers(db, [answer('Q101', 'WRONG'), answer('Q103', 'KNOWN'), answer('Q999', 'CORRECT')], TODAY))
      .toBeNull()

    expect(await db.all("SELECT item_key, known_before, due_date FROM srs_cards WHERE module_type = 'DATES' ORDER BY item_key"))
      .toEqual([
        { item_key: 'Q101', known_before: 0, due_date: addDays(TODAY, 1) },
        { item_key: 'Q103', known_before: 1, due_date: addDays(TODAY, 1) },
      ])

    // Q102 is the only unlearned event; its parent Q101 must not join it, so a learned one fills the round
    const round = await history.getRound(db, { count: 10 })
    expect(ids(round.events)).toEqual(['Q102', 'Q103'])
    expect(round.includesLearned).toBe(true)

    expect(await history.getStats(db, 'ALL', TODAY)).toEqual(expect.objectContaining({ learned: 2, due: 0 }))
  })

  it('flagging hides an event from stats and rounds', async () => {
    expect(await history.getStats(db, 'ALL', TODAY)).toEqual({
      active: 3,
      hidden: 1,
      learned: 0,
      due: 0,
      categories: [{ category: '革命与起义', count: 3 }],
      topics: [
        { key: 'WORLD', name: '世界史', description: '全球范围的重大事件', count: 3 },
        { key: 'CHINA', name: '中国史', description: '中国及历代王朝', count: 1 },
        { key: 'FRANCE', name: '法国史', description: '法国', count: 1 },
      ],
    })
    expect(await history.getStats(db, 'FRANCE', TODAY)).toEqual(expect.objectContaining({ active: 1, hidden: 0 }))

    expect(await history.updateStatus(db, 'Q103', 'WRONG')).toEqual(expect.objectContaining({ wikidataId: 'Q103', year: 1789 }))

    expect((await history.getStats(db, 'ALL', TODAY)).active).toBe(2)
    expect(ids((await history.getRound(db, { count: 10 })).events)).not.toContain('Q103')
  })

  it('stats list the backend topics, plus any other topic used by events, when no topic names were imported', async () => {
    await db.run("DELETE FROM app_meta WHERE key = 'history.topics'")
    await db.run("UPDATE history_events SET topics = 'MARS' WHERE wikidata_id = (SELECT MIN(wikidata_id) FROM history_events)")

    const topics = (await history.getStats(db, 'ALL', TODAY)).topics
    expect(topics.map(t => t.key)).toEqual(['WORLD', 'CHINA', 'USA', 'UK', 'FRANCE', 'RUSSIA', 'TECH', 'MARS'])
    expect(topics[1]).toEqual(expect.objectContaining({ name: '中国史' }))
    expect(topics.at(-1)).toEqual({ key: 'MARS', name: 'MARS', description: null, count: 1 })
    // A saved topic still works on a phone that has not imported any bank yet
    await db.run('DELETE FROM history_events')
    expect((await history.getStats(db, 'CHINA', TODAY)).topics).toHaveLength(7)
  })

  it('recent practice lists recently learned events', async () => {
    const day = today()
    await history.recordAnswers(db, [answer('Q101', 'WRONG'), answer('Q102', 'CORRECT'), answer('Q103', 'KNOWN')], day)
    const recent = async (query) => ids(await history.getRecent(db, query, day)).sort()

    expect(await recent({ days: 1 })).toEqual(['Q101', 'Q102'])
    expect(await recent({ days: 1, includeKnown: true })).toEqual(['Q101', 'Q102', 'Q103'])
    expect(await recent({ days: 1, wrongOnly: true })).toEqual(['Q101'])
    expect(await recent({ days: 1, topic: 'CHINA' })).toEqual(['Q101'])
    expect(await recent({ days: 1, topic: 'FRANCE', includeKnown: true })).toEqual(['Q103'])

    // Learned before the range or hidden later: left out
    await db.run("UPDATE srs_cards SET created_time = ? WHERE item_key = 'Q101'", [`${addDays(day, -10)}T08:00:00`])
    await history.updateStatus(db, 'Q102', 'UNIMPORTANT')
    expect(ids(await history.getRecent(db, { days: 7, includeKnown: true }, day))).toEqual(['Q103'])
    expect(ids(await history.getRecent(db, { days: 14, includeKnown: true }, day))).toEqual(['Q103', 'Q101'])
  })

  it('library corrects flags and learning progress', async () => {
    let page = await history.getLibrary(db, { filter: 'UNIMPORTANT' }, TODAY)
    expect(page).toEqual({
      items: [{
        event: expect.objectContaining({ wikidataId: 'Q104' }), status: 'UNIMPORTANT', learnedAt: null, dueDate: null, knownBefore: false,
      }],
      total: 1,
      page: 0,
      size: 20,
    })
    await history.updateStatus(db, 'Q104', 'ACTIVE')
    expect((await history.getLibrary(db, { filter: 'UNIMPORTANT' }, TODAY)).total).toBe(0)
    page = await history.getLibrary(db, { q: '革命', size: 1 }, TODAY)
    expect(page.total).toBe(2)
    expect(page.items).toHaveLength(1)
    expect((await history.getLibrary(db, { q: '1789' }, TODAY)).total).toBe(1)
    expect(ids((await history.getLibrary(db, { topic: 'CHINA' }, TODAY)).items.map(i => i.event))).toEqual(['Q101'])
    expect((await history.getLibrary(db, { topic: 'WORLD' }, TODAY)).total).toBe(4)

    await history.recordAnswers(db, [answer('Q103', 'KNOWN')], TODAY)
    page = await history.getLibrary(db, { filter: 'LEARNED' }, TODAY)
    expect(ids(page.items.map(i => i.event))).toEqual(['Q103'])
    expect(page.items[0]).toEqual(expect.objectContaining({ knownBefore: true, dueDate: addDays(TODAY, 1) }))
    expect(page.items[0].learnedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
    expect((await history.getLibrary(db, { filter: 'DUE' }, addDays(TODAY, 1))).total).toBe(1)

    expect(await history.resetProgress(db, 'Q103')).toBeNull()
    expect((await history.getLibrary(db, { filter: 'LEARNED' }, TODAY)).total).toBe(0)
    await expect(history.resetProgress(db, 'Q999')).rejects.toThrow('事件不存在: Q999')
    await expect(history.getLibrary(db, { filter: 'NOPE' }, TODAY)).rejects.toThrow(ValidationError)
  })

  it('due reviews follow the topic and suffixed keys are accepted', async () => {
    await event('Q9683-END', '唐朝灭亡', 907, 100, 'CHINA', null, 'ACTIVE')
    await history.recordAnswers(db, [answer('Q9683-END', 'WRONG'), answer('Q103', 'WRONG')], addDays(TODAY, -1))

    expect(ids(await history.getDue(db, 20, 'CHINA', TODAY))).toEqual(['Q9683-END'])
    expect(await history.getDue(db, 20, 'ALL', TODAY)).toHaveLength(2)
    expect(await history.getStats(db, 'CHINA', TODAY)).toEqual(expect.objectContaining({ learned: 1, due: 1 }))
    await history.updateStatus(db, 'Q9683-END', 'UNIMPORTANT')
    expect(await history.getDue(db, 20, 'CHINA', TODAY)).toEqual([])
  })

  it('rejects invalid requests', async () => {
    await expect(history.updateStatus(db, 'Q999', 'WRONG')).rejects.toThrow('事件不存在: Q999')
    await expect(history.recordAnswers(db, [answer('abc', 'CORRECT')], TODAY)).rejects.toThrow(ValidationError)
    await expect(history.getRound(db, { count: 0 })).rejects.toThrow('count 最小不能小于1')
    await expect(history.getRound(db, { topic: 'MARS' })).rejects.toThrow('未知的学习主题: MARS')
    await expect(history.getRecent(db, { days: 366 }, TODAY)).rejects.toThrow(ValidationError)
  })
})
