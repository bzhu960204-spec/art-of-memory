import initSqlJs from 'sql.js'

/**
 * sql.js (SQLite compiled to WebAssembly) driver, used by unit tests and by the browser preview of the mobile build.
 * `onChange(exportBytes)` is called after every committed write so the caller can persist the database file.
 */
export async function createSqlJsDriver({ data, locateFile, onChange } = {}) {
  const SQL = await initSqlJs(locateFile ? { locateFile } : undefined)
  const db = new SQL.Database(data ?? undefined)
  let inTransaction = false
  // db.export() must not run inside an open transaction, so only report changes outside of one
  const changed = () => {
    if (!inTransaction) onChange?.(() => db.export())
  }

  return {
    async exec(sql) {
      db.exec(sql)
      changed()
    },
    async all(sql, params) {
      const statement = db.prepare(sql)
      try {
        statement.bind(params)
        const rows = []
        while (statement.step()) rows.push(statement.getAsObject())
        return rows
      } finally {
        statement.free()
      }
    },
    async run(sql, params) {
      db.run(sql, params)
      const changes = db.getRowsModified()
      const lastId = db.exec('SELECT last_insert_rowid()')[0].values[0][0]
      changed()
      return { changes, lastId }
    },
    async begin() {
      db.exec('BEGIN')
      inTransaction = true
    },
    async commit() {
      db.exec('COMMIT')
      inTransaction = false
      changed()
    },
    async rollback() {
      db.exec('ROLLBACK')
      inTransaction = false
    },
    close: () => db.close(),
  }
}
