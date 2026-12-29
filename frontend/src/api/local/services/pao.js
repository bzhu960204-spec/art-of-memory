import { shuffle } from '../../../utils/random'
import * as srs from './srs'
import * as wrongItems from './wrongItems'

const MODULE = 'PAO'

const toPaoCode = (row) => ({
  id: row.id,
  numberString: row.number_string,
  person: row.person,
  action: row.action,
  object: row.object,
})

export async function getRandomCards(db, limit) {
  return (await db.all('SELECT * FROM pao_codes ORDER BY RANDOM() LIMIT ?', [limit])).map(toPaoCode)
}

/** Cards due for spaced-repetition review first (shuffled), topped up with random cards. */
export async function getSessionCards(db, limit, today) {
  const dueKeys = await srs.dueItems(db, MODULE, today, limit)
  const due = dueKeys.length === 0 ? [] : await db.all(
    `SELECT * FROM pao_codes WHERE number_string IN (${dueKeys.map(() => '?').join(', ')})`, dueKeys)
  const session = shuffle(due.map(toPaoCode))

  const taken = new Set(dueKeys)
  for (const code of await getRandomCards(db, limit + dueKeys.length)) {
    if (session.length >= limit) break
    if (!taken.has(code.numberString)) {
      taken.add(code.numberString)
      session.push(code)
    }
  }
  return session
}

export async function processReview(db, items, today) {
  await db.transaction(async tx => {
    await wrongItems.recordReview(tx, MODULE, items)
    await srs.recordReview(tx, MODULE, items, today)
  })
}
