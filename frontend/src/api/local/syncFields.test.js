// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase } from './db/database'
import { initDatabase } from './db'
import { migrate, MIGRATIONS } from './db/migrations'
import * as backup from './services/backup'
import * as codes from './services/codes'
import * as knowledge from './services/knowledge'
import * as palaces from './services/palaces'

// Same rules as backend SyncFieldsTest: edit times, card uuids and records of deletions
const LONG_AGO = '2020-01-01T00:00:00'
let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

const updatedTime = async (table, id) => (await db.get(`SELECT updated_time FROM ${table} WHERE id = ?`, [id])).updated_time
const tombstone = (type, key) => db.get('SELECT * FROM sync_tombstones WHERE entity_type = ? AND sync_key = ?', [type, key])

describe('sync fields', () => {
  it('editing the text of a code stamps it but changing its weight does not', async () => {
    const code = await db.get("SELECT * FROM object_codes WHERE number_string = '01'")
    await db.run('UPDATE object_codes SET updated_time = ? WHERE id = ?', [LONG_AGO, code.id])

    await codes.updateWeights(db, 'OBJECT', [{ numberString: '01', delta: 2 }])
    await codes.update(db, 'OBJECT', '01', { objectName: code.object_name })
    expect(await updatedTime('object_codes', code.id)).toBe(LONG_AGO)

    await codes.update(db, 'OBJECT', '01', { objectName: `${code.object_name}!` })
    expect(await updatedTime('object_codes', code.id) > LONG_AGO).toBe(true)
  })

  it('new cards get a uuid and an edit time; deleting a deck records the deck and its cards', async () => {
    const deckId = (await knowledge.createDeck(db, { name: 'Deck' })).id
    const cardId = (await knowledge.addCard(db, deckId, { question: 'Q', answer: 'A' })).id
    const card = await db.get('SELECT * FROM knowledge_cards WHERE id = ?', [cardId])
    const deck = await db.get('SELECT * FROM knowledge_decks WHERE id = ?', [deckId])
    expect(card.uuid).toHaveLength(36)
    expect(card.updated_time).not.toBeNull()

    await knowledge.deleteDeck(db, deckId)

    expect(await tombstone('deck', deck.uuid)).toBeDefined()
    expect(await tombstone('card', card.uuid)).toBeDefined()
  })

  it('changing the route stamps the palace but training on it does not', async () => {
    const { id } = await palaces.create(db, { name: 'Home' })
    const [locus] = (await palaces.replaceLoci(db, id, [{ name: 'Door' }])).loci
    await db.run('UPDATE memory_palaces SET updated_time = ? WHERE id = ?', [LONG_AGO, id])

    await palaces.recordUsage(db, id, { used: [locus.id] })
    expect(await updatedTime('memory_palaces', id)).toBe(LONG_AGO)

    await palaces.replaceLoci(db, id, [{ id: locus.id, name: 'Front door' }])
    expect(await updatedTime('memory_palaces', id) > LONG_AGO).toBe(true)
  })

  it('an imported card matches by uuid even after its question changed', async () => {
    const deckId = (await knowledge.createDeck(db, { name: 'Deck' })).id
    const cardId = (await knowledge.addCard(db, deckId, { question: 'Old question', answer: 'A' })).id
    const { uuid } = await db.get('SELECT uuid FROM knowledge_cards WHERE id = ?', [cardId])
    const deck = await db.get('SELECT uuid FROM knowledge_decks WHERE id = ?', [deckId])

    await backup.importBackup(db, JSON.stringify({
      formatVersion: 2, kind: 'full-backup', data: {
        knowledgeDecks: [{ id: 1, uuid: deck.uuid, name: 'Deck' }],
        knowledgeCards: [{ id: 5, uuid, deckId: 1, question: 'New question', answer: 'B' }],
      },
    }))

    expect(await db.all('SELECT uuid, question, answer FROM knowledge_cards')).toEqual([{ uuid, question: 'New question', answer: 'B' }])
  })

  it('the migration gives existing cards a uuid and takes their creation time as their edit time', async () => {
    const old = createDatabase(await createSqlJsDriver())
    await migrate(old, MIGRATIONS.filter(m => m.version < 4))
    await old.run("INSERT INTO knowledge_decks (uuid, name, created_time) VALUES ('d', 'Deck', '2025-05-01T10:00:00.123456')")
    await old.run("INSERT INTO knowledge_cards (deck_id, question, answer, created_time) VALUES (1, 'Q1', 'A', '2025-05-01T10:00:00')")
    await old.run("INSERT INTO knowledge_cards (deck_id, question, answer, created_time) VALUES (1, 'Q2', 'A', '2025-05-02T10:00:00')")

    await migrate(old)

    const cards = await old.all('SELECT uuid, updated_time FROM knowledge_cards ORDER BY id')
    expect(cards.map(c => c.updated_time)).toEqual(['2025-05-01T10:00:00', '2025-05-02T10:00:00'])
    expect(new Set(cards.map(c => c.uuid)).size).toBe(2)
    expect((await old.get('SELECT updated_time FROM knowledge_decks')).updated_time).toBe('2025-05-01T10:00:00')
  })
})
