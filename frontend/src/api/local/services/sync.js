import { mergeProgress, saveSnapshot, userSections } from './backup'
import * as knowledge from './knowledge'
import * as palaceImages from './palaceImages'
import * as palaces from './palaces'
import { TOMBSTONE } from './syncFields'
import { now } from '../time'

/**
 * Two-way sync with the computer (docs/mobile-app-design.md §4.6), the same rules as the backend's SyncService; both
 * are checked against backend/src/test/resources/sync/:
 * - Content (codes, decks, cards, palaces): the later edit (updated_time) wins. On equal times (including none, e.g.
 *   codes edited before edit times were recorded) the computer's version wins: the phone applies the computer's
 *   changes with `ties: 'incoming'` (the default), the computer keeps its own (`ties: 'local'`, as the backend does).
 *   Code weights take the larger value; locus statistics take the larger value for loci with the same name at the
 *   same place.
 * - Deletions (tombstones): a deletion removes the item unless it was edited after the deletion; an item is not taken
 *   in when it was deleted here at or after its last edit.
 * - Items created separately on both sides (decks and palaces with the same name, cards with the same question in the
 *   same deck) are taken as one item, which keeps the smaller of the two uuids on both sides.
 * - Progress is merged with the import rules (backup.mergeProgress).
 */
export const SYNC_FORMAT = 1
export const CONTENT_SECTIONS = ['paoCodes', 'objectCodes', 'cardCodes', 'palaceImages', 'knowledgeDecks', 'knowledgeCards', 'memoryPalaces']
// Cards before decks, so a deck deletion that also lists its cards removes each card through its own tombstone
const TOMBSTONE_ORDER = [TOMBSTONE.IMAGE, TOMBSTONE.CARD, TOMBSTONE.PALACE, TOMBSTONE.DECK]
const KNOWLEDGE = 'KNOWLEDGE'

// ---- shared rules ----

// Desktop times may carry fractions ("…:00.5"); equal instants must compare equal
const timeKey = (t) => (t == null ? null : String(t).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))

/** Null times count as before any time. */
export function compareTimes(a, b) {
  const ka = timeKey(a)
  const kb = timeKey(b)
  if (ka == null) return kb == null ? 0 : -1
  if (kb == null) return 1
  return ka < kb ? -1 : ka > kb ? 1 : 0
}

const isAfter = (since) => (t) => since == null || (t != null && compareTimes(t, since) > 0)

// Plain UTF-16 order, the same as Java's String.compareTo (localeCompare is not)
const byText = (key) => (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0)

/** Content in a form compared the same way on both apps: \u0001 between fields, \u0000 for null. */
export function content(...values) {
  return values.map(v => (v == null ? '\u0000' : String(v))).join('\u0001')
}

const palaceContent = (name, note, route) =>
  `${content(name, note)}\u0002${route.map(l => content(l.name, l.note, l.imageFileName)).join('\u0002')}`

/**
 * Whether the incoming version wins: a later edit, or the same time when ties go to the incoming side. When only the
 * edit time differs, `time` is the later one so both sides agree; returns { take, time }.
 */
function lww(localTime, localContent, incomingTime, incomingContent, tiesToIncoming) {
  const byTime = compareTimes(incomingTime, localTime)
  if (localContent === incomingContent) return { take: false, time: byTime > 0 ? incomingTime : localTime }
  const take = byTime > 0 || (byTime === 0 && tiesToIncoming)
  return { take, time: take ? incomingTime : localTime }
}

const blank = (s) => typeof s !== 'string' || s.trim() === ''
const list = (items) => (Array.isArray(items) ? items.filter(i => i && typeof i === 'object') : [])
const nullish = (v) => (v === undefined ? null : v)
const int = (v, fallback) => (Number.isInteger(v) ? v : fallback)

// ---- collect ----

/**
 * The changes after `since` (everything when null). Codes, decks, palaces and picture details are small and always
 * sent whole, so weights, locus statistics and separately created items are matched every time; cards, deletions and
 * progress only after `since`. Picture data (a data URL) is only included for the file names in `withImages`, the
 * ones the other side reported missing.
 */
export async function collectChanges(db, since = null, { withImages = [] } = {}) {
  const after = isAfter(since)
  const deckRows = await db.all('SELECT * FROM knowledge_decks')
  const deckUuids = new Map(deckRows.map(d => [d.id, d.uuid]))
  const imageRows = await db.all('SELECT id, file_name, title, original_name, content_type, created_time FROM palace_images')
  const fileNames = new Map(imageRows.map(i => [i.id, i.file_name]))
  const cardRows = await db.all('SELECT * FROM knowledge_cards')
  const cardUuids = new Map(cardRows.map(c => [String(c.id), c.uuid]))
  const loci = await db.all('SELECT * FROM palace_loci ORDER BY palace_id, position')

  const sections = await userSections(db)
  const progress = {}
  // The word list only changes through imports, so it is only sent with everything
  if (since == null) progress.words = sections.words.map(({ word, category }) => ({ word, category }))
  progress.srsCards = sections.srsCards
    .filter(s => after(s.lastReviewed) || after(s.createdTime))
    .filter(s => s.moduleType !== KNOWLEDGE || cardUuids.has(String(s.itemKey)))
    .map(({ id: _id, ...s }) => ({ ...s, itemKey: s.moduleType === KNOWLEDGE ? cardUuids.get(String(s.itemKey)) : s.itemKey }))
    .sort((a, b) => byText('moduleType')(a, b) || byText('itemKey')(a, b))
  progress.wrongItems = sections.wrongItems.filter(w => after(w.lastFailedTime))
  progress.trainRecords = sections.trainRecords.filter(r => after(r.createdTime))
  progress.dailyChallenges = sections.dailyChallenges
  progress.achievements = sections.achievements
  progress.streak = sections.streak
  progress.historyEventFlags = (await db.all("SELECT wikidata_id, status FROM history_events WHERE status <> 'ACTIVE' ORDER BY wikidata_id"))
    .map(e => ({ wikidataId: e.wikidata_id, status: e.status }))

  return {
    syncFormat: SYNC_FORMAT,
    since,
    paoCodes: (await db.all('SELECT * FROM pao_codes')).map(c => ({
      numberString: c.number_string, person: c.person, action: c.action, object: c.object, updatedTime: c.updated_time,
    })).sort(byText('numberString')),
    objectCodes: (await db.all('SELECT * FROM object_codes')).map(c => ({
      numberString: c.number_string, objectName: c.object_name, hint: c.hint, weight: c.weight, updatedTime: c.updated_time,
    })).sort(byText('numberString')),
    cardCodes: (await db.all('SELECT * FROM card_codes')).map(c => ({
      cardKey: c.card_key, imageName: c.image_name, hint: c.hint, weight: c.weight, updatedTime: c.updated_time,
    })).sort(byText('cardKey')),
    palaceImages: (await Promise.all(imageRows.map(async i => ({
      fileName: i.file_name, title: i.title, originalName: i.original_name, contentType: i.content_type, createdTime: i.created_time,
      ...(withImages.includes(i.file_name)
        ? { data: (await db.get('SELECT data FROM palace_images WHERE id = ?', [i.id])).data }
        : {}),
    })))).sort(byText('fileName')),
    knowledgeDecks: deckRows.map(d => ({
      uuid: d.uuid, name: d.name, description: d.description, topic: d.topic, createdTime: d.created_time, updatedTime: d.updated_time,
    })).sort(byText('uuid')),
    knowledgeCards: cardRows.filter(c => after(c.updated_time)).map(c => ({
      uuid: c.uuid, deckUuid: deckUuids.get(c.deck_id) ?? null, question: c.question, answer: c.answer, note: c.note,
      suspended: c.suspended === 1, createdTime: c.created_time, updatedTime: c.updated_time,
    })).sort(byText('uuid')),
    memoryPalaces: (await db.all('SELECT * FROM memory_palaces')).map(p => ({
      uuid: p.uuid, name: p.name, note: p.note, createdTime: p.created_time, updatedTime: p.updated_time,
      loci: loci.filter(l => l.palace_id === p.id).map(l => ({
        name: l.name, note: l.note, imageFileName: l.image_id == null ? null : fileNames.get(l.image_id) ?? null,
        useCount: l.use_count, errorCount: l.error_count,
      })),
    })).sort(byText('uuid')),
    tombstones: (await db.all('SELECT * FROM sync_tombstones')).filter(t => after(t.deleted_time))
      .map(t => ({ entityType: t.entity_type, syncKey: t.sync_key, deletedTime: t.deleted_time }))
      .sort((a, b) => byText('entityType')(a, b) || byText('syncKey')(a, b)),
    progress,
  }
}

// ---- apply ----

class Count {
  added = 0
  updated = 0
  deleted = 0
  unchanged = 0
  skipped = 0

  changed(changed) {
    if (changed) this.updated++
    else this.unchanged++
  }

  done() {
    return { added: this.added, updated: this.updated, deleted: this.deleted, unchanged: this.unchanged, skipped: this.skipped }
  }
}

/**
 * Applies the other side's changes after saving a snapshot of the current data; returns the report. `ties` says who
 * wins equal edit times: 'incoming' on the phone (the computer's version), 'local' when acting as the computer.
 */
export async function applyChanges(db, changes, { ties = 'incoming' } = {}) {
  return db.transaction(async tx => {
    const snapshot = await saveSnapshot(tx, 'before-sync')
    const run = new Apply(tx, changes ?? {}, ties === 'incoming')
    await run.load()
    await run.tombstones(list(changes?.tombstones))
    await run.images(list(changes?.palaceImages))
    await run.codes()
    await run.decks(list(changes?.knowledgeDecks))
    await run.cards(list(changes?.knowledgeCards))
    await run.palaces(list(changes?.memoryPalaces))
    const progress = await run.progress(changes?.progress)
    const content = Object.fromEntries(CONTENT_SECTIONS.map(key => [key, run.counts[key].done()]))
    return { content, progress, missingImages: run.missingImages, snapshot: snapshot.createdTime }
  })
}

/** One run of applyChanges: the lookups built while applying. */
class Apply {
  constructor(tx, changes, tiesToIncoming) {
    this.tx = tx
    this.changes = changes
    this.lww = (...args) => lww(...args, tiesToIncoming)
    this.counts = Object.fromEntries(CONTENT_SECTIONS.map(key => [key, new Count()]))
    this.missingImages = []
    this.incomingDeckUuids = new Set(list(changes.knowledgeDecks).map(d => d.uuid))
    this.incomingCardUuids = new Set(list(changes.knowledgeCards).map(c => c.uuid))
    this.incomingPalaceUuids = new Set(list(changes.memoryPalaces).map(p => p.uuid))
  }

  async load() {
    const tx = this.tx
    this.deckByUuid = new Map((await tx.all('SELECT * FROM knowledge_decks')).map(d => [d.uuid, d]))
    this.cardByUuid = new Map((await tx.all('SELECT * FROM knowledge_cards')).map(c => [c.uuid, c]))
    this.imageByFile = new Map((await tx.all('SELECT id, file_name FROM palace_images')).map(i => [i.file_name, i]))
    this.deleted = new Map((await tx.all('SELECT * FROM sync_tombstones')).map(t => [`${t.entity_type}|${t.sync_key}`, t]))
  }

  /** Whether this side deleted the item at or after the incoming edit, so it stays deleted. */
  deletedHere(type, key, edited) {
    const t = this.deleted.get(`${type}|${key}`)
    return t != null && compareTimes(t.deleted_time, edited) >= 0
  }

  async forgetDeletion(type, key) {
    if (this.deleted.delete(`${type}|${key}`)) {
      await this.tx.run('DELETE FROM sync_tombstones WHERE entity_type = ? AND sync_key = ?', [type, key])
    }
  }

  async remember(item) {
    const id = `${item.entityType}|${item.syncKey}`
    const known = this.deleted.get(id)
    // Unknown before this run: either new, or just recorded with the current time by a service deletion, while the
    // item was deleted earlier
    const time = known && compareTimes(known.deleted_time, item.deletedTime) > 0 ? known.deleted_time : item.deletedTime
    await this.tx.run(`INSERT INTO sync_tombstones (entity_type, sync_key, deleted_time) VALUES (?, ?, ?)
      ON CONFLICT (entity_type, sync_key) DO UPDATE SET deleted_time = excluded.deleted_time`, [item.entityType, item.syncKey, time])
    this.deleted.set(id, { entity_type: item.entityType, sync_key: item.syncKey, deleted_time: time })
  }

  async tombstones(items) {
    const ordered = items
      .filter(t => TOMBSTONE_ORDER.includes(t.entityType) && t.syncKey != null && t.deletedTime != null)
      .map((t, i) => [t, i])
      .sort(([a, i], [b, j]) => TOMBSTONE_ORDER.indexOf(a.entityType) - TOMBSTONE_ORDER.indexOf(b.entityType) || i - j)
      .map(([t]) => t)
    for (const t of ordered) {
      let kept
      if (t.entityType === TOMBSTONE.CARD) kept = await this.deleteCard(t)
      else if (t.entityType === TOMBSTONE.DECK) kept = await this.deleteDeck(t)
      else if (t.entityType === TOMBSTONE.PALACE) kept = await this.deletePalace(t)
      else kept = await this.deleteImage(t)
      if (!kept) await this.remember(t)
    }
  }

  /** Each returns whether the item is kept because it was edited after the deletion. */
  async deleteCard(t) {
    const card = this.cardByUuid.get(t.syncKey)
    if (!card) return false
    if (compareTimes(card.updated_time, t.deletedTime) > 0) {
      this.counts.knowledgeCards.skipped++
      return true
    }
    await knowledge.deleteCard(this.tx, card.id)
    this.cardByUuid.delete(t.syncKey)
    this.counts.knowledgeCards.deleted++
    return false
  }

  async deleteDeck(t) {
    const deck = this.deckByUuid.get(t.syncKey)
    if (!deck) return false
    if (compareTimes(deck.updated_time, t.deletedTime) > 0) {
      this.counts.knowledgeDecks.skipped++
      return true
    }
    const inDeck = await this.tx.all('SELECT uuid FROM knowledge_cards WHERE deck_id = ?', [deck.id])
    await knowledge.deleteDeck(this.tx, deck.id)
    inDeck.forEach(c => this.cardByUuid.delete(c.uuid))
    this.counts.knowledgeCards.deleted += inDeck.length
    this.deckByUuid.delete(t.syncKey)
    this.counts.knowledgeDecks.deleted++
    return false
  }

  async deletePalace(t) {
    const palace = await this.tx.get('SELECT * FROM memory_palaces WHERE uuid = ?', [t.syncKey])
    if (!palace) return false
    if (compareTimes(palace.updated_time, t.deletedTime) > 0) {
      this.counts.memoryPalaces.skipped++
      return true
    }
    await palaces.remove(this.tx, palace.id)
    this.counts.memoryPalaces.deleted++
    return false
  }

  async deleteImage(t) {
    const image = this.imageByFile.get(t.syncKey)
    if (!image) return false
    this.imageByFile.delete(t.syncKey)
    await palaceImages.remove(this.tx, image.id)
    this.counts.palaceImages.deleted++
    return false
  }

  async images(items) {
    const count = this.counts.palaceImages
    for (const item of items) {
      if (!item.fileName) {
        count.skipped++
      } else if (this.imageByFile.has(item.fileName)) {
        count.unchanged++
      } else if (this.deletedHere(TOMBSTONE.IMAGE, item.fileName, item.createdTime)) {
        count.skipped++
      } else if (typeof item.data !== 'string') {
        this.missingImages.push(item.fileName)
        count.skipped++
      } else {
        const added = await palaceImages.add(this.tx, {
          title: item.title, originalName: item.originalName, dataUrl: item.data, fileName: item.fileName, createdTime: item.createdTime,
        })
        await this.forgetDeletion(TOMBSTONE.IMAGE, item.fileName)
        this.imageByFile.set(item.fileName, { id: added.id, file_name: item.fileName })
        count.added++
      }
    }
  }

  async codes() {
    await this.codeSection('paoCodes', 'pao_codes', 'number_string', 'numberString',
      [['person', 'person'], ['action', 'action'], ['object', 'object']], false)
    await this.codeSection('objectCodes', 'object_codes', 'number_string', 'numberString',
      [['object_name', 'objectName'], ['hint', 'hint']], true)
    await this.codeSection('cardCodes', 'card_codes', 'card_key', 'cardKey',
      [['image_name', 'imageName'], ['hint', 'hint']], true)
  }

  /** `fields`: [column, json field] of the text; the first one is required. */
  async codeSection(section, table, keyColumn, keyField, fields, weighted) {
    const tx = this.tx
    const count = this.counts[section]
    const existing = new Map((await tx.all(`SELECT * FROM ${table}`)).map(r => [r[keyColumn], r]))
    const required = section === 'paoCodes' ? fields : fields.slice(0, 1)
    for (const item of list(this.changes[section])) {
      if (blank(item[keyField]) || required.some(([, f]) => blank(item[f]))) {
        count.skipped++
        continue
      }
      const weight = int(item.weight, 1)
      const row = existing.get(item[keyField])
      if (!row) {
        const columns = [keyColumn, ...fields.map(([c]) => c), ...(weighted ? ['weight'] : []), 'updated_time']
        const values = [item[keyField], ...fields.map(([, f]) => nullish(item[f])), ...(weighted ? [weight] : []), nullish(item.updatedTime)]
        await tx.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, values)
        existing.set(item[keyField], {})
        count.added++
        continue
      }
      const { take, time } = this.lww(row.updated_time, content(...fields.map(([c]) => row[c])),
        item.updatedTime, content(...fields.map(([, f]) => item[f])))
      const sets = []
      const params = []
      if (take) fields.forEach(([c, f]) => { sets.push(`${c} = ?`); params.push(nullish(item[f])) })
      if (compareTimes(time, row.updated_time) !== 0) { sets.push('updated_time = ?'); params.push(time) }
      const heavier = weighted && weight > row.weight
      if (heavier) { sets.push('weight = ?'); params.push(weight) }
      if (sets.length > 0) await tx.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, [...params, row.id])
      count.changed(take || heavier)
    }
  }

  async decks(items) {
    const tx = this.tx
    const count = this.counts.knowledgeDecks
    for (const item of items) {
      if (blank(item.uuid) || blank(item.name)) {
        count.skipped++
        continue
      }
      let deck = this.deckByUuid.get(item.uuid)
      if (!deck) {
        deck = (await tx.all('SELECT * FROM knowledge_decks WHERE name = ? ORDER BY created_time, id', [item.name]))
          .find(d => !this.incomingDeckUuids.has(d.uuid))
        if (deck) await this.adoptUuid('knowledge_decks', deck, item.uuid, this.deckByUuid)
      }
      if (!deck) {
        if (this.deletedHere(TOMBSTONE.DECK, item.uuid, item.updatedTime)) {
          count.skipped++
          continue
        }
        await this.forgetDeletion(TOMBSTONE.DECK, item.uuid)
        const row = {
          uuid: item.uuid, name: item.name, description: nullish(item.description), topic: nullish(item.topic),
          created_time: item.createdTime ?? now(), updated_time: nullish(item.updatedTime),
        }
        const { lastId } = await tx.run(`INSERT INTO knowledge_decks (uuid, name, description, topic, created_time, updated_time)
          VALUES (?, ?, ?, ?, ?, ?)`, Object.values(row))
        this.deckByUuid.set(item.uuid, { id: lastId, ...row })
        count.added++
        continue
      }
      const { take, time } = this.lww(deck.updated_time, content(deck.name, deck.description, deck.topic),
        item.updatedTime, content(item.name, item.description, item.topic))
      if (take) {
        Object.assign(deck, { name: item.name, description: nullish(item.description), topic: nullish(item.topic) })
        await tx.run('UPDATE knowledge_decks SET name = ?, description = ?, topic = ? WHERE id = ?',
          [deck.name, deck.description, deck.topic, deck.id])
      }
      await this.setTime('knowledge_decks', deck, time)
      count.changed(take)
    }
  }

  async cards(items) {
    const tx = this.tx
    const count = this.counts.knowledgeCards
    const deckUuidById = () => new Map([...this.deckByUuid.values()].map(d => [d.id, d.uuid]))
    for (const item of items) {
      const deck = item.deckUuid == null ? undefined : this.deckByUuid.get(item.deckUuid)
      if (blank(item.uuid) || !deck || blank(item.question) || item.answer == null) {
        count.skipped++
        continue
      }
      const suspended = item.suspended === true
      let card = this.cardByUuid.get(item.uuid)
      if (!card) {
        card = (await tx.all('SELECT * FROM knowledge_cards WHERE deck_id = ? ORDER BY id', [deck.id]))
          .find(c => c.question === item.question && !this.incomingCardUuids.has(c.uuid))
        if (card) await this.adoptUuid('knowledge_cards', card, item.uuid, this.cardByUuid)
      }
      if (!card) {
        if (this.deletedHere(TOMBSTONE.CARD, item.uuid, item.updatedTime)) {
          count.skipped++
          continue
        }
        await this.forgetDeletion(TOMBSTONE.CARD, item.uuid)
        const row = {
          uuid: item.uuid, deck_id: deck.id, question: item.question, answer: item.answer, note: nullish(item.note),
          suspended: suspended ? 1 : 0, created_time: item.createdTime ?? now(), updated_time: nullish(item.updatedTime),
        }
        const { lastId } = await tx.run(`INSERT INTO knowledge_cards (uuid, deck_id, question, answer, note, suspended, created_time, updated_time)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, Object.values(row))
        this.cardByUuid.set(item.uuid, { id: lastId, ...row })
        count.added++
        continue
      }
      const localDeckUuid = deckUuidById().get(card.deck_id) ?? null
      const { take, time } = this.lww(card.updated_time,
        content(localDeckUuid, card.question, card.answer, card.note, card.suspended === 1),
        item.updatedTime, content(deck.uuid, item.question, item.answer, item.note, suspended))
      if (take) {
        Object.assign(card, { deck_id: deck.id, question: item.question, answer: item.answer, note: nullish(item.note), suspended: suspended ? 1 : 0 })
        await tx.run('UPDATE knowledge_cards SET deck_id = ?, question = ?, answer = ?, note = ?, suspended = ? WHERE id = ?',
          [card.deck_id, card.question, card.answer, card.note, card.suspended, card.id])
      }
      await this.setTime('knowledge_cards', card, time)
      count.changed(take)
    }
  }

  async palaces(items) {
    const tx = this.tx
    const count = this.counts.memoryPalaces
    const byUuid = new Map((await tx.all('SELECT * FROM memory_palaces')).map(p => [p.uuid, p]))
    for (const item of items) {
      if (blank(item.uuid) || blank(item.name)) {
        count.skipped++
        continue
      }
      const route = list(item.loci).filter(l => !blank(l.name))
      let palace = byUuid.get(item.uuid)
      if (!palace) {
        palace = (await tx.all('SELECT * FROM memory_palaces WHERE name = ? ORDER BY created_time, id', [item.name]))
          .find(p => !this.incomingPalaceUuids.has(p.uuid))
        if (palace) await this.adoptUuid('memory_palaces', palace, item.uuid, byUuid)
      }
      if (!palace) {
        if (this.deletedHere(TOMBSTONE.PALACE, item.uuid, item.updatedTime)) {
          count.skipped++
          continue
        }
        await this.forgetDeletion(TOMBSTONE.PALACE, item.uuid)
        const row = {
          uuid: item.uuid, name: item.name, note: nullish(item.note),
          created_time: item.createdTime ?? now(), updated_time: nullish(item.updatedTime),
        }
        const { lastId } = await tx.run('INSERT INTO memory_palaces (uuid, name, note, created_time, updated_time) VALUES (?, ?, ?, ?, ?)',
          Object.values(row))
        byUuid.set(item.uuid, { id: lastId, ...row })
        await this.writeRoute(lastId, route, [])
        count.added++
        continue
      }
      const current = await tx.all('SELECT * FROM palace_loci WHERE palace_id = ? ORDER BY position', [palace.id])
      const fileNames = new Map([...this.imageByFile.values()].map(i => [i.id, i.file_name]))
      const localContent = palaceContent(palace.name, palace.note, current.map(l => ({
        name: l.name, note: l.note, imageFileName: l.image_id == null ? null : fileNames.get(l.image_id) ?? null,
      })))
      const { take, time } = this.lww(palace.updated_time, localContent, item.updatedTime, palaceContent(item.name, item.note, route))
      let changed = take
      if (take) {
        Object.assign(palace, { name: item.name, note: nullish(item.note) })
        await tx.run('UPDATE memory_palaces SET name = ?, note = ? WHERE id = ?', [palace.name, palace.note, palace.id])
        await this.writeRoute(palace.id, route, current)
      } else {
        changed = await this.mergeStats(current, route)
      }
      await this.setTime('memory_palaces', palace, time)
      count.changed(changed)
    }
  }

  /** Replaces the route; a locus with the same name at the same place keeps the larger statistics. */
  async writeRoute(palaceId, route, current) {
    await this.tx.run('DELETE FROM palace_loci WHERE palace_id = ?', [palaceId])
    for (let i = 0; i < route.length; i++) {
      const item = route[i]
      const old = current[i]?.name === item.name ? current[i] : null
      const uses = int(item.useCount, 0)
      const errors = int(item.errorCount, 0)
      const image = item.imageFileName == null ? undefined : this.imageByFile.get(item.imageFileName)
      await this.tx.run('INSERT INTO palace_loci (palace_id, position, name, note, image_id, use_count, error_count) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        palaceId, i, item.name, nullish(item.note), image?.id ?? null,
        old ? Math.max(uses, old.use_count) : uses, old ? Math.max(errors, old.error_count) : errors,
      ])
    }
  }

  /** The kept route takes the larger statistics of incoming loci with the same name at the same place. */
  async mergeStats(current, route) {
    let changed = false
    for (let i = 0; i < Math.min(current.length, route.length); i++) {
      const l = current[i]
      if (l.name !== route[i].name) continue
      const uses = Math.max(l.use_count, int(route[i].useCount, 0))
      const errors = Math.max(l.error_count, int(route[i].errorCount, 0))
      if (uses !== l.use_count || errors !== l.error_count) {
        await this.tx.run('UPDATE palace_loci SET use_count = ?, error_count = ? WHERE id = ?', [uses, errors, l.id])
        changed = true
      }
    }
    return changed
  }

  async setTime(table, row, time) {
    if (compareTimes(time, row.updated_time) === 0) return
    row.updated_time = time
    await this.tx.run(`UPDATE ${table} SET updated_time = ? WHERE id = ?`, [time, row.id])
  }

  /** The two items become one: both sides keep the smaller uuid. */
  async adoptUuid(table, row, incoming, byUuid) {
    const local = row.uuid
    if (incoming < local) {
      row.uuid = incoming
      await this.tx.run(`UPDATE ${table} SET uuid = ? WHERE id = ?`, [incoming, row.id])
    }
    byUuid.set(incoming, row)
    byUuid.set(local, row)
  }

  async progress(progress) {
    if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return {}
    const data = { ...progress }
    const cardIds = new Set()
    if (Array.isArray(data.srsCards)) {
      // Knowledge reviews travel keyed by card uuid; the import merge wants the local card id
      data.srsCards = data.srsCards.map(item => {
        if (item?.moduleType !== KNOWLEDGE) return item
        const card = this.cardByUuid.get(item.itemKey)
        if (card) cardIds.add(card.id)
        return { ...item, itemKey: card ? String(card.id) : 'unknown' }
      })
    }
    return mergeProgress(this.tx, data, cardIds)
  }
}
