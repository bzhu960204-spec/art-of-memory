/**
 * Wraps a low-level driver (sql.js or Capacitor SQLite) into the database handle used by the local services:
 *   exec(sql)          run one or more statements without parameters
 *   all(sql, params)   rows as plain objects
 *   get(sql, params)   first row or undefined
 *   run(sql, params)   { changes, lastId }
 *   transaction(fn)    runs fn(tx) in BEGIN / COMMIT, rolled back when fn throws
 *
 * The connection is shared, so transactions are queued one after another. Inside fn, use `tx` (not the outer db):
 * calling tx.transaction(...) simply joins the running transaction, which lets services compose.
 */
export function createDatabase(driver) {
  const bindable = (params) => (params ?? []).map(v => {
    if (v === undefined) return null
    if (typeof v === 'boolean') return v ? 1 : 0
    return v
  })

  const ops = {
    exec: (sql) => driver.exec(sql),
    all: (sql, params) => driver.all(sql, bindable(params)),
    get: async (sql, params) => (await driver.all(sql, bindable(params)))[0],
    run: (sql, params) => driver.run(sql, bindable(params)),
  }

  let queue = Promise.resolve()

  return {
    ...ops,
    driver,
    transaction(fn) {
      const runTransaction = async () => {
        await driver.begin()
        const tx = { ...ops, transaction: (inner) => inner(tx) }
        try {
          const result = await fn(tx)
          await driver.commit()
          return result
        } catch (e) {
          await driver.rollback()
          throw e
        }
      }
      const result = queue.then(runTransaction, runTransaction)
      queue = result.catch(() => {})
      return result
    },
  }
}

// Android's system SQLite may allow only 999 bound parameters per statement (sql.js has no such limit)
export const MAX_PARAMS = 900

/** Splits `items` into chunks small enough for `paramsPerItem` parameters each. */
export function chunks(items, paramsPerItem = 1) {
  const size = Math.max(1, Math.floor(MAX_PARAMS / paramsPerItem))
  const result = []
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size))
  return result
}

/** Inserts rows in multi-row batches (one bridge call per batch on the device). */
export async function insertMany(db, table, columns, rows, { orIgnore = false } = {}) {
  const tuple = `(${columns.map(() => '?').join(', ')})`
  const verb = orIgnore ? 'INSERT OR IGNORE' : 'INSERT'
  for (const batch of chunks(rows, columns.length)) {
    await db.run(
      `${verb} INTO ${table} (${columns.join(', ')}) VALUES ${batch.map(() => tuple).join(', ')}`,
      batch.flat(),
    )
  }
}

export async function countRows(db, table) {
  return (await db.get(`SELECT COUNT(*) AS n FROM ${table}`)).n
}

export async function getMeta(db, key) {
  return (await db.get('SELECT value FROM app_meta WHERE key = ?', [key]))?.value ?? null
}

export async function setMeta(db, key, value) {
  await db.run('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, String(value)])
}
