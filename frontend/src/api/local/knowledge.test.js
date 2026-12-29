// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import * as knowledge from './services/knowledge'

// Ported from backend KnowledgeControllerTest
const TODAY = '2026-10-31'
let db
let deckId
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
  deckId = (await knowledge.createDeck(db, { name: '科技常识', topic: 'TECH' })).id
})

const importCards = (items) => knowledge.importCards(db, deckId, items)
const cardIds = async () => (await db.all('SELECT id FROM knowledge_cards ORDER BY id')).map(r => r.id)

describe('knowledge cards', () => {
  it('import adds new cards and updates cards with the same question', async () => {
    await importCards([{ question: 'HTTP 默认端口？', answer: '80' }, { question: 'TCP 握手几次？', answer: '2' }])

    expect(await importCards([{ question: ' TCP 握手几次？ ', answer: '3', note: 'SYN, SYN-ACK, ACK' }, { question: 'HTTPS 默认端口？', answer: '443' }]))
      .toEqual({ added: 1, updated: 1 })
    const list = await knowledge.listCards(db, deckId)
    expect(list).toHaveLength(3)
    expect(list[1]).toEqual({ id: expect.any(Number), deckId, question: 'TCP 握手几次？', answer: '3', note: 'SYN, SYN-ACK, ACK', suspended: false, dueDate: null, intervalDays: null })
    expect((await knowledge.listDecks(db, TODAY))[0]).toEqual({ id: deckId, name: '科技常识', description: null, topic: 'TECH', cards: 3, fresh: 3, learned: 0, due: 0 })
  })

  it('studied cards leave the new pile and come back when due', async () => {
    await importCards([{ question: 'Q1', answer: 'A1' }, { question: 'Q2', answer: 'A2' }, { question: 'Q3', answer: 'A3' }])
    const [first, second] = await cardIds()

    const s1 = await knowledge.session(db, { deckId, newLimit: 2 }, TODAY)
    expect(s1.fresh.map(c => c.question)).toEqual(['Q1', 'Q2'])
    expect(s1.due).toEqual([])

    // Only the first rating of a card counts: Q1 is forgotten, then remembered on the retry
    await knowledge.recordReviews(db, [{ cardId: first, rating: 3 }, { cardId: second, rating: 1 }, { cardId: first, rating: 1 }], TODAY)
    expect(await db.get("SELECT repetitions FROM srs_cards WHERE module_type = 'KNOWLEDGE' AND item_key = ?", [String(first)]))
      .toEqual({ repetitions: 0 })

    const s2 = await knowledge.session(db, { deckId }, TODAY)
    expect(s2.fresh.map(c => c.question)).toEqual(['Q3'])
    expect(s2.due).toEqual([])

    await db.run('UPDATE srs_cards SET due_date = ?', [TODAY])
    expect((await knowledge.session(db, {}, TODAY)).due).toHaveLength(2)
    expect((await knowledge.listDecks(db, TODAY))[0]).toEqual(expect.objectContaining({ learned: 2, due: 2 }))

    // Deleting a card or resetting it forgets its schedule
    await knowledge.resetProgress(db, first)
    await knowledge.deleteCard(db, second)
    expect(await countRows(db, 'srs_cards')).toBe(0)
  })

  it('does not study suspended cards', async () => {
    await importCards([{ question: 'Q1', answer: 'A1' }])
    const [id] = await cardIds()

    expect((await knowledge.updateCard(db, id, { question: 'Q1', answer: 'A1', suspended: true })).suspended).toBe(true)
    expect((await knowledge.session(db, {}, TODAY)).fresh).toEqual([])
  })

  it('deleting a deck deletes its cards and schedules', async () => {
    await importCards([{ question: 'Q1', answer: 'A1' }])
    const [id] = await cardIds()
    await knowledge.recordReviews(db, [{ cardId: id, rating: 1 }], TODAY)

    await knowledge.deleteDeck(db, deckId)

    expect(await countRows(db, 'knowledge_cards')).toBe(0)
    expect(await countRows(db, 'srs_cards')).toBe(0)
  })

  it('new decks get a stable uuid for backups', async () => {
    expect((await db.get('SELECT uuid FROM knowledge_decks WHERE id = ?', [deckId])).uuid).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('rejects invalid requests', async () => {
    await expect(knowledge.createDeck(db, { name: 'X', topic: 'MARS' })).rejects.toThrow('未知的学习主题')
    await expect(knowledge.createDeck(db, { name: ' ' })).rejects.toThrow('不能为空')
    await expect(importCards([{ question: 'Q', answer: '' }])).rejects.toThrow('不能为空')
    await expect(knowledge.recordReviews(db, [{ cardId: 1, rating: 4 }], TODAY)).rejects.toThrow('格式错误')
    await expect(knowledge.listCards(db, 999999)).rejects.toThrow('卡组不存在')
  })
})
