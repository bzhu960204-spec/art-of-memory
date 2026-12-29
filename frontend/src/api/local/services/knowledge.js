import { chunks } from '../db/database'
import { now } from '../time'
import { ValidationError } from '../validation'
import * as srs from './srs'
import { recordDeletion, setWithStamp, TOMBSTONE } from './syncFields'

/** Question / answer decks studied with spaced repetition, ported from the backend KnowledgeService. */
const MODULE = 'KNOWLEDGE'
// Keys of backend HistoryTopics.ALL; a deck may be linked to one of them
const TOPIC_KEYS = new Set(['WORLD', 'CHINA', 'USA', 'UK', 'FRANCE', 'RUSSIA', 'TECH'])

const blankToNull = (s) => (s == null || String(s).trim() === '' ? null : String(s).trim())

/** Map of item key (card id) → srs row. */
async function schedule(db) {
  return new Map((await db.all('SELECT * FROM srs_cards WHERE module_type = ?', [MODULE])).map(r => [r.item_key, r]))
}

function cardView(card, srsRow) {
  return {
    id: card.id,
    deckId: card.deck_id,
    question: card.question,
    answer: card.answer,
    note: card.note,
    suspended: card.suspended === 1,
    dueDate: srsRow?.due_date ?? null,
    intervalDays: srsRow?.interval_days ?? null,
  }
}

async function deck(db, id) {
  const row = await db.get('SELECT * FROM knowledge_decks WHERE id = ?', [Number(id)])
  if (!row) throw new ValidationError(`卡组不存在: ${id}`)
  return row
}

async function card(db, id) {
  const row = await db.get('SELECT * FROM knowledge_cards WHERE id = ?', [Number(id)])
  if (!row) throw new ValidationError(`卡片不存在: ${id}`)
  return row
}

function deckFields(req) {
  const name = blankToNull(req?.name)
  if (!name) throw new ValidationError('卡组名称不能为空')
  if (name.length > 100) throw new ValidationError('卡组名称最多 100 个字')
  const description = blankToNull(req.description)
  if (description && description.length > 500) throw new ValidationError('描述最多 500 个字')
  const topic = blankToNull(req.topic)
  if (topic != null && !TOPIC_KEYS.has(topic)) throw new ValidationError(`未知的学习主题: ${topic}`)
  return { name, description, topic }
}

function cardFields(req) {
  const question = blankToNull(req?.question)
  const answer = blankToNull(req?.answer)
  if (!question || !answer) throw new ValidationError('问题和答案都不能为空')
  if (question.length > 500) throw new ValidationError('问题最多 500 个字')
  if (answer.length > 1000) throw new ValidationError('答案最多 1000 个字')
  const note = blankToNull(req.note)
  if (note && note.length > 1000) throw new ValidationError('备注最多 1000 个字')
  return { question, answer, note, ...(req.suspended != null ? { suspended: req.suspended ? 1 : 0 } : {}) }
}

export async function listDecks(db, today) {
  const sched = await schedule(db)
  const active = await db.all('SELECT id, deck_id FROM knowledge_cards WHERE suspended = 0')
  const decks = await db.all('SELECT * FROM knowledge_decks ORDER BY created_time, id')
  return decks.map(d => {
    const list = active.filter(c => c.deck_id === d.id)
    const learned = list.filter(c => sched.has(String(c.id))).length
    const due = list.filter(c => sched.get(String(c.id))?.due_date <= today).length
    return { id: d.id, name: d.name, description: d.description, topic: d.topic, cards: list.length, fresh: list.length - learned, learned, due }
  })
}

export async function createDeck(db, req) {
  const fields = deckFields(req)
  const stamp = now()
  const { lastId } = await db.run(
    'INSERT INTO knowledge_decks (uuid, name, description, topic, created_time, updated_time) VALUES (?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), fields.name, fields.description, fields.topic, stamp, stamp])
  return { id: lastId, ...fields, cards: 0, fresh: 0, learned: 0, due: 0 }
}

export async function updateDeck(db, id, req) {
  const fields = deckFields(req)
  await deck(db, id)
  const set = setWithStamp(fields)
  await db.run(`UPDATE knowledge_decks SET ${set.sql} WHERE id = ?`, [...set.params, Number(id)])
  return null
}

async function forgetProgress(tx, cardIds) {
  for (const ids of chunks(cardIds)) {
    await tx.run(`DELETE FROM srs_cards WHERE module_type = ? AND item_key IN (${ids.map(() => '?').join(', ')})`,
      [MODULE, ...ids.map(String)])
  }
}

/** Deletes the deck with its cards and their review schedule. */
export async function deleteDeck(db, id) {
  const row = await deck(db, id)
  await db.transaction(async tx => {
    const list = await tx.all('SELECT id, uuid FROM knowledge_cards WHERE deck_id = ?', [Number(id)])
    await forgetProgress(tx, list.map(r => r.id))
    for (const c of list) await recordDeletion(tx, TOMBSTONE.CARD, c.uuid)
    await recordDeletion(tx, TOMBSTONE.DECK, row.uuid)
    await tx.run('DELETE FROM knowledge_cards WHERE deck_id = ?', [Number(id)])
    await tx.run('DELETE FROM knowledge_decks WHERE id = ?', [Number(id)])
  })
  return null
}

export async function listCards(db, deckId) {
  await deck(db, deckId)
  const sched = await schedule(db)
  return (await db.all('SELECT * FROM knowledge_cards WHERE deck_id = ? ORDER BY id', [Number(deckId)]))
    .map(c => cardView(c, sched.get(String(c.id))))
}

export async function addCard(db, deckId, req) {
  const fields = cardFields(req)
  await deck(db, deckId)
  const row = { deck_id: Number(deckId), suspended: 0, ...fields }
  const stamp = now()
  const { lastId } = await db.run(
    'INSERT INTO knowledge_cards (uuid, deck_id, question, answer, note, suspended, created_time, updated_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), row.deck_id, row.question, row.answer, row.note, row.suspended, stamp, stamp])
  return cardView({ id: lastId, ...row }, null)
}

export async function updateCard(db, id, req) {
  const fields = cardFields(req)
  const row = await card(db, id)
  const next = { ...row, ...fields }
  const set = setWithStamp({ question: next.question, answer: next.answer, note: next.note, suspended: next.suspended })
  await db.run(`UPDATE knowledge_cards SET ${set.sql} WHERE id = ?`, [...set.params, row.id])
  return cardView(next, (await schedule(db)).get(String(row.id)))
}

export async function deleteCard(db, id) {
  const row = await card(db, id)
  await db.transaction(async tx => {
    await forgetProgress(tx, [row.id])
    await recordDeletion(tx, TOMBSTONE.CARD, row.uuid)
    await tx.run('DELETE FROM knowledge_cards WHERE id = ?', [row.id])
  })
  return null
}

/** Forgets the review schedule, so the card is studied as new again. */
export async function resetProgress(db, id) {
  const row = await card(db, id)
  await forgetProgress(db, [row.id])
  return null
}

/** Adds cards, or updates the answer and note of an existing card with the same question. */
export async function importCards(db, deckId, items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 5000) throw new ValidationError('一次最多导入 5000 张卡片')
  const parsed = items.map(cardFields)
  await deck(db, deckId)
  return db.transaction(async tx => {
    const byQuestion = new Map()
    for (const c of await tx.all('SELECT * FROM knowledge_cards WHERE deck_id = ? ORDER BY id', [Number(deckId)])) {
      if (!byQuestion.has(c.question.trim())) byQuestion.set(c.question.trim(), c)
    }
    const touched = new Set()
    let added = 0
    let updated = 0
    const stamp = now()
    for (const item of parsed) {
      let row = byQuestion.get(item.question)
      if (!row) {
        const { lastId } = await tx.run(
          'INSERT INTO knowledge_cards (uuid, deck_id, question, answer, note, suspended, created_time, updated_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), Number(deckId), item.question, item.answer, item.note, item.suspended ?? 0, stamp, stamp])
        row = { id: lastId, suspended: 0, ...item }
        byQuestion.set(item.question, row)
        touched.add(row.id)
        added++
        continue
      }
      if (!touched.has(row.id)) {
        touched.add(row.id)
        updated++
      }
      Object.assign(row, item)
      const set = setWithStamp({ question: row.question, answer: row.answer, note: row.note, suspended: row.suspended }, stamp)
      await tx.run(`UPDATE knowledge_cards SET ${set.sql} WHERE id = ?`, [...set.params, row.id])
    }
    return { added, updated }
  })
}

/**
 * A study session: due cards (most overdue first), then up to `newLimit` cards never studied, in the order they were
 * added. deckId null = all decks.
 */
export async function session(db, { deckId, newLimit = 10, dueLimit = 100 } = {}, today) {
  if (!Number.isInteger(newLimit) || newLimit < 0 || newLimit > 100) throw new ValidationError('newLimit 必须在 0–100 之间')
  if (!Number.isInteger(dueLimit) || dueLimit < 0 || dueLimit > 500) throw new ValidationError('dueLimit 必须在 0–500 之间')
  if (deckId != null) await deck(db, deckId)
  const sched = await schedule(db)
  const active = deckId == null
    ? await db.all('SELECT * FROM knowledge_cards WHERE suspended = 0 ORDER BY id')
    : await db.all('SELECT * FROM knowledge_cards WHERE suspended = 0 AND deck_id = ? ORDER BY id', [Number(deckId)])
  const due = active.filter(c => sched.get(String(c.id))?.due_date <= today)
    .sort((a, b) => {
      const sa = sched.get(String(a.id))
      const sb = sched.get(String(b.id))
      return sa.due_date.localeCompare(sb.due_date) || sa.ease_factor - sb.ease_factor
    })
    .slice(0, dueLimit)
    .map(c => cardView(c, sched.get(String(c.id))))
  const fresh = active.filter(c => !sched.has(String(c.id))).slice(0, newLimit).map(c => cardView(c, null))
  return { due, fresh }
}

/** Schedules the reviewed cards; only the first rating of a card in the list counts (later ones are re-tries). */
export async function recordReviews(db, reviews, today) {
  if (!Array.isArray(reviews) || reviews.length < 1) throw new ValidationError('复习结果不能为空')
  for (const r of reviews) {
    if (!Number.isInteger(r?.cardId) || ![1, 2, 3].includes(r.rating)) throw new ValidationError('复习结果格式错误')
  }
  const ids = [...new Set(reviews.map(r => r.cardId))]
  const known = new Set()
  for (const chunk of chunks(ids)) {
    (await db.all(`SELECT id FROM knowledge_cards WHERE id IN (${chunk.map(() => '?').join(', ')})`, chunk)).forEach(r => known.add(r.id))
  }
  const ratings = new Map()
  for (const r of reviews) {
    if (known.has(r.cardId) && !ratings.has(String(r.cardId))) ratings.set(String(r.cardId), r.rating)
  }
  await srs.recordRatings(db, MODULE, ratings, today)
  return null
}
