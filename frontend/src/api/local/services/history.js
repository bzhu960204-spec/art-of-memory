import { shuffle } from '../../../utils/random'
import { chunks, getMeta } from '../db/database'
import { addDays, now, today as currentDay } from '../time'
import { ValidationError } from '../validation'
import * as srs from './srs'

/**
 * History question bank: training rounds, spaced-repetition review and user feedback, ported from the backend
 * HistoryEventService (syncing from Wikimedia is desktop-only). Results match the backend responses.
 */
const MODULE = 'DATES'
const ALL_TOPICS = 'ALL'
const TOPICS_META = 'history.topics'
const EVENT_KEY = /^Q\d+(-[A-Z]+)?$/
const STATUSES = ['ACTIVE', 'UNIMPORTANT', 'WRONG']
const OUTCOMES = ['CORRECT', 'WRONG', 'KNOWN']
const LIBRARY_FILTERS = ['ALL', 'LEARNED', 'DUE', 'UNIMPORTANT', 'WRONG']
// New events are drawn at random from the top-ranked unlearned ones, so the bank is learned in order of importance
export const MIN_POOL = 40
export const POOL_FACTOR = 4

const invalid = (detail) => new ValidationError(`请求参数不合法: ${detail}`)
const malformed = () => new ValidationError('请求格式不正确')
const notFound = (id) => new ValidationError(`事件不存在: ${id}`)

function checkRange(name, value, min, max) {
  if (!Number.isInteger(value)) throw malformed()
  if (value < min) throw invalid(`${name} 最小不能小于${min}`)
  if (max != null && value > max) throw invalid(`${name} 最大不能超过${max}`)
  return value
}

function checkEventKey(wikidataId) {
  if (!EVENT_KEY.test(wikidataId ?? '')) throw invalid(`wikidataId 需要匹配正则表达式"${EVENT_KEY.source.slice(1, -1)}"`)
  return wikidataId
}

const flag = (value) => value === true || value === 'true'
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const topicSet = (topics) => [...new Set((topics ?? '').split(',').filter(t => t.trim()))].sort()

const toEvent = (row) => ({
  wikidataId: row.wikidata_id,
  title: row.title,
  description: row.description,
  year: row.event_year,
  month: row.event_month,
  day: row.event_day,
  importance: row.importance,
  category: row.category,
  topics: topicSet(row.topics),
  parentWikidataId: row.parent_wikidata_id,
  status: row.status,
})

/** The EventView of the backend. */
const view = ({ wikidataId, title, description, year, month, day, importance, category, topics }) =>
  ({ wikidataId, title, description, year, month, day, importance, category, topics: [...topics] })

const toCard = (row) => ({
  itemKey: row.item_key,
  repetitions: row.repetitions,
  dueDate: row.due_date,
  learnedTime: row.created_time ?? row.last_reviewed ?? null,
  knownBefore: row.known_before === 1,
})

const allEvents = async (db, where = '', params = []) =>
  (await db.all(`SELECT * FROM history_events ${where} ORDER BY id`, params)).map(toEvent)

async function eventsByIds(db, ids) {
  const events = []
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    events.push(...await allEvents(db, `WHERE wikidata_id IN (${chunk.map(() => '?').join(', ')})`, chunk))
  }
  return events
}

const cards = async (db) =>
  (await db.all('SELECT * FROM srs_cards WHERE module_type = ? ORDER BY id', [MODULE])).map(toCard)

/**
 * Learning topics {key, name, description}: those imported from a desktop backup, then any other key used by an event.
 * The backend knows its topic definitions; the phone only knows what the backup brought.
 */
// Backend HistoryTopics.ALL, used until a backup brings the topic list (the keys never change)
const DEFAULT_TOPICS = [
  { key: 'WORLD', name: '世界史', description: '全球范围的重大事件和维基百科“历史上的今天”精选' },
  { key: 'CHINA', name: '中国史', description: '中国及历代王朝的事件、朝代兴亡、皇帝即位' },
  { key: 'USA', name: '美国史', description: '美国（含十三殖民地、南方邦联）的事件与历任总统' },
  { key: 'UK', name: '英国史', description: '英格兰、苏格兰、大不列颠及联合王国的事件、君主与首相' },
  { key: 'FRANCE', name: '法国史', description: '法兰克王国至法兰西第五共和国的事件、君主与总统' },
  { key: 'RUSSIA', name: '俄罗斯史', description: '基辅罗斯、沙俄、俄罗斯帝国、苏联及俄罗斯联邦的事件与领导人' },
  { key: 'TECH', name: '科技史', description: '重要发明与发现、航天任务、编程语言与操作系统、科技企业' },
]

export async function loadTopics(db) {
  let topics = DEFAULT_TOPICS.map(t => ({ ...t }))
  try {
    const parsed = JSON.parse(await getMeta(db, TOPICS_META))
    if (Array.isArray(parsed) && parsed.length > 0) {
      topics = parsed.filter(t => t?.key).map(t => ({ key: t.key, name: t.name ?? t.key, description: t.description ?? null }))
    }
  } catch {
    // Missing or corrupt meta: keep the default topics
  }
  const known = new Set(topics.map(t => t.key))
  const used = new Set()
  for (const row of await db.all('SELECT DISTINCT topics FROM history_events')) topicSet(row.topics).forEach(k => used.add(k))
  for (const key of [...used].filter(k => !known.has(k)).sort()) topics.push({ key, name: key, description: null })
  return topics
}

/** Events of a learning topic; ALL or blank = every event. Unknown topics are rejected. */
async function inTopic(db, topic) {
  if (topic == null || String(topic).trim() === '' || topic === ALL_TOPICS) return () => true
  if (!(await loadTopics(db)).some(t => t.key === topic)) throw new ValidationError(`未知的学习主题: ${topic}`)
  return (e) => e.topics.includes(topic)
}

/**
 * Orders events by their importance rank within their own category (top of every category first).
 * Sitelink counts are not comparable across categories: an independence day is scored by the country's
 * article count, which would otherwise crowd out every battle, treaty and discovery.
 */
export function byCategoryRank(events) {
  const groups = new Map()
  for (const e of events) {
    if (!groups.has(e.category)) groups.set(e.category, [])
    groups.get(e.category).push(e)
  }
  const rank = new Map()
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => b.importance - a.importance)
    sorted.forEach((e, i) => rank.set(e, i / sorted.length))
  }
  return [...events].sort((a, b) => rank.get(a) - rank.get(b) || b.importance - a.importance)
}

/**
 * GET /history/round. Events to memorise: important events not learned yet (no review card), parent and child
 * events never together. Falls back to learned events when not enough new ones match the filters.
 */
export async function getRound(db, { count = 10, topic = ALL_TOPICS, category, exactDay = false } = {}, random = Math.random) {
  checkRange('count', count, 1, 50)
  const matchesTopic = await inTopic(db, topic)
  const filter = (e) => matchesTopic(e)
    && (category == null || String(category).trim() === '' || e.category === category)
    && (!flag(exactDay) || e.day != null)

  const learned = new Set((await db.all('SELECT item_key FROM srs_cards WHERE module_type = ?', [MODULE])).map(r => r.item_key))
  const matching = (await allEvents(db, "WHERE status = 'ACTIVE'")).filter(filter)
  const fresh = shuffle(byCategoryRank(matching.filter(e => !learned.has(e.wikidataId)))
    .slice(0, Math.max(MIN_POOL, count * POOL_FACTOR)), random)
  const old = shuffle(matching.filter(e => learned.has(e.wikidataId)), random)

  const picked = []
  const pickedIds = new Set()
  const pickedParents = new Set()
  let includesLearned = false
  for (const source of [fresh, old]) {
    for (const e of source) {
      if (picked.length >= count) break
      if (pickedIds.has(e.parentWikidataId) || pickedParents.has(e.wikidataId)) continue
      picked.push(e)
      pickedIds.add(e.wikidataId)
      if (e.parentWikidataId != null) pickedParents.add(e.parentWikidataId)
      includesLearned ||= source === old
    }
  }
  return { events: picked.map(view), includesLearned }
}

/** GET /history/due. Events of the topic due for review today, most overdue first. */
export async function getDue(db, limit = 20, topic = ALL_TOPICS, today = currentDay()) {
  checkRange('limit', limit, 1, 100)
  const filter = await inTopic(db, topic)
  const ids = await srs.dueItems(db, MODULE, today, 2 ** 31 - 1)
  const events = new Map((await eventsByIds(db, ids))
    .filter(e => e.status === 'ACTIVE' && filter(e)).map(e => [e.wikidataId, e]))
  return ids.filter(id => events.has(id)).slice(0, limit).map(id => view(events.get(id)))
}

/** POST /history/answers. Schedules every answered event: correct / known = proficient, wrong = unknown. Resolves to null. */
export async function recordAnswers(db, answers, today = currentDay()) {
  if (!Array.isArray(answers)) throw malformed()
  for (const a of answers) {
    if (a?.wikidataId == null) throw invalid('wikidataId 不能为null')
    if (typeof a.wikidataId !== 'string') throw malformed()
    checkEventKey(a.wikidataId)
    if (a.outcome == null) throw invalid('outcome 不能为null')
    if (!OUTCOMES.includes(a.outcome)) throw malformed()
  }
  await db.transaction(async tx => {
    const known = new Set((await eventsByIds(tx, [...new Set(answers.map(a => a.wikidataId))])).map(e => e.wikidataId))
    const ratings = new Map()
    const firstOutcome = new Map()
    for (const a of answers) {
      if (!firstOutcome.has(a.wikidataId)) firstOutcome.set(a.wikidataId, a.outcome)
      if (known.has(a.wikidataId) && !ratings.has(a.wikidataId)) ratings.set(a.wikidataId, a.outcome === 'WRONG' ? 3 : 1)
    }
    await srs.recordRatings(tx, MODULE, ratings, today)

    // Remember which events were already known, so practice can leave them out; a wrong answer clears it
    const byValue = new Map([[true, []], [false, []]])
    for (const key of ratings.keys()) {
      const outcome = firstOutcome.get(key)
      if (outcome !== 'CORRECT') byValue.get(outcome === 'KNOWN').push(key)
    }
    for (const [knownBefore, keys] of byValue) {
      for (const chunk of chunks(keys)) {
        await tx.run(`UPDATE srs_cards SET known_before = ? WHERE module_type = ? AND item_key IN (${chunk.map(() => '?').join(', ')})`,
          [knownBefore, MODULE, ...chunk])
      }
    }
  })
  return null
}

/**
 * GET /history/recent. Active events first learned within the last `days` days (today counts as day 1), most recent
 * first. wrongOnly keeps events whose last answer was wrong (the review card was reset to 0 repetitions).
 */
export async function getRecent(db, { days = 7, topic = ALL_TOPICS, includeKnown = false, wrongOnly = false, limit = 100 } = {},
  today = currentDay()) {
  checkRange('days', days, 1, 365)
  checkRange('limit', limit, 1, 500)
  const filter = await inTopic(db, topic)
  const since = `${addDays(today, -(days - 1))}T00:00:00`
  const recent = (await cards(db))
    .filter(c => c.learnedTime != null && c.learnedTime >= since)
    .filter(c => flag(includeKnown) || !c.knownBefore)
    .filter(c => !flag(wrongOnly) || c.repetitions === 0)
    .sort((a, b) => compare(b.learnedTime, a.learnedTime))
  const events = new Map((await eventsByIds(db, recent.map(c => c.itemKey)))
    .filter(e => e.status === 'ACTIVE' && filter(e)).map(e => [e.wikidataId, e]))
  return recent.map(c => events.get(c.itemKey)).filter(Boolean).slice(0, limit).map(view)
}

/** GET /history/events. Browses the whole bank, including hidden events, so flags and learning progress can be corrected. */
export async function getLibrary(db, { filter = 'ALL', topic = ALL_TOPICS, q, page = 0, size = 20 } = {}, today = currentDay()) {
  filter ??= 'ALL'
  if (!LIBRARY_FILTERS.includes(filter)) throw malformed()
  checkRange('page', page, 0)
  checkRange('size', size, 1, 100)
  const matchesTopic = await inTopic(db, topic)
  const cardOf = new Map((await cards(db)).map(c => [c.itemKey, c]))
  const query = (q ?? '').trim().toLowerCase()

  const byFilter = {
    ALL: () => true,
    LEARNED: (e) => cardOf.has(e.wikidataId),
    DUE: (e) => e.status === 'ACTIVE' && cardOf.has(e.wikidataId) && cardOf.get(e.wikidataId).dueDate <= today,
    UNIMPORTANT: (e) => e.status === 'UNIMPORTANT',
    WRONG: (e) => e.status === 'WRONG',
  }[filter]
  const matchesQuery = (e) => query === '' || e.title.toLowerCase().includes(query)
    || (e.description != null && e.description.toLowerCase().includes(query)) || String(e.year) === query
  const learnedTime = (e) => cardOf.get(e.wikidataId).learnedTime
  const order = {
    // Most recently learned first, unknown learning times last
    LEARNED: (a, b) => (learnedTime(a) == null) - (learnedTime(b) == null) || compare(learnedTime(b), learnedTime(a)),
    DUE: (a, b) => compare(cardOf.get(a.wikidataId).dueDate, cardOf.get(b.wikidataId).dueDate),
  }[filter] ?? ((a, b) => b.importance - a.importance)

  const all = (await allEvents(db)).filter(e => byFilter(e) && matchesTopic(e) && matchesQuery(e)).sort(order)
  const items = all.slice(page * size, page * size + size).map(e => {
    const card = cardOf.get(e.wikidataId)
    return card
      ? { event: view(e), status: e.status, learnedAt: card.learnedTime, dueDate: card.dueDate, knownBefore: card.knownBefore }
      : { event: view(e), status: e.status, learnedAt: null, dueDate: null, knownBefore: false }
  })
  return { items, total: all.length, page, size }
}

/** DELETE /history/events/{id}/progress. Forgets the learning progress of an event. Resolves to null. */
export async function resetProgress(db, wikidataId) {
  checkEventKey(wikidataId)
  await db.transaction(async tx => {
    if (!await tx.get('SELECT 1 FROM history_events WHERE wikidata_id = ?', [wikidataId])) throw notFound(wikidataId)
    await tx.run('DELETE FROM srs_cards WHERE module_type = ? AND item_key = ?', [MODULE, wikidataId])
  })
  return null
}

/** PUT /history/events/{id}/status. Flags an event (ACTIVE / UNIMPORTANT / WRONG); resolves to its EventView. */
export async function updateStatus(db, wikidataId, status) {
  checkEventKey(wikidataId)
  if (status == null) throw invalid('status 不能为null')
  if (!STATUSES.includes(status)) throw malformed()
  return db.transaction(async tx => {
    const changes = (await tx.run('UPDATE history_events SET status = ?, updated_time = ? WHERE wikidata_id = ?',
      [status, now(), wikidataId])).changes
    if (!changes) throw notFound(wikidataId)
    return view((await allEvents(tx, 'WHERE wikidata_id = ?', [wikidataId]))[0])
  })
}

/** GET /history/stats. Counts within the topic (learned / due count active events only), plus the size of every topic. */
export async function getStats(db, topic = ALL_TOPICS, today = currentDay()) {
  const filter = await inTopic(db, topic)
  const all = await allEvents(db)
  const active = all.filter(e => e.status === 'ACTIVE')
  const inTopicEvents = active.filter(filter)
  const hidden = all.filter(e => e.status !== 'ACTIVE' && filter(e)).length

  const ids = new Set(inTopicEvents.map(e => e.wikidataId))
  const topicCards = (await cards(db)).filter(c => ids.has(c.itemKey))
  const due = topicCards.filter(c => c.dueDate <= today).length

  const counts = new Map()
  for (const e of inTopicEvents) counts.set(e.category, (counts.get(e.category) ?? 0) + 1)
  const categories = [...counts]
    .sort(([ka, a], [kb, b]) => b - a || compare(ka, kb))
    .map(([category, count]) => ({ category, count }))
  const topics = (await loadTopics(db)).map(t => ({ ...t, count: active.filter(e => e.topics.includes(t.key)).length }))
  return { active: inTopicEvents.length, hidden, learned: topicCards.length, due, categories, topics }
}
