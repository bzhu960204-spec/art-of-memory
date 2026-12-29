import { CARD_KEYS } from '../../../utils/cards'
import { insertMany } from '../db/database'
import { ValidationError } from '../validation'
import * as srs from './srs'
import { setWithStamp } from './syncFields'
import * as wrongItems from './wrongItems'

/**
 * Object codes (00–99) and card codes (52 cards), ported from the backend ObjectService / CardCodeService, which
 * mirror each other: editing, weights for weighted training (clamped to 1..10), bulk import of existing codes and
 * reviews feeding the wrong-item list and spaced repetition.
 */
export const MIN_WEIGHT = 1
export const MAX_WEIGHT = 10

const CARD_KEY = /^[SHCD](A|[2-9]|10|J|Q|K)$/
const CARD_ORDER = new Map(CARD_KEYS.map((key, i) => [key, i]))

const SYSTEMS = {
  OBJECT: {
    table: 'object_codes',
    keyColumn: 'number_string',
    nameColumn: 'object_name',
    keyField: 'numberString',
    nameField: 'objectName',
    keyPattern: /^\d{2}$/,
    notFound: '编码不存在: ',
    toJson: (r) => ({ id: r.id, numberString: r.number_string, objectName: r.object_name, hint: r.hint, weight: r.weight }),
    order: (rows) => [...rows].sort((a, b) => a.number_string.localeCompare(b.number_string)),
  },
  CARD_CODE: {
    table: 'card_codes',
    keyColumn: 'card_key',
    nameColumn: 'image_name',
    keyField: 'cardKey',
    nameField: 'imageName',
    keyPattern: CARD_KEY,
    notFound: '扑克编码不存在: ',
    toJson: (r) => ({ id: r.id, cardKey: r.card_key, imageName: r.image_name, hint: r.hint, weight: r.weight }),
    // By suit (♠ ♥ ♣ ♦) then rank; unknown keys last
    order: (rows) => [...rows].sort((a, b) => (CARD_ORDER.get(a.card_key) ?? Infinity) - (CARD_ORDER.get(b.card_key) ?? Infinity)),
  },
}

const trimOrNull = (s) => (s == null ? null : String(s).trim())

export async function getAll(db, module) {
  const sys = SYSTEMS[module]
  return sys.order(await db.all(`SELECT * FROM ${sys.table}`)).map(sys.toJson)
}

/** Partial update; null fields are left unchanged. */
export async function update(db, module, key, request) {
  const sys = SYSTEMS[module]
  if (!sys.keyPattern.test(key ?? '')) throw new ValidationError(`编码格式错误：${key}`)
  const name = request?.[sys.nameField]
  if (name != null && (String(name).trim().length < 1 || String(name).length > 100)) throw new ValidationError('名称长度必须在 1–100 之间')
  if (request?.hint != null && String(request.hint).length > 255) throw new ValidationError('提示最多 255 个字')
  const row = await db.get(`SELECT * FROM ${sys.table} WHERE ${sys.keyColumn} = ?`, [key])
  if (!row) throw new ValidationError(sys.notFound + key)
  const name2 = name != null ? trimOrNull(name) : row[sys.nameColumn]
  const hint = request?.hint != null ? trimOrNull(request.hint) : row.hint
  const set = setWithStamp({ [sys.nameColumn]: name2, hint })
  await db.run(`UPDATE ${sys.table} SET ${set.sql} WHERE id = ?`, [...set.params, row.id])
  return sys.toJson({ ...row, [sys.nameColumn]: name2, hint })
}

export async function updateWeights(db, module, updates) {
  const sys = SYSTEMS[module]
  for (const u of updates ?? []) {
    if (!sys.keyPattern.test(u?.[sys.keyField] ?? '') || !Number.isInteger(u.delta) || Math.abs(u.delta) > 100) {
      throw new ValidationError('权重更新格式错误')
    }
  }
  await db.transaction(async tx => {
    for (const u of updates) {
      await tx.run(`UPDATE ${sys.table} SET weight = MAX(?, MIN(?, weight + ?)) WHERE ${sys.keyColumn} = ?`,
        [MIN_WEIGHT, MAX_WEIGHT, u.delta, u[sys.keyField]])
    }
  })
}

export async function resetWeights(db, module) {
  await db.run(`UPDATE ${SYSTEMS[module].table} SET weight = ?`, [MIN_WEIGHT])
}

/** Updates existing codes only; resolves to the backend's message with the number of updated codes. */
export async function importCodes(db, module, items) {
  const sys = SYSTEMS[module]
  let updated = 0
  await db.transaction(async tx => {
    for (const item of items ?? []) {
      const row = await tx.get(`SELECT * FROM ${sys.table} WHERE ${sys.keyColumn} = ?`, [item?.[sys.keyField]])
      if (!row) continue
      const name = item[sys.nameField]
      const set = setWithStamp({
        [sys.nameColumn]: name != null && String(name).trim() !== '' ? String(name).trim() : row[sys.nameColumn],
        hint: item.hint != null ? trimOrNull(item.hint) : row.hint,
      })
      await tx.run(`UPDATE ${sys.table} SET ${set.sql} WHERE id = ?`, [...set.params, row.id])
      updated++
    }
  })
  return `Imported ${updated} items`
}

/** Records a review session for the wrong-item list and spaced repetition (keyed by number / card key). */
export async function processReview(db, module, items, today) {
  const sys = SYSTEMS[module]
  if (!Array.isArray(items)) throw new ValidationError('复习结果格式错误')
  const reviews = items.map(i => {
    if (!sys.keyPattern.test(i?.[sys.keyField] ?? '') || ![1, 2, 3].includes(i.rating)) {
      throw new ValidationError(`复习结果格式错误：${i?.[sys.keyField]}`)
    }
    return { numberString: i[sys.keyField], rating: i.rating, responseMs: i.responseMs }
  })
  await db.transaction(async tx => {
    await wrongItems.recordReview(tx, module, reviews)
    await srs.recordReview(tx, module, reviews, today)
  })
}

// ---- default card codes (backend CardCodes / CardCodeSeeder) ----

const SUIT_LETTERS = 'SHCD'
const SUIT_SYMBOLS = ['♠', '♥', '♣', '♦']
const SUIT_NAMES = ['黑桃', '红桃', '梅花', '方块']
const COURT_PEOPLE = { J: '王子', Q: '王后', K: '国王' }

/** Two-digit number of a number card (♠A → "11", ♦10 → "40"), or null for a court card. */
export function defaultNumber(key) {
  const rank = key.slice(1)
  if (COURT_PEOPLE[rank]) return null
  const units = rank === 'A' ? 1 : rank === '10' ? 0 : Number(rank)
  return `${SUIT_LETTERS.indexOf(key[0]) + 1}${units}`
}

/** Number cards default to the user's current object code of their number; court cards to a placeholder person. */
export function defaultCardCode(key, objectNames) {
  const suit = SUIT_LETTERS.indexOf(key[0])
  const number = defaultNumber(key)
  if (number == null) {
    return { card_key: key, image_name: SUIT_NAMES[suit] + COURT_PEOPLE[key.slice(1)], hint: '人物牌：建议换成你熟悉的人物' }
  }
  return { card_key: key, image_name: objectNames.get(number) ?? number, hint: `${SUIT_SYMBOLS[suit]}${key.slice(1)} → ${number}` }
}

/** Creates the card codes that are missing (all 52 on first start); existing ones are never changed. */
export async function seedCardCodes(tx) {
  const existing = new Set((await tx.all('SELECT card_key FROM card_codes')).map(r => r.card_key))
  const missing = CARD_KEYS.filter(key => !existing.has(key))
  if (missing.length === 0) return
  const objectNames = new Map((await tx.all('SELECT number_string, object_name FROM object_codes'))
    .map(r => [r.number_string, r.object_name]))
  await insertMany(tx, 'card_codes', ['card_key', 'image_name', 'hint', 'weight'], missing.map(key => {
    const code = defaultCardCode(key, objectNames)
    return [code.card_key, code.image_name, code.hint, 1]
  }))
}
