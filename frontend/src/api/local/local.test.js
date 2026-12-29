// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import { MIGRATIONS } from './db/migrations'
import { addDays } from './time'
import * as srs from './services/srs'
import * as pao from './services/pao'
import * as wrongItems from './services/wrongItems'
import * as records from './services/records'
import { api as localApi } from './index'
import { api as remoteApi } from '../remote'

const TODAY = '2026-10-31'
const review = (numberString, rating) => ({ numberString, rating, responseMs: 1000 })

async function openTestDb() {
  return initDatabase(createDatabase(await createSqlJsDriver()))
}

let db
beforeEach(async () => {
  db = await openTestDb()
})

describe('local database', () => {
  it('seeds the default codes and word bank like the backend', async () => {
    expect(await countRows(db, 'pao_codes')).toBe(100)
    expect(await countRows(db, 'object_codes')).toBe(100)
    expect(await db.get("SELECT person FROM pao_codes WHERE number_string = '00'")).toEqual({ person: '望远镜' })
    // data.sql words listed in the bank get its category; the rest stay uncategorised (counted as concrete)
    expect(await db.get("SELECT category FROM words WHERE word = '仙人掌'")).toEqual({ category: 'CONCRETE' })
    expect(await countRows(db, 'words')).toBeGreaterThan(1200)
  })

  it('re-opening keeps user data: migrations run once and seeds never overwrite', async () => {
    await db.run("UPDATE pao_codes SET person = '我的编码' WHERE number_string = '00'")
    await db.run("INSERT INTO words (word, category) VALUES ('自定义词', NULL)")

    await initDatabase(db)

    expect(await db.get("SELECT person FROM pao_codes WHERE number_string = '00'")).toEqual({ person: '我的编码' })
    expect(await countRows(db, 'pao_codes')).toBe(100)
    expect(await countRows(db, 'schema_migrations')).toBe(MIGRATIONS.length)
    expect(await db.get("SELECT COUNT(*) AS n FROM words WHERE word = '自定义词'")).toEqual({ n: 1 })
  })

  it('rolls a failed transaction back and keeps serving later ones', async () => {
    await expect(db.transaction(async tx => {
      await tx.run("INSERT INTO app_meta (key, value) VALUES ('a', '1')")
      throw new Error('boom')
    })).rejects.toThrow('boom')

    await db.transaction(tx => tx.run("INSERT INTO app_meta (key, value) VALUES ('b', '2')"))

    expect(await db.all("SELECT key FROM app_meta WHERE key IN ('a', 'b')")).toEqual([{ key: 'b' }])
  })
})

// Ported from backend SrsServiceTest so both apps schedule identically
describe('SM-2 (srs service)', () => {
  const newCard = () => ({ itemKey: '00', easeFactor: 2.5, intervalDays: 0, repetitions: 0 })

  it('grows the interval 1, 6, then by ease', () => {
    let card = srs.schedule(newCard(), 5, TODAY)
    expect(card.intervalDays).toBe(1)
    card = srs.schedule(card, 5, TODAY)
    expect(card.intervalDays).toBe(6)
    card = srs.schedule(card, 5, TODAY)

    expect(card.repetitions).toBe(3)
    expect(card.easeFactor).toBeCloseTo(2.8, 9)
    expect(card.intervalDays).toBe(16) // round(6 * 2.7)
    expect(card.dueDate).toBe(addDays(TODAY, 16))
  })

  it('resets on failure and never lowers the ease below the minimum', () => {
    let card = srs.schedule(srs.schedule(newCard(), 5, TODAY), 5, TODAY)
    for (let i = 0; i < 10; i++) card = srs.schedule(card, 1, TODAY)

    expect(card.repetitions).toBe(0)
    expect(card.intervalDays).toBe(1)
    expect(card.easeFactor).toBe(srs.MIN_EASE)
    expect(card.dueDate).toBe('2026-11-01')
  })

  it('maps ratings to SM-2 quality', () => {
    expect([1, 2, 3].map(srs.qualityOf)).toEqual([5, 3, 1])
  })

  it('only counts the first rating of a re-queued card', async () => {
    await srs.recordReview(db, 'OBJECT', [review('12', 3), review('12', 1)], TODAY)

    const card = await db.get("SELECT repetitions, due_date FROM srs_cards WHERE module_type = 'OBJECT' AND item_key = '12'")
    expect(card).toEqual({ repetitions: 0, due_date: '2026-11-01' })
  })

  it('lists due items most overdue first and excludes future cards', async () => {
    await srs.recordReview(db, 'PAO', [review('01', 3)], addDays(TODAY, -5))
    await srs.recordReview(db, 'PAO', [review('02', 3)], addDays(TODAY, -2))
    await srs.recordReview(db, 'PAO', [review('03', 1)], TODAY)

    expect(await srs.dueItems(db, 'PAO', TODAY, 10)).toEqual(['01', '02'])
    expect(await srs.stats(db, 'PAO', TODAY)).toEqual({ due: 2, learned: 3 })
  })

  it('keeps the first-learned time when a card is reviewed again', async () => {
    await srs.recordReview(db, 'PAO', [review('05', 1)], TODAY)
    await db.run("UPDATE srs_cards SET created_time = '2020-01-01T00:00:00' WHERE item_key = '05'")

    await srs.recordReview(db, 'PAO', [review('05', 1)], addDays(TODAY, 1))

    expect(await db.get("SELECT created_time, repetitions FROM srs_cards WHERE item_key = '05'"))
      .toEqual({ created_time: '2020-01-01T00:00:00', repetitions: 2 })
  })
})

describe('PAO and wrong items', () => {
  it('starts a session with due cards and fills it up without duplicates', async () => {
    await srs.recordReview(db, 'PAO', [review('07', 3), review('08', 3)], addDays(TODAY, -2))

    const session = await pao.getSessionCards(db, 20, TODAY)

    expect(session).toHaveLength(20)
    expect(session.slice(0, 2).map(c => c.numberString).sort()).toEqual(['07', '08'])
    expect(new Set(session.map(c => c.numberString)).size).toBe(20)
    expect(session[0]).toEqual(expect.objectContaining({ id: expect.any(Number), person: expect.any(String) }))
  })

  it('wrong items decay when answered correctly and disappear at zero', async () => {
    await wrongItems.recordReview(db, 'OBJECT', [review('20', 3), review('20', 3), review('21', 2)])
    expect(await errorCount('20')).toBe(2)

    await wrongItems.recordReview(db, 'OBJECT', [review('20', 1), review('21', 1)])

    expect(await errorCount('20')).toBe(1)
    expect(await errorCount('21')).toBe(0)
  })

  it('a card missed then correct in the same session does not decay', async () => {
    await wrongItems.recordReview(db, 'OBJECT', [review('30', 3)])

    await wrongItems.recordReview(db, 'OBJECT', [review('30', 2), review('30', 1)])

    expect(await errorCount('30')).toBe(2)
  })

  it('a PAO review updates both the schedule and the wrong items', async () => {
    await pao.processReview(db, [review('42', 3), review('43', 1)], TODAY)

    expect(await srs.stats(db, 'PAO', addDays(TODAY, 1))).toEqual({ due: 2, learned: 2 })
    expect(await db.all("SELECT item_content FROM wrong_items WHERE module_type = 'PAO'")).toEqual([{ item_content: '42' }])
  })

  async function errorCount(key) {
    return (await db.get("SELECT error_count FROM wrong_items WHERE module_type = 'OBJECT' AND item_content = ?", [key]))
      ?.error_count ?? 0
  }
})

describe('training records', () => {
  it('saves a session with the accuracy clamped and practice as the default mode', async () => {
    const saved = await records.save(db, { moduleType: 'PAO', durationSeconds: 60, accuracyRate: 1.4, totalItems: 20 })

    expect(saved).toEqual(expect.objectContaining({ moduleType: 'PAO', accuracyRate: 1, mode: 'PRACTICE', score: null }))
    expect(await records.getRecent(db, 'PAO', 20)).toEqual([saved])
  })

  it('rejects unknown modules', async () => {
    await expect(records.save(db, { moduleType: 'NOPE', durationSeconds: 1, accuracyRate: 1, totalItems: 1 }))
      .rejects.toThrow('未知的训练模块')
  })
})

describe('local api', () => {
  it('offers exactly the methods of the remote api, so pages work unchanged on the phone', () => {
    expect(Object.keys(localApi).sort()).toEqual(Object.keys(remoteApi).sort())
  })
})
