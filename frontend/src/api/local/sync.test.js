// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase } from './db/database'
import { initDatabase } from './db'
import * as sync from './services/sync'

// Shared with the backend's SyncServiceTest, so both apps apply the same sync rules
const FIXTURES = new URL('../../../../backend/src/test/resources/sync/', import.meta.url)
const fixture = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(name, FIXTURES)), 'utf8'))

// The fixture describes the computer applying the phone's changes
const AS_COMPUTER = { ties: 'local' }

let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

/** The sections of everything collected that the fixture checks. */
async function state() {
  const all = await sync.collectChanges(db)
  return {
    objectCodes: all.objectCodes.filter(c => ['01', '02'].includes(c.numberString)),
    palaceImages: all.palaceImages,
    knowledgeDecks: all.knowledgeDecks,
    knowledgeCards: all.knowledgeCards,
    memoryPalaces: all.memoryPalaces,
    tombstones: all.tombstones,
    srsCards: all.progress.srsCards.filter(s => s.moduleType === 'KNOWLEDGE'),
  }
}

describe('sync', () => {
  it('applies the shared fixture like the computer', async () => {
    const expected = fixture('expected.json')
    await sync.applyChanges(db, fixture('local.json'), AS_COMPUTER)

    const { snapshot, ...report } = await sync.applyChanges(db, fixture('incoming.json'), AS_COMPUTER)

    expect(snapshot).toEqual(expect.any(String))
    expect(report).toEqual(expected.report)
    expect(await state()).toEqual(expected.state)
  })

  it('applying the same changes again changes nothing', async () => {
    await sync.applyChanges(db, fixture('local.json'), AS_COMPUTER)
    await sync.applyChanges(db, fixture('incoming.json'), AS_COMPUTER)

    const again = await sync.applyChanges(db, fixture('incoming.json'), AS_COMPUTER)

    for (const c of Object.values(again.content)) expect([c.added, c.updated, c.deleted]).toEqual([0, 0, 0])
    expect(again.progress.srsCards.updated).toBe(0)
  })

  it('collecting since a time only sends later cards and deletions', async () => {
    await sync.applyChanges(db, fixture('local.json'))

    const changes = await sync.collectChanges(db, '2026-01-12T00:00:00')

    expect(changes.knowledgeCards.map(c => c.uuid)).toEqual(['c5'])
    expect(changes.tombstones.map(t => t.syncKey)).toEqual(['c-dead'])
    expect(changes.knowledgeDecks).toHaveLength(2)
    expect(changes.progress.words).toBeUndefined()
  })

  it('the computer and the phone end up with the same content after exchanging their changes', async () => {
    const phone = await initDatabase(createDatabase(await createSqlJsDriver()))
    await sync.applyChanges(db, fixture('local.json'), AS_COMPUTER)
    await sync.applyChanges(phone, fixture('incoming.json'))

    const { missingImages } = await sync.applyChanges(db, await sync.collectChanges(phone), AS_COMPUTER)
    expect(missingImages).toEqual(['img-new.png'])
    await sync.applyChanges(db, await sync.collectChanges(phone, null, { withImages: missingImages }), AS_COMPUTER)
    await sync.applyChanges(phone, await sync.collectChanges(db))

    const content = async (d) => {
      const { since: _since, progress, ...rest } = await sync.collectChanges(d)
      return { ...rest, srsCards: progress.srsCards }
    }
    expect(await content(db)).toEqual(await content(phone))
  })

  it('on equal edit times the phone takes the computer\'s version, e.g. codes edited before edit times existed', async () => {
    const computer = await initDatabase(createDatabase(await createSqlJsDriver()))
    await computer.run("UPDATE object_codes SET object_name = 'Computer' WHERE number_string = '01'")
    await db.run("UPDATE object_codes SET object_name = 'Phone' WHERE number_string = '01'")

    await sync.applyChanges(computer, await sync.collectChanges(db), AS_COMPUTER)
    await sync.applyChanges(db, await sync.collectChanges(computer))

    for (const d of [computer, db]) {
      expect(await d.get("SELECT object_name FROM object_codes WHERE number_string = '01'")).toEqual({ object_name: 'Computer' })
    }
  })
})
