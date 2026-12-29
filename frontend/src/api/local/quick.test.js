// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase } from './db/database'
import { initDatabase } from './db'
import { addDays } from './time'
import * as quick from './services/quick'
import * as srs from './services/srs'
import * as knowledge from './services/knowledge'

const TODAY = '2026-10-31'
let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

const due = (module, keys, daysAgo, rating = 3) =>
  srs.recordRatings(db, module, new Map(keys.map(k => [k, rating])), addDays(TODAY, -daysAgo - 1))

describe('quick practice', () => {
  it('mixes the due items of every module, most overdue first, with their content', async () => {
    await due('PAO', ['42'], 0)
    await due('OBJECT', ['07'], 5)
    await due('CARD_CODE', ['HQ'], 2)
    await due('PAO', ['43'], -1, 1)
    await db.run(`INSERT INTO history_events (wikidata_id, title, description, event_year, event_month, event_day, importance, category, topics, source)
      VALUES ('Q7', '秦统一六国', '秦王嬴政', -221, NULL, NULL, 90, '政权兴亡', 'CHINA', 'WIKIDATA')`)
    await due('DATES', ['Q7'], 1)

    const items = await quick.dueItems(db, TODAY, 10)

    expect(items.map(i => `${i.module}:${i.key}`)).toEqual(['OBJECT:07', 'CARD_CODE:HQ', 'DATES:Q7', 'PAO:42'])
    expect(items[0]).toEqual({ module: 'OBJECT', key: '07', front: '07', back: expect.any(String), hint: expect.any(String) })
    expect(items[2]).toEqual(expect.objectContaining({ front: '秦统一六国', hint: '秦王嬴政', date: { year: -221, month: null, day: null } }))
    expect(items[3].back).toMatch(/ · .+ · /)
    expect(await quick.dueItems(db, TODAY, 2)).toHaveLength(2)
  })

  it('leaves out items whose content is gone, suspended or hidden, and counts the same way', async () => {
    const deck = await knowledge.createDeck(db, { name: 'D' })
    await knowledge.importCards(db, deck.id, [{ question: 'Q1', answer: 'A1' }, { question: 'Q2', answer: 'A2' }])
    const [c1, c2] = (await db.all('SELECT id FROM knowledge_cards ORDER BY id')).map(r => String(r.id))
    await due('KNOWLEDGE', [c1, c2], 1)
    await db.run('UPDATE knowledge_cards SET suspended = 1 WHERE id = ?', [Number(c2)])
    await db.run(`INSERT INTO history_events (wikidata_id, title, event_year, importance, category, topics, source, status)
      VALUES ('Q8', '隐藏的事件', 1900, 50, '战争', 'WORLD', 'WIKIDATA', 'UNIMPORTANT')`)
    await due('DATES', ['Q8', 'Q404'], 1)
    await due('PAO', ['ZZ'], 1)

    expect((await quick.dueItems(db, TODAY, 10)).map(i => i.front)).toEqual(['Q1'])
    expect(await quick.dueSummary(db, TODAY)).toEqual({
      total: 1,
      modules: [
        { module: 'PAO', due: 0 }, { module: 'OBJECT', due: 0 }, { module: 'CARD_CODE', due: 0 },
        { module: 'KNOWLEDGE', due: 1 }, { module: 'DATES', due: 0 },
      ],
    })
  })
})
