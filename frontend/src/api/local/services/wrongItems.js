import { now } from '../time'

const failed = (item) => item.rating >= 2

/**
 * Ported from the backend WrongItemService: increments the error count of every item rated as rusty or unknown, and
 * decrements it (removing the item at 0) for items answered correctly every time in this review.
 */
export async function recordReview(db, module, items) {
  await db.transaction(async tx => {
    const failedKeys = new Set(items.filter(failed).map(i => i.numberString))
    const masteredKeys = new Set(items.map(i => i.numberString).filter(k => !failedKeys.has(k)))

    for (const key of masteredKeys) {
      await tx.run('DELETE FROM wrong_items WHERE module_type = ? AND item_content = ? AND error_count <= 1', [module, key])
      await tx.run('UPDATE wrong_items SET error_count = error_count - 1 WHERE module_type = ? AND item_content = ?',
        [module, key])
    }
    for (const item of items) {
      if (!failed(item)) continue
      await tx.run(
        `INSERT INTO wrong_items (module_type, item_content, error_count, last_failed_time) VALUES (?, ?, 1, ?)
         ON CONFLICT (module_type, item_content) DO UPDATE SET
           error_count = error_count + 1, last_failed_time = excluded.last_failed_time`,
        [module, item.numberString, now()])
    }
  })
}
