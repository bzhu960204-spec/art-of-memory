import { version as APP_VERSION } from '../../../../package.json'
import { getMeta, insertMany, setMeta } from '../db/database'
import { now, today } from '../time'
import { MODULE_TYPE_NAMES, ValidationError } from '../validation'
import { refreshAchievements } from './progress'
import * as palaceImages from './palaceImages'
import { imageView } from './palaceImages'

/**
 * Backup files shared with the desktop app (docs/mobile-app-design.md §4). The merge rules are the same as the
 * backend's BackupImportService — both are checked against backend/src/test/resources/backup/expected-reports.json:
 * codes take the file's text and the higher weight; review schedules keep the more recently reviewed side; decks and
 * palaces match by uuid, then name; training records and challenges are unions; the streak is recomputed. Ids in a
 * file only link its own sections (cards → decks, loci → palaces, knowledge reviews → cards). Nothing is deleted, and
 * importing the same file twice changes nothing the second time.
 */
export const FORMAT_VERSION = 2
export const KIND_FULL = 'full-backup'
export const KIND_HISTORY_BANK = 'history-bank'
/** Memory palaces with their loci and pictures (image data included), to move palaces between the two apps. */
export const KIND_PALACES = 'palace-pack'
const KINDS = new Set([KIND_FULL, KIND_HISTORY_BANK, KIND_PALACES])
const KEEP_SNAPSHOTS = 3
const TOPICS_META = 'history.topics'

// ---- parsing ----

export function parseBackup(text) {
  let root
  try {
    root = JSON.parse(text)
  } catch {
    throw new ValidationError('文件不是有效的 JSON')
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) throw new ValidationError('不是闪电记忆大师的备份文件')
  const version = Number.isInteger(root.formatVersion) ? root.formatVersion : 0
  if (version === 1) return { kind: KIND_FULL, source: 'desktop', data: root }
  if (version > FORMAT_VERSION) throw new ValidationError(`备份文件版本过新（formatVersion ${version}），请先升级 App`)
  if (version !== 2 || !root.data || typeof root.data !== 'object') throw new ValidationError('不是闪电记忆大师的备份文件')
  if (!KINDS.has(root.kind)) {
    throw new ValidationError(`手机端不支持导入这类文件（${root.kind}）`)
  }
  return { kind: root.kind, source: root.source ?? '', data: root.data }
}

function section(file, key) {
  const value = file.data[key]
  if (value == null) return null
  if (!Array.isArray(value)) throw new ValidationError(`备份文件中的 ${key} 格式错误`)
  return value.map(item => (item && typeof item === 'object' ? item : {}))
}

// ---- helpers ----

const blank = (s) => typeof s !== 'string' || s.trim() === ''
const nullish = (v) => (v === undefined ? null : v)
const bool = (v) => (v ? 1 : 0)
const int = (v, fallback) => (Number.isInteger(v) ? v : fallback)
// Desktop times may carry fractions ("…:00.5"); equal instants must give the same key
const timeKey = (t) => (t == null ? null : String(t).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))
const later = (a, b) => (a == null ? b : b == null ? a : timeKey(a) >= timeKey(b) ? a : b)
const earlier = (a, b) => (a == null ? b : b == null ? a : timeKey(a) <= timeKey(b) ? a : b)
const maxNum = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b))
const minNum = (a, b) => (a == null ? b : b == null ? a : Math.min(a, b))

class Count {
  added = 0
  updated = 0
  unchanged = 0
  skipped = 0

  changed(changed) {
    if (changed) this.updated++
    else this.unchanged++
  }

  done() {
    return { added: this.added, updated: this.updated, unchanged: this.unchanged, skipped: this.skipped }
  }
}

// Columns whose change is an edit for syncing (services/syncFields.js); training weights and statistics are not
const EDIT_COLUMNS = {
  pao_codes: ['person', 'action', 'object'],
  object_codes: ['object_name', 'hint'],
  card_codes: ['image_name', 'hint'],
  knowledge_decks: ['name', 'description', 'topic'],
  knowledge_cards: ['deck_id', 'question', 'answer', 'note', 'suspended'],
  memory_palaces: ['name', 'note'],
}

/** UPDATE of the columns whose value differs, stamping updated_time on an edit; returns whether there were any. */
async function updateChanged(tx, table, id, row, values) {
  const changed = Object.entries(values).filter(([column, value]) => nullish(row[column]) !== nullish(value))
  if (changed.length === 0) return false
  if (changed.some(([column]) => EDIT_COLUMNS[table]?.includes(column))) changed.push(['updated_time', now()])
  await tx.run(`UPDATE ${table} SET ${changed.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`,
    [...changed.map(([, v]) => v), id])
  Object.assign(row, Object.fromEntries(changed))
  return true
}

async function insert(tx, table, values) {
  const columns = Object.keys(values)
  const { lastId } = await tx.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(values))
  return { id: lastId, ...values }
}

/**
 * New rows of a large section (history bank, review schedules), inserted in batches when the section is done:
 * a 3000-event bank takes a handful of bridge calls on the device instead of 3000. Rows not yet written have no id;
 * a later duplicate in the same file updates the pending row in place (updateChanged on it is a no-op in SQL).
 */
class PendingInserts {
  constructor(tx, table) {
    this.tx = tx
    this.table = table
    this.rows = []
  }

  add(values) {
    this.rows.push(values)
    return values
  }

  async flush() {
    if (this.rows.length === 0) return
    const columns = Object.keys(this.rows[0])
    await insertMany(this.tx, this.table, columns, this.rows.map(r => columns.map(c => r[c])))
    this.rows = []
  }
}

const byKey = (rows, key) => new Map(rows.map(r => [typeof key === 'function' ? key(r) : r[key], r]))

// ---- sections ----

async function mergePao(tx, items, count) {
  const existing = byKey(await tx.all('SELECT * FROM pao_codes'), 'number_string')
  for (const item of items) {
    if ([item.numberString, item.person, item.action, item.object].some(blank)) {
      count.skipped++
      continue
    }
    const row = existing.get(item.numberString)
    const values = { person: item.person, action: item.action, object: item.object }
    if (!row) {
      existing.set(item.numberString, await insert(tx, 'pao_codes', {
        number_string: item.numberString, ...values, updated_time: nullish(item.updatedTime),
      }))
      count.added++
    } else {
      count.changed(await updateChanged(tx, 'pao_codes', row.id, row, values))
    }
  }
}

function codeMerger(table, keyColumn, keyField, nameColumn, nameField) {
  return async (tx, items, count) => {
    const existing = byKey(await tx.all(`SELECT * FROM ${table}`), keyColumn)
    for (const item of items) {
      if (blank(item[keyField]) || blank(item[nameField])) {
        count.skipped++
        continue
      }
      const weight = int(item.weight, 1)
      const row = existing.get(item[keyField])
      if (!row) {
        existing.set(item[keyField], await insert(tx, table, {
          [keyColumn]: item[keyField], [nameColumn]: item[nameField], hint: nullish(item.hint), weight,
          updated_time: nullish(item.updatedTime),
        }))
        count.added++
      } else {
        count.changed(await updateChanged(tx, table, row.id, row, {
          [nameColumn]: item[nameField], hint: nullish(item.hint), weight: Math.max(row.weight, weight),
        }))
      }
    }
  }
}

const WORD_CATEGORIES = new Set(['CONCRETE', 'ABSTRACT', 'VERB'])

async function mergeWords(tx, items, count) {
  const existing = byKey(await tx.all('SELECT * FROM words'), 'word')
  for (const item of items) {
    if (blank(item.word)) {
      count.skipped++
      continue
    }
    const category = WORD_CATEGORIES.has(item.category) ? item.category : null
    const row = existing.get(item.word)
    if (!row) {
      existing.set(item.word, await insert(tx, 'words', { word: item.word, category }))
      count.added++
    } else {
      count.changed(row.category == null && category != null
        && await updateChanged(tx, 'words', row.id, row, { category }))
    }
  }
}

function ownedMerger(table) {
  // Decks and palaces: match by uuid, then by name; the file's text wins
  return async (tx, item, fields, created) => {
    const rows = await tx.all(`SELECT * FROM ${table}`)
    const row = (item.uuid && rows.find(r => r.uuid === item.uuid)) || rows.find(r => r.name === item.name)
    if (!row) {
      return {
        row: await insert(tx, table, {
          uuid: item.uuid || crypto.randomUUID(), ...fields, created_time: created, updated_time: item.updatedTime ?? now(),
        }),
        added: true,
      }
    }
    return { row, added: false, changed: await updateChanged(tx, table, row.id, row, fields) }
  }
}

const matchDeck = ownedMerger('knowledge_decks')
const matchPalace = ownedMerger('memory_palaces')

async function mergeDecks(tx, items, count, ctx) {
  for (const item of items) {
    if (blank(item.name)) {
      count.skipped++
      continue
    }
    const { row, added, changed } = await matchDeck(tx, item,
      { name: item.name, description: nullish(item.description), topic: nullish(item.topic) }, item.createdTime ?? now())
    if (added) count.added++
    else count.changed(changed)
    if (item.id != null) ctx.deckIds.set(item.id, row.id)
  }
}

async function mergeKnowledgeCards(tx, items, count, ctx) {
  const byDeck = new Map()
  const byUuid = byKey(await tx.all('SELECT * FROM knowledge_cards WHERE uuid IS NOT NULL'), 'uuid')
  for (const item of items) {
    const deckId = item.deckId == null ? undefined : ctx.deckIds.get(item.deckId)
    if (deckId === undefined || blank(item.question) || item.answer == null) {
      count.skipped++
      continue
    }
    if (!byDeck.has(deckId)) {
      byDeck.set(deckId, byKey(await tx.all('SELECT * FROM knowledge_cards WHERE deck_id = ? ORDER BY id', [deckId]), 'question'))
    }
    const cards = byDeck.get(deckId)
    const byId = item.uuid ? byUuid.get(item.uuid) : undefined
    let row = byId ?? cards.get(item.question)
    const values = { answer: item.answer, note: nullish(item.note), suspended: bool(item.suspended) }
    if (!row) {
      row = await insert(tx, 'knowledge_cards', {
        uuid: item.uuid || crypto.randomUUID(), deck_id: deckId, question: item.question, ...values,
        created_time: item.createdTime ?? now(), updated_time: item.updatedTime ?? now(),
      })
      cards.set(item.question, row)
      byUuid.set(row.uuid, row)
      count.added++
    } else {
      // Matched by uuid, the card takes the file's question and deck too (it was edited or moved)
      const moved = byId ? { deck_id: deckId, question: item.question } : {}
      const changed = await updateChanged(tx, 'knowledge_cards', row.id, row, { ...moved, ...values })
      if (byId) cards.set(row.question, row)
      count.changed(changed)
    }
    if (item.id != null) ctx.cardIds.set(item.id, row.id)
  }
}

async function mergeSrs(tx, items, count, ctx) {
  const existing = byKey(await tx.all('SELECT * FROM srs_cards'), r => `${r.module_type}|${r.item_key}`)
  const pending = new PendingInserts(tx, 'srs_cards')
  for (const item of items) {
    let key = item.itemKey == null ? null : String(item.itemKey)
    if (!item.moduleType || key == null || !item.dueDate) {
      count.skipped++
      continue
    }
    if (item.moduleType === 'KNOWLEDGE') {
      // Knowledge reviews are keyed by card id, which only means something inside the file
      const local = /^\d+$/.test(key) ? ctx.cardIds.get(Number(key)) : undefined
      if (local === undefined) {
        count.skipped++
        continue
      }
      key = String(local)
    }
    const row = existing.get(`${item.moduleType}|${key}`)
    if (!row) {
      existing.set(`${item.moduleType}|${key}`, pending.add({
        module_type: item.moduleType, item_key: key, ease_factor: item.easeFactor ?? 2.5,
        interval_days: int(item.intervalDays, 0), repetitions: int(item.repetitions, 0), due_date: item.dueDate,
        last_reviewed: nullish(item.lastReviewed), created_time: nullish(item.createdTime), known_before: bool(item.knownBefore),
      }))
      count.added++
      continue
    }
    const values = {}
    if (item.lastReviewed != null && (row.last_reviewed == null || timeKey(item.lastReviewed) > timeKey(row.last_reviewed))) {
      Object.assign(values, {
        ease_factor: item.easeFactor ?? row.ease_factor, interval_days: int(item.intervalDays, row.interval_days),
        repetitions: int(item.repetitions, row.repetitions), due_date: item.dueDate, last_reviewed: item.lastReviewed,
      })
      if (item.knownBefore != null) values.known_before = bool(item.knownBefore)
    }
    const created = earlier(row.created_time, item.createdTime)
    if (timeKey(created) !== timeKey(row.created_time)) values.created_time = created
    count.changed(await updateChanged(tx, 'srs_cards', row.id, row, values))
  }
  await pending.flush()
}

async function mergeWrongItems(tx, items, count) {
  const existing = byKey(await tx.all('SELECT * FROM wrong_items'), r => `${r.module_type}|${r.item_content}`)
  for (const item of items) {
    if (!item.moduleType || blank(item.itemContent)) {
      count.skipped++
      continue
    }
    const errors = int(item.errorCount, 1)
    const row = existing.get(`${item.moduleType}|${item.itemContent}`)
    if (!row) {
      existing.set(`${item.moduleType}|${item.itemContent}`, await insert(tx, 'wrong_items', {
        module_type: item.moduleType, item_content: item.itemContent, error_count: errors,
        last_failed_time: nullish(item.lastFailedTime),
      }))
      count.added++
      continue
    }
    const last = later(row.last_failed_time, item.lastFailedTime)
    count.changed(await updateChanged(tx, 'wrong_items', row.id, row, {
      error_count: Math.max(row.error_count ?? 0, errors),
      ...(timeKey(last) !== timeKey(row.last_failed_time) ? { last_failed_time: last } : {}),
    }))
  }
}

const recordKey = (module, created, duration, total) => `${module}|${timeKey(created)}|${duration}|${total}`

async function mergeRecords(tx, items, count) {
  const existing = new Set((await tx.all('SELECT * FROM train_records'))
    .map(r => recordKey(r.module_type, r.created_time, r.duration_seconds, r.total_items)))
  for (const item of items) {
    if (!MODULE_TYPE_NAMES.has(item.moduleType) || !item.createdTime || !Number.isInteger(item.durationSeconds)
      || typeof item.accuracyRate !== 'number' || !Number.isInteger(item.totalItems)) {
      count.skipped++
      continue
    }
    const key = recordKey(item.moduleType, item.createdTime, item.durationSeconds, item.totalItems)
    if (existing.has(key)) {
      count.unchanged++
      continue
    }
    existing.add(key)
    await insert(tx, 'train_records', {
      module_type: item.moduleType, duration_seconds: item.durationSeconds,
      accuracy_rate: Math.max(0, Math.min(1, item.accuracyRate)), avg_response_ms: nullish(item.avgResponseMs),
      total_items: item.totalItems, train_mode: item.mode ?? 'PRACTICE', score: nullish(item.score),
      created_time: item.createdTime,
    })
    count.added++
  }
}

const epochDay = (isoDate) => Math.round(Date.UTC(...isoDate.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) / 86400000)

async function mergeChallenges(tx, items, count) {
  for (const item of items) {
    if (!item.challengeDate || !item.moduleType) {
      count.skipped++
      continue
    }
    const row = await tx.get('SELECT * FROM daily_challenges WHERE challenge_date = ?', [item.challengeDate])
    if (!row) {
      await insert(tx, 'daily_challenges', {
        challenge_date: item.challengeDate, module_type: item.moduleType, seed: item.seed ?? epochDay(item.challengeDate),
        best_accuracy: nullish(item.bestAccuracy), best_time_seconds: nullish(item.bestTimeSeconds),
        attempts: int(item.attempts, 0),
      })
      count.added++
      continue
    }
    count.changed(await updateChanged(tx, 'daily_challenges', row.id, row, {
      attempts: Math.max(row.attempts ?? 0, int(item.attempts, 0)),
      best_accuracy: maxNum(row.best_accuracy, nullish(item.bestAccuracy)),
      best_time_seconds: minNum(row.best_time_seconds, nullish(item.bestTimeSeconds)),
    }))
  }
}

async function mergeAchievements(tx, items, count) {
  for (const item of items) {
    if (blank(item.achievementKey)) {
      count.skipped++
      continue
    }
    const row = await tx.get('SELECT * FROM achievements WHERE achievement_key = ?', [item.achievementKey])
    if (!row) {
      await insert(tx, 'achievements', {
        achievement_key: item.achievementKey, unlocked_time: nullish(item.unlockedTime),
        progress: int(item.progress, 0), target: nullish(item.target),
      })
      count.added++
      continue
    }
    const unlocked = earlier(row.unlocked_time, item.unlockedTime)
    count.changed(await updateChanged(tx, 'achievements', row.id, row, {
      progress: Math.max(row.progress ?? 0, int(item.progress, 0)),
      ...(timeKey(unlocked) !== timeKey(row.unlocked_time) ? { unlocked_time: unlocked } : {}),
      ...(row.target == null && item.target != null ? { target: item.target } : {}),
    }))
  }
}

const nextDay = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + 1))
  return date.toISOString().slice(0, 10)
}

/** Same as the backend: recomputed from the merged training days, keeping the longer stored / imported values. */
async function mergeStreak(tx, imported) {
  const row = await tx.get('SELECT * FROM streak_records ORDER BY id LIMIT 1')
  const days = [...new Set((await tx.all('SELECT created_time FROM train_records WHERE created_time IS NOT NULL'))
    .map(r => r.created_time.slice(0, 10)))].sort()
  let longest = 0
  let run = 0
  let previous = null
  for (const day of days) {
    run = previous != null && day === nextDay(previous) ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = day
  }
  const storedLast = row?.last_train_date ?? null
  const importedLast = imported?.lastTrainDate ?? null
  const last = [storedLast, importedLast, previous].filter(Boolean).sort().at(-1) ?? null
  let current = previous != null && previous === last ? run : 0
  if (last != null && last === storedLast) current = Math.max(current, row.current_streak ?? 0)
  if (last != null && last === importedLast) current = Math.max(current, int(imported.currentStreak, 0))
  longest = Math.max(longest, current, row?.longest_streak ?? 0, int(imported?.longestStreak, 0))

  if (last == null) return false
  const values = { last_train_date: last, current_streak: current, longest_streak: longest }
  if (!row) {
    await insert(tx, 'streak_records', values)
    return true
  }
  return updateChanged(tx, 'streak_records', row.id, row, values)
}

/**
 * Pictures match by file name. A picture missing here is added when the file carries it (palace packages have
 * `data`, a base64 data URL); otherwise it is skipped and loci using it lose their picture, like on the desktop.
 */
async function mergeImages(tx, items, count, ctx) {
  const local = byKey(await tx.all('SELECT id, file_name FROM palace_images'), 'file_name')
  for (const item of items) {
    const found = item.fileName ? local.get(item.fileName) : undefined
    if (found) {
      if (item.id != null) ctx.imageIds.set(item.id, found.id)
      count.unchanged++
    } else if (item.fileName && typeof item.data === 'string' && item.id != null) {
      const added = await palaceImages.add(tx, {
        title: item.title, originalName: item.originalName, dataUrl: item.data, fileName: item.fileName, createdTime: item.createdTime,
      })
      local.set(item.fileName, { id: added.id })
      ctx.imageIds.set(item.id, added.id)
      count.added++
    } else {
      count.skipped++
    }
  }
}

async function mergePalaces(tx, items, count, fileLoci, imageIds) {
  const route = new Map()
  for (const locus of [...fileLoci].sort((a, b) => int(a.position, 0) - int(b.position, 0))) {
    if (locus.palaceId == null || blank(locus.name)) continue
    if (!route.has(locus.palaceId)) route.set(locus.palaceId, [])
    route.get(locus.palaceId).push(locus)
  }
  for (const item of items) {
    if (blank(item.name)) {
      count.skipped++
      continue
    }
    const { row, added, changed } = await matchPalace(tx, item,
      { name: item.name, note: nullish(item.note) }, item.createdTime ?? now())
    const wanted = (item.id == null ? [] : route.get(item.id) ?? []).map((l, position) => ({
      position, name: l.name, note: nullish(l.note), image_id: l.imageId == null ? null : imageIds.get(l.imageId) ?? null,
      use_count: int(l.useCount, 0), error_count: int(l.errorCount, 0),
    }))
    const current = await tx.all('SELECT * FROM palace_loci WHERE palace_id = ? ORDER BY position', [row.id])
    const same = current.length === wanted.length && wanted.every((w, i) => ['name', 'note', 'image_id', 'use_count', 'error_count']
      .every(c => nullish(current[i][c]) === nullish(w[c])))
    if (!same) {
      await tx.run('DELETE FROM palace_loci WHERE palace_id = ?', [row.id])
      for (const locus of wanted) await insert(tx, 'palace_loci', { palace_id: row.id, ...locus })
      // A different route (not just different statistics) is an edit of the palace
      const sameRoute = current.length === wanted.length && wanted.every((w, i) => ['name', 'note', 'image_id']
        .every(c => nullish(current[i][c]) === nullish(w[c])))
      if (!added && !sameRoute) await tx.run('UPDATE memory_palaces SET updated_time = ? WHERE id = ?', [now(), row.id])
    }
    if (added) count.added++
    else count.changed(changed || !same)
  }
}

const STATUSES = new Set(['ACTIVE', 'UNIMPORTANT', 'WRONG'])
const status = (s) => (STATUSES.has(s) ? s : 'ACTIVE')
const topicList = (topics) => (topics ?? '').split(',').map(t => t.trim()).filter(Boolean)
const topicString = (list) => [...new Set(list)].sort().join(',')

async function mergeHistoryEvents(tx, items, count) {
  const existing = byKey(await tx.all('SELECT * FROM history_events'), 'wikidata_id')
  const pending = new PendingInserts(tx, 'history_events')
  const stamp = now()
  for (const item of items) {
    if (blank(item.wikidataId) || blank(item.title) || !Number.isInteger(item.year)) {
      count.skipped++
      continue
    }
    const row = existing.get(item.wikidataId)
    const topics = topicList(item.topics)
    if (!row) {
      existing.set(item.wikidataId, pending.add({
        wikidata_id: item.wikidataId, title: item.title, description: nullish(item.description), event_year: item.year,
        event_month: nullish(item.month), event_day: nullish(item.day), importance: int(item.importance, 0),
        category: item.category ?? '其他', topics: topicString(topics), source: item.source ?? 'IMPORT',
        parent_wikidata_id: nullish(item.parentWikidataId), status: status(item.status), updated_time: stamp,
      }))
      count.added++
      continue
    }
    const values = {
      title: item.title, description: nullish(item.description), event_year: item.year,
      event_month: nullish(item.month), event_day: nullish(item.day),
      topics: topicString([...topicList(row.topics), ...topics]), parent_wikidata_id: nullish(item.parentWikidataId),
    }
    if (Number.isInteger(item.importance)) values.importance = item.importance
    if (item.category != null) values.category = item.category
    // A local "unimportant / wrong" flag wins; otherwise the file's flag is taken over
    if (row.status === 'ACTIVE') values.status = status(item.status)
    const changed = await updateChanged(tx, 'history_events', row.id, row, values)
    if (changed) await tx.run('UPDATE history_events SET updated_time = ? WHERE id = ?', [stamp, row.id])
    count.changed(changed)
  }
  await pending.flush()
}

async function mergeHistoryFlags(tx, items, count) {
  for (const item of items) {
    const row = item.wikidataId ? await tx.get('SELECT * FROM history_events WHERE wikidata_id = ?', [item.wikidataId]) : null
    if (!row) {
      count.skipped++
      continue
    }
    count.changed(row.status === 'ACTIVE' && await updateChanged(tx, 'history_events', row.id, row, { status: status(item.status) }))
  }
}

// ---- merge ----

async function merge(tx, file, cardIds = new Map()) {
  const sections = {}
  const ctx = { deckIds: new Map(), cardIds, imageIds: new Map() }
  const run = async (key, fn) => {
    const items = section(file, key)
    if (items == null) return
    const count = new Count()
    await fn(tx, items, count, ctx)
    sections[key] = count.done()
  }
  await run('paoCodes', mergePao)
  await run('objectCodes', codeMerger('object_codes', 'number_string', 'numberString', 'object_name', 'objectName'))
  await run('cardCodes', codeMerger('card_codes', 'card_key', 'cardKey', 'image_name', 'imageName'))
  await run('words', mergeWords)
  await run('knowledgeDecks', mergeDecks)
  await run('knowledgeCards', mergeKnowledgeCards)
  await run('srsCards', mergeSrs)
  await run('wrongItems', mergeWrongItems)
  await run('trainRecords', mergeRecords)
  await run('dailyChallenges', mergeChallenges)
  await run('achievements', mergeAchievements)
  const streak = file.data.streak && typeof file.data.streak === 'object' ? file.data.streak : null
  if (sections.trainRecords || streak) {
    const count = new Count()
    count.changed(await mergeStreak(tx, streak))
    sections.streak = count.done()
  }
  await run('palaceImages', mergeImages)
  const fileLoci = section(file, 'palaceLoci') ?? []
  await run('memoryPalaces', (t, items, count) => mergePalaces(t, items, count, fileLoci, ctx.imageIds))
  await run('historyEvents', mergeHistoryEvents)
  await run('historyEventFlags', mergeHistoryFlags)
  if (Array.isArray(file.data.historyTopics)) await setMeta(tx, TOPICS_META, JSON.stringify(file.data.historyTopics))
  // Like the backend: achievements follow the merged training data (not part of the report)
  if (sections.trainRecords || sections.achievements) await refreshAchievements(tx, today())
  return { kind: file.kind, source: file.source, sections, snapshot: null }
}

/**
 * Merges the training progress a sync carries (srsCards, wrongItems, trainRecords, dailyChallenges, achievements, streak,
 * words, historyEventFlags) with the import rules, inside the caller's transaction. Knowledge reviews are keyed by
 * local card id. Like the backend's BackupImportService.mergeProgress.
 */
export async function mergeProgress(tx, data, localCardIds) {
  const cardIds = new Map([...localCardIds].map(id => [id, id]))
  return (await merge(tx, { kind: 'sync', source: '', data }, cardIds)).sections
}

class Rollback extends Error {
  constructor(report) {
    super('preview')
    this.report = report
  }
}

/** What importing the file would change; the merge runs and is rolled back. */
export async function previewImport(db, text) {
  const file = parseBackup(text)
  try {
    await db.transaction(async tx => {
      throw new Rollback(await merge(tx, file))
    })
  } catch (e) {
    if (e instanceof Rollback) return e.report
    throw e
  }
  throw new Error('unreachable')
}

/** Saves a snapshot of the current data, then merges the file. */
export async function importBackup(db, text) {
  const file = parseBackup(text)
  return db.transaction(async tx => {
    const snapshot = await saveSnapshot(tx, 'before-import')
    return { ...(await merge(tx, file)), snapshot: snapshot.createdTime }
  })
}

// ---- export ----

const map = (rows, fn) => rows.map(fn)

export async function userSections(db) {
  const all = (sql) => db.all(sql)
  const streak = await db.get('SELECT * FROM streak_records ORDER BY id LIMIT 1')
  return {
    trainRecords: map(await all('SELECT * FROM train_records ORDER BY id'), r => ({
      id: r.id, moduleType: r.module_type, durationSeconds: r.duration_seconds, accuracyRate: r.accuracy_rate,
      avgResponseMs: r.avg_response_ms, totalItems: r.total_items, mode: r.train_mode, score: r.score, createdTime: r.created_time,
    })),
    wrongItems: map(await all('SELECT * FROM wrong_items ORDER BY id'), r => ({
      id: r.id, moduleType: r.module_type, itemContent: r.item_content, errorCount: r.error_count, lastFailedTime: r.last_failed_time,
    })),
    objectCodes: map(await all('SELECT * FROM object_codes ORDER BY number_string'), r => ({
      id: r.id, numberString: r.number_string, objectName: r.object_name, hint: r.hint, weight: r.weight,
      updatedTime: r.updated_time,
    })),
    paoCodes: map(await all('SELECT * FROM pao_codes ORDER BY id'), r => ({
      id: r.id, numberString: r.number_string, person: r.person, action: r.action, object: r.object,
      updatedTime: r.updated_time,
    })),
    cardCodes: map(await all('SELECT * FROM card_codes ORDER BY id'), r => ({
      id: r.id, cardKey: r.card_key, imageName: r.image_name, hint: r.hint, weight: r.weight,
      updatedTime: r.updated_time,
    })),
    words: map(await all('SELECT * FROM words ORDER BY id'), r => ({ id: r.id, word: r.word, category: r.category })),
    srsCards: map(await all('SELECT * FROM srs_cards ORDER BY id'), r => ({
      id: r.id, moduleType: r.module_type, itemKey: r.item_key, easeFactor: r.ease_factor, intervalDays: r.interval_days,
      repetitions: r.repetitions, dueDate: r.due_date, lastReviewed: r.last_reviewed, createdTime: r.created_time,
      knownBefore: r.known_before === 1,
    })),
    achievements: map(await all('SELECT * FROM achievements ORDER BY id'), r => ({
      id: r.id, achievementKey: r.achievement_key, unlockedTime: r.unlocked_time, progress: r.progress, target: r.target,
    })),
    streak: streak ? {
      id: streak.id, lastTrainDate: streak.last_train_date, currentStreak: streak.current_streak, longestStreak: streak.longest_streak,
    } : null,
    dailyChallenges: map(await all('SELECT * FROM daily_challenges ORDER BY id'), r => ({
      id: r.id, challengeDate: r.challenge_date, moduleType: r.module_type, seed: r.seed, bestAccuracy: r.best_accuracy,
      bestTimeSeconds: r.best_time_seconds, attempts: r.attempts,
    })),
    // Metadata only: the pictures themselves travel in palace packages (exportPalacePack)
    palaceImages: map(await all('SELECT * FROM palace_images ORDER BY id'), imageView),
    memoryPalaces: map(await all('SELECT * FROM memory_palaces ORDER BY created_time, id'), r => ({
      id: r.id, uuid: r.uuid, name: r.name, note: r.note, createdTime: r.created_time, updatedTime: r.updated_time,
    })),
    palaceLoci: map(await all('SELECT * FROM palace_loci ORDER BY palace_id, position'), r => ({
      id: r.id, palaceId: r.palace_id, position: r.position, name: r.name, note: r.note, imageId: r.image_id,
      useCount: r.use_count, errorCount: r.error_count,
    })),
    knowledgeDecks: map(await all('SELECT * FROM knowledge_decks ORDER BY created_time, id'), r => ({
      id: r.id, uuid: r.uuid, name: r.name, description: r.description, topic: r.topic, createdTime: r.created_time,
      updatedTime: r.updated_time,
    })),
    knowledgeCards: map(await all('SELECT * FROM knowledge_cards ORDER BY id'), r => ({
      id: r.id, uuid: r.uuid, deckId: r.deck_id, question: r.question, answer: r.answer, note: r.note,
      suspended: r.suspended === 1, createdTime: r.created_time, updatedTime: r.updated_time,
    })),
  }
}

async function historySections(db) {
  const topics = await getMeta(db, TOPICS_META)
  return {
    historyEvents: map(await db.all('SELECT * FROM history_events ORDER BY id'), r => ({
      id: r.id, wikidataId: r.wikidata_id, title: r.title, description: r.description, year: r.event_year,
      month: r.event_month, day: r.event_day, importance: r.importance, category: r.category, topics: r.topics,
      source: r.source, parentWikidataId: r.parent_wikidata_id, status: r.status,
    })),
    ...(topics ? { historyTopics: JSON.parse(topics) } : {}),
  }
}

/** The full backup in the format shared with the desktop app. */
export async function exportBackup(db) {
  return envelope(KIND_FULL, { ...(await userSections(db)), ...(await historySections(db)) })
}

/** Memory palaces, their loci and the pictures they use, with the image data (a few hundred KB per picture). */
export async function exportPalacePack(db) {
  const sections = await userSections(db)
  const used = new Set(sections.palaceLoci.map(l => l.imageId).filter(id => id != null))
  const images = (await db.all('SELECT * FROM palace_images ORDER BY id'))
    .filter(r => used.has(r.id))
    .map(r => ({ ...imageView(r), data: r.data }))
  return envelope(KIND_PALACES, { palaceImages: images, memoryPalaces: sections.memoryPalaces, palaceLoci: sections.palaceLoci })
}

function envelope(kind, data) {
  return { formatVersion: FORMAT_VERSION, kind, exportedAt: now(), source: 'mobile', appVersion: APP_VERSION, data }
}

// ---- snapshots ----

export async function saveSnapshot(tx, reason) {
  const createdTime = now()
  const content = JSON.stringify(await exportBackup(tx))
  await tx.run('INSERT INTO backup_snapshots (created_time, reason, content) VALUES (?, ?, ?)', [createdTime, reason, content])
  // Kept per reason, so frequent automatic syncs do not push out the snapshots taken before imports
  await tx.run(`DELETE FROM backup_snapshots WHERE reason = ? AND id NOT IN (
    SELECT id FROM backup_snapshots WHERE reason = ? ORDER BY id DESC LIMIT ${KEEP_SNAPSHOTS})`, [reason, reason])
  return { createdTime }
}

export async function listSnapshots(db) {
  return (await db.all('SELECT id, created_time, reason, LENGTH(content) AS size FROM backup_snapshots ORDER BY id DESC'))
    .map(r => ({ id: r.id, createdTime: r.created_time, reason: r.reason, size: r.size }))
}

// Tables restored from a snapshot; snapshots themselves and app_meta (seed versions) are kept
const DATA_TABLES = [
  'pao_codes', 'object_codes', 'card_codes', 'words', 'srs_cards', 'wrong_items', 'train_records', 'knowledge_decks',
  'knowledge_cards', 'history_events', 'memory_palaces', 'palace_loci', 'achievements', 'streak_records', 'daily_challenges',
]

/** Puts the data back exactly as it was when the snapshot was taken. */
export async function restoreSnapshot(db, id) {
  const snapshot = await db.get('SELECT content FROM backup_snapshots WHERE id = ?', [id])
  if (!snapshot) throw new ValidationError('快照不存在')
  const file = parseBackup(snapshot.content)
  return db.transaction(async tx => {
    for (const table of DATA_TABLES) await tx.run(`DELETE FROM ${table}`)
    const report = await merge(tx, file)
    // Items back from the snapshot are no longer deleted
    await tx.run(`DELETE FROM sync_tombstones WHERE
      (entity_type = 'deck' AND sync_key IN (SELECT uuid FROM knowledge_decks))
      OR (entity_type = 'card' AND sync_key IN (SELECT uuid FROM knowledge_cards))
      OR (entity_type = 'palace' AND sync_key IN (SELECT uuid FROM memory_palaces))
      OR (entity_type = 'image' AND sync_key IN (SELECT file_name FROM palace_images))`)
    return report
  })
}
