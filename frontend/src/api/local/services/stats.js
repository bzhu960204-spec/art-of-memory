import { shuffle } from '../../../utils/random'

/** Dashboard statistics (backend AnalyticsService), random words (WordService) and shuffled decks (CardController). */

/** 'YYYY-MM-DDTHH:mm:ss' of `days` days before now, like LocalDateTime.now().minusDays(days). */
function since(days) {
  const d = new Date(Date.now() - days * 86400000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const average = (values) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length)

/** Per-day aggregates for the last `days` days, optionally for one module only. */
export async function trend(db, days, module) {
  const rows = module
    ? await db.all('SELECT * FROM train_records WHERE module_type = ? AND created_time >= ? ORDER BY created_time', [module, since(days)])
    : await db.all('SELECT * FROM train_records WHERE created_time >= ? ORDER BY created_time', [since(days)])
  const byDate = new Map()
  for (const r of rows) {
    const date = r.created_time.slice(0, 10)
    if (!byDate.has(date)) byDate.set(date, [])
    byDate.get(date).push(r)
  }
  return [...byDate].map(([date, day]) => ({
    date,
    sessions: day.length,
    avgAccuracy: average(day.map(r => r.accuracy_rate)),
    avgResponseMs: average(day.filter(r => r.avg_response_ms != null).map(r => r.avg_response_ms)),
    totalItems: day.reduce((sum, r) => sum + r.total_items, 0),
  }))
}

export async function summary(db, days) {
  const from = since(days)
  const modules = (await db.all(
    `SELECT module_type, COUNT(*) AS sessions, AVG(accuracy_rate) AS acc, AVG(avg_response_ms) AS ms
     FROM train_records WHERE created_time >= ? GROUP BY module_type`, [from]))
    .map(r => ({ moduleType: r.module_type, sessions: r.sessions, avgAccuracy: r.acc ?? 0, avgResponseMs: r.ms ?? 0 }))
  const heatmap = {}
  for (const r of await db.all(
    'SELECT substr(created_time, 1, 10) AS day, COUNT(*) AS n FROM train_records WHERE created_time >= ? GROUP BY day ORDER BY day', [from])) {
    heatmap[r.day] = r.n
  }
  return { modules, totalSessions: modules.reduce((sum, m) => sum + m.sessions, 0), heatmap }
}

export async function weakest(db, limit, module) {
  const rows = module
    ? await db.all('SELECT * FROM wrong_items WHERE module_type = ? ORDER BY error_count DESC, id LIMIT ?', [module, limit])
    : await db.all('SELECT * FROM wrong_items ORDER BY error_count DESC, id LIMIT ?', [limit])
  return rows.map(r => ({
    id: r.id, moduleType: r.module_type, itemContent: r.item_content, errorCount: r.error_count, lastFailedTime: r.last_failed_time,
  }))
}

/** Personal bests over all time, keyed by module type. */
export async function bests(db) {
  const competition = new Map((await db.all(
    `SELECT module_type, MAX(score) AS best, COUNT(*) AS n FROM train_records
     WHERE train_mode = 'COMPETITION' AND score IS NOT NULL GROUP BY module_type`)).map(r => [r.module_type, r]))
  const result = {}
  for (const r of await db.all(
    `SELECT module_type, MAX(accuracy_rate) AS acc, MIN(avg_response_ms) AS ms, COUNT(*) AS n, SUM(total_items) AS items
     FROM train_records GROUP BY module_type`)) {
    const comp = competition.get(r.module_type)
    result[r.module_type] = {
      bestAccuracy: r.acc ?? 0,
      bestResponseMs: r.ms ?? 0,
      totalSessions: r.n,
      totalItems: r.items ?? 0,
      bestCompetitionScore: comp ? comp.best : null,
      competitionSessions: comp ? comp.n : 0,
    }
  }
  return result
}

// ---- words ----

// Share of each category in a mixed (competition style) list: mostly concrete nouns
const ABSTRACT_SHARE = 0.1
const VERB_SHARE = 0.1

async function randomWords(db, category, limit) {
  if (limit <= 0) return []
  const rows = category === 'CONCRETE'
    ? await db.all("SELECT word FROM words WHERE category = 'CONCRETE' OR category IS NULL ORDER BY RANDOM() LIMIT ?", [limit])
    : await db.all('SELECT word FROM words WHERE category = ? ORDER BY RANDOM() LIMIT ?', [category, limit])
  return rows.map(r => r.word)
}

/** Distinct random words; `mixed` draws 80% concrete nouns, 10% abstract nouns and 10% verbs, shuffled. */
export async function getRandomWords(db, limit, mixed, random = Math.random) {
  if (!mixed) return (await db.all('SELECT word FROM words ORDER BY RANDOM() LIMIT ?', [limit])).map(r => r.word)
  const words = [
    ...await randomWords(db, 'ABSTRACT', Math.round(limit * ABSTRACT_SHARE)),
    ...await randomWords(db, 'VERB', Math.round(limit * VERB_SHARE)),
  ]
  // Concrete words fill the rest, also covering a shortage in the smaller categories
  words.push(...await randomWords(db, 'CONCRETE', limit - words.length))
  return shuffle(words, random)
}

// ---- cards ----

const SUITS = ['♠', '♥', '♦', '♣']
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']

export function shuffledDeck(random = Math.random) {
  return shuffle(SUITS.flatMap(suit => RANKS.map(rank => ({ suit, rank, id: suit + rank }))), random)
}
