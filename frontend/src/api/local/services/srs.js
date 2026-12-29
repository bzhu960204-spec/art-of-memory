import { chunks } from '../db/database'
import { addDays, now } from '../time'

/**
 * SM-2 spaced repetition, ported from the backend SrsService.
 * Ratings map to SM-2 quality: 1 (proficient) = 5, 2 (rusty) = 3, 3 (unknown) = 1.
 */
export const MIN_EASE = 1.3

export function qualityOf(rating) {
  if (rating === 1) return 5
  if (rating === 2) return 3
  return 1
}

/** One SM-2 step; returns the updated card. */
export function schedule(card, quality, today) {
  let { repetitions, intervalDays } = card
  if (quality < 3) {
    repetitions = 0
    intervalDays = 1
  } else {
    repetitions += 1
    if (repetitions === 1) intervalDays = 1
    else if (repetitions === 2) intervalDays = 6
    else intervalDays = Math.round(intervalDays * card.easeFactor)
  }
  const ease = card.easeFactor + 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)
  return { ...card, repetitions, intervalDays, easeFactor: Math.max(MIN_EASE, ease), dueDate: addDays(today, intervalDays) }
}

const toCard = (row) => ({
  itemKey: row.item_key,
  easeFactor: row.ease_factor,
  intervalDays: row.interval_days,
  repetitions: row.repetitions,
  dueDate: row.due_date,
})

/**
 * Schedules every reviewed item. Within one session a card may be shown several times
 * (it is re-queued after a miss); only its first rating counts, as that reflects real recall.
 */
export async function recordReview(db, module, items, today) {
  const firstRating = new Map()
  for (const item of items) if (!firstRating.has(item.numberString)) firstRating.set(item.numberString, item.rating)
  await recordRatings(db, module, firstRating, today)
}

/** Schedules items by key (Map key → rating); ratings use the same 1 (proficient) .. 3 (unknown) scale. */
export async function recordRatings(db, module, firstRating, today) {
  if (firstRating.size === 0) return
  await db.transaction(async tx => {
    const existing = new Map()
    for (const keys of chunks([...firstRating.keys()])) {
      const rows = await tx.all(
        `SELECT * FROM srs_cards WHERE module_type = ? AND item_key IN (${keys.map(() => '?').join(', ')})`,
        [module, ...keys])
      rows.forEach(r => existing.set(r.item_key, toCard(r)))
    }
    const reviewedAt = now()
    const values = [...firstRating].map(([key, rating]) => {
      const card = existing.get(key) ?? { itemKey: key, easeFactor: 2.5, intervalDays: 0, repetitions: 0 }
      const next = schedule(card, qualityOf(rating), today)
      return [module, key, next.easeFactor, next.intervalDays, next.repetitions, next.dueDate, reviewedAt, reviewedAt]
    })
    // One multi-row upsert per chunk: a round of hundreds of answers is a handful of bridge calls on the device
    for (const batch of chunks(values, 8)) {
      await tx.run(
        `INSERT INTO srs_cards (module_type, item_key, ease_factor, interval_days, repetitions, due_date, last_reviewed, created_time)
         VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
         ON CONFLICT (module_type, item_key) DO UPDATE SET
           ease_factor = excluded.ease_factor, interval_days = excluded.interval_days, repetitions = excluded.repetitions,
           due_date = excluded.due_date, last_reviewed = excluded.last_reviewed`,
        batch.flat())
    }
  })
}

/** Item keys that are due on or before `today`, most overdue / hardest first. */
export async function dueItems(db, module, today, limit) {
  const rows = await db.all(
    `SELECT item_key FROM srs_cards WHERE module_type = ? AND due_date <= ?
     ORDER BY due_date ASC, ease_factor ASC LIMIT ?`,
    [module, today, limit])
  return rows.map(r => r.item_key)
}

export async function stats(db, module, today) {
  const row = await db.get(
    `SELECT COUNT(*) AS learned, COALESCE(SUM(CASE WHEN due_date <= ? THEN 1 ELSE 0 END), 0) AS due
     FROM srs_cards WHERE module_type = ?`,
    [today, module])
  return { due: row.due, learned: row.learned }
}
