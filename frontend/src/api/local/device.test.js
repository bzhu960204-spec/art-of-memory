// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase } from './db/database'
import { initDatabase } from './db'
import * as backup from './services/backup'
import * as history from './services/history'
import * as knowledge from './services/knowledge'

/**
 * The phone's SQLite runs behind the WebView bridge (each call costs a few ms) and Android's system SQLite may accept
 * only 999 bound parameters per statement — sql.js has neither limit, so this driver enforces both for the tests.
 */
async function deviceLikeDb() {
  const raw = await createSqlJsDriver()
  const stats = { calls: 0 }
  const guarded = { ...raw }
  for (const method of ['exec', 'all', 'run']) {
    guarded[method] = (sql, params = []) => {
      stats.calls++
      if (params.length > 999) throw new Error(`${params.length} parameters in one statement`)
      return raw[method](sql, params)
    }
  }
  const db = await initDatabase(createDatabase(guarded))
  return { db, stats }
}

const TOPICS = ['WORLD', 'CHINA', 'USA', 'UK', 'FRANCE', 'RUSSIA', 'TECH']
const bank = (n) => Array.from({ length: n }, (_, i) => ({
  wikidataId: `Q${i + 1}`, title: `事件${i}`, year: 1000 + (i % 1000), month: i % 3 ? 5 : null, day: i % 3 ? 7 : null,
  importance: 20 + (i % 150), category: ['战争', '条约', '科技', '政权兴亡'][i % 4], topics: TOPICS[i % 7], status: 'ACTIVE',
}))

describe('large data on the device', () => {
  it('imports the full history bank and schedules a long round in a few bridge calls', async () => {
    const { db, stats } = await deviceLikeDb()
    const events = bank(3000)

    stats.calls = 0
    const report = await backup.importBackup(db, JSON.stringify({ formatVersion: 2, kind: 'history-bank', data: { historyEvents: events } }))
    expect(report.sections.historyEvents.added).toBe(3000)
    expect(stats.calls).toBeLessThan(100)

    stats.calls = 0
    await history.recordAnswers(db, events.slice(0, 1500).map((e, i) => ({ wikidataId: e.wikidataId, outcome: ['CORRECT', 'WRONG', 'KNOWN'][i % 3] })), '2026-12-29')
    expect(stats.calls).toBeLessThan(30)
    expect((await history.getStats(db, 'ALL', '2026-12-30')).learned).toBe(1500)

    // A desktop backup with the bank and its review schedules, merged again into the same phone
    const exported = await backup.exportBackup(db)
    stats.calls = 0
    const again = await backup.importBackup(db, JSON.stringify(exported))
    expect(again.sections.historyEvents).toEqual({ added: 0, updated: 0, unchanged: 3000, skipped: 0 })
    expect(stats.calls).toBeLessThan(200)
  })

  it('deletes a deck of thousands of studied cards', async () => {
    const { db } = await deviceLikeDb()
    const deck = await knowledge.createDeck(db, { name: '大卡组' })
    await knowledge.importCards(db, deck.id, Array.from({ length: 1500 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` })))
    const ids = (await db.all('SELECT id FROM knowledge_cards')).map(r => r.id)
    await knowledge.recordReviews(db, ids.map(cardId => ({ cardId, rating: 1 })), '2026-12-29')

    await knowledge.deleteDeck(db, deck.id)

    expect(await db.get("SELECT COUNT(*) AS n FROM srs_cards WHERE module_type = 'KNOWLEDGE'")).toEqual({ n: 0 })
  })
})
