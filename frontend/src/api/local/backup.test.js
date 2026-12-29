// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import * as backup from './services/backup'

// Shared with the backend's BackupControllerTest, so both importers apply the same rules
const FIXTURES = new URL('../../../../backend/src/test/resources/backup/', import.meta.url)
const desktopV1 = readFileSync(fileURLToPath(new URL('desktop-v1.json', FIXTURES)), 'utf8')
const expected = JSON.parse(readFileSync(fileURLToPath(new URL('expected-reports.json', FIXTURES)), 'utf8'))

const openTestDb = async () => initDatabase(createDatabase(await createSqlJsDriver()))
const counts = (report) => Object.fromEntries(Object.entries(report.sections)
  .map(([key, c]) => [key, [c.added, c.updated, c.unchanged, c.skipped]]))

let db
beforeEach(async () => {
  db = await openTestDb()
})

describe('backup import', () => {
  it('imports the shared desktop fixture with the same report as the backend, and again without changes', async () => {
    expect(counts(await backup.importBackup(db, desktopV1))).toEqual(expected.first)

    expect(await db.get("SELECT person FROM pao_codes WHERE number_string = '00'")).toEqual({ person: '天文学家' })
    expect(await db.get("SELECT weight FROM object_codes WHERE number_string = '00'")).toEqual({ weight: 3 })
    const card = await db.get('SELECT id FROM knowledge_cards')
    expect(await db.get("SELECT item_key FROM srs_cards WHERE module_type = 'KNOWLEDGE'")).toEqual({ item_key: String(card.id) })
    expect(await db.all('SELECT name, use_count, image_id FROM palace_loci ORDER BY position')).toEqual([
      { name: '门口', use_count: 3, image_id: null },
      { name: '鞋柜', use_count: 2, image_id: null },
    ])
    expect(await db.get('SELECT last_train_date, current_streak, longest_streak FROM streak_records'))
      .toEqual({ last_train_date: '2026-12-19', current_streak: 5, longest_streak: 9 })

    expect(counts(await backup.importBackup(db, desktopV1))).toEqual(expected.again)
    expect(await countRows(db, 'train_records')).toBe(2)
  })

  it('previews without changing anything', async () => {
    const report = await backup.previewImport(db, desktopV1)

    expect(report.sections.trainRecords.added).toBe(2)
    expect(report.snapshot).toBeNull()
    expect(await countRows(db, 'train_records')).toBe(0)
    expect(await db.get("SELECT person FROM pao_codes WHERE number_string = '00'")).toEqual({ person: '望远镜' })
  })

  it('moves everything to another phone: an export imports into a fresh database unchanged', async () => {
    await backup.importBackup(db, desktopV1)
    await backup.importBackup(db, JSON.stringify({
      formatVersion: 2, kind: 'history-bank', source: 'desktop',
      data: {
        historyEvents: [{ wikidataId: 'Q7', title: '秦统一', year: -221, importance: 90, category: '政权兴亡', topics: 'CHINA', status: 'ACTIVE' }],
        historyTopics: [{ key: 'CHINA', name: '中国史', description: '' }],
      },
    }))
    const exported = await backup.exportBackup(db)
    expect(exported).toEqual(expect.objectContaining({ formatVersion: 2, kind: 'full-backup', source: 'mobile' }))
    expect(exported.data.knowledgeDecks[0].uuid).toMatch(/^[0-9a-f-]{36}$/)

    const other = await openTestDb()
    await backup.importBackup(other, JSON.stringify(exported))
    const again = await backup.exportBackup(other)

    const strip = (data) => JSON.parse(JSON.stringify(data, (k, v) => (k === 'id' || k === 'deckId' || k === 'palaceId' ? undefined : v)))
    for (const key of ['trainRecords', 'knowledgeDecks', 'knowledgeCards', 'memoryPalaces', 'palaceLoci', 'historyEvents', 'historyTopics', 'streak']) {
      expect(strip(again.data[key]), key).toEqual(strip(exported.data[key]))
    }
    // Knowledge reviews follow their card to its new id
    expect(again.data.srsCards.find(s => s.moduleType === 'KNOWLEDGE').itemKey).toBe(String(again.data.knowledgeCards[0].id))
    // And the phone's export is itself idempotent
    const report = await backup.importBackup(other, JSON.stringify(again))
    expect(Object.values(report.sections).every(c => c.added === 0 && c.updated === 0)).toBe(true)
  })

  it('keeps the newer review and local flags on history events', async () => {
    await db.run(`INSERT INTO srs_cards (module_type, item_key, interval_days, due_date, last_reviewed)
      VALUES ('PAO', '12', 40, '2027-01-30', '2026-12-21T08:00:00')`)
    await db.run(`INSERT INTO history_events (wikidata_id, title, event_year, importance, category, topics, source, status)
      VALUES ('Q100', '事件', 1900, 50, '战争', 'WORLD', 'WIKIDATA', 'UNIMPORTANT'),
             ('Q200', '事件', 1901, 50, '战争', 'WORLD', 'WIKIDATA', 'ACTIVE')`)

    const report = await backup.importBackup(db, JSON.stringify({
      formatVersion: 2, kind: 'history-bank', data: {
        historyEvents: [
          { wikidataId: 'Q100', title: '新标题', year: 1900, status: 'ACTIVE', topics: 'CHINA' },
          { wikidataId: 'Q200', title: '事件', year: 1901, status: 'WRONG', topics: 'WORLD' },
          { wikidataId: 'Q300', title: '新事件', year: -221, category: '政权兴亡', importance: 80, topics: 'CHINA' },
        ],
      },
    }))
    await backup.importBackup(db, desktopV1)

    expect(report.sections.historyEvents).toEqual({ added: 1, updated: 2, unchanged: 0, skipped: 0 })
    expect(await db.get("SELECT title, status, topics FROM history_events WHERE wikidata_id = 'Q100'"))
      .toEqual({ title: '新标题', status: 'UNIMPORTANT', topics: 'CHINA,WORLD' })
    expect(await db.get("SELECT status FROM history_events WHERE wikidata_id = 'Q200'")).toEqual({ status: 'WRONG' })
    expect(await db.get("SELECT interval_days FROM srs_cards WHERE module_type = 'PAO' AND item_key = '12'")).toEqual({ interval_days: 40 })
  })

  it('restores the snapshot taken before an import', async () => {
    await db.run("UPDATE pao_codes SET person = '我的编码' WHERE number_string = '00'")
    await backup.importBackup(db, desktopV1)
    const [snapshot] = await backup.listSnapshots(db)
    expect(snapshot.reason).toBe('before-import')

    await backup.restoreSnapshot(db, snapshot.id)

    expect(await countRows(db, 'train_records')).toBe(0)
    expect(await countRows(db, 'knowledge_decks')).toBe(0)
    expect(await countRows(db, 'pao_codes')).toBe(100)
    expect(await db.get("SELECT person FROM pao_codes WHERE number_string = '00'")).toEqual({ person: '我的编码' })
  })

  it('keeps only the latest snapshots', async () => {
    for (let i = 0; i < 4; i++) await backup.importBackup(db, desktopV1)

    expect(await backup.listSnapshots(db)).toHaveLength(3)
  })

  it('rejects files it cannot import', async () => {
    const rejected = (text) => backup.previewImport(db, text)
    await expect(rejected('not json')).rejects.toThrow('有效的 JSON')
    await expect(rejected('{"hello":1}')).rejects.toThrow('不是闪电记忆大师的备份文件')
    await expect(rejected('{"formatVersion":9,"data":{}}')).rejects.toThrow('版本过新')
    await expect(rejected('{"formatVersion":2,"kind":"knowledge-deck","data":{}}')).rejects.toThrow('不支持导入这类文件')
    await expect(rejected('{"formatVersion":1,"paoCodes":{"x":1}}')).rejects.toThrow('paoCodes 格式错误')
  })
})
