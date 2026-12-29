import { now } from '../time'

/**
 * Fields used to sync with the computer (same rules as the backend): `updated_time` is the last edit of a deck, card,
 * palace or code text, and sync_tombstones remember deleted decks, cards, palaces and pictures.
 */
export const TOMBSTONE = Object.freeze({ DECK: 'deck', CARD: 'card', PALACE: 'palace', IMAGE: 'image' })

/**
 * SET fragment for an UPDATE of `values` ({ column: value }) that also stamps `updated_time`, but only when a value
 * differs (SET expressions see the row's old values). Returns { sql, params } with the column assignments included.
 */
export function setWithStamp(values, stamp = now()) {
  const columns = Object.keys(values)
  const params = Object.values(values)
  return {
    sql: `${columns.map(c => `${c} = ?`).join(', ')}, updated_time = CASE WHEN ${columns.map(c => `${c} IS NOT ?`).join(' OR ')} THEN ? ELSE updated_time END`,
    params: [...params, ...params, stamp],
  }
}

export async function recordDeletion(tx, entityType, syncKey) {
  if (syncKey == null) return
  await tx.run(`INSERT INTO sync_tombstones (entity_type, sync_key, deleted_time) VALUES (?, ?, ?)
    ON CONFLICT (entity_type, sync_key) DO UPDATE SET deleted_time = excluded.deleted_time`, [entityType, syncKey, now()])
}
