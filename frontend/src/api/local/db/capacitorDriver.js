import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'

const DATABASE = 'aom'

/** Native SQLite on the device via @capacitor-community/sqlite. Transactions are managed by createDatabase. */
export async function createCapacitorDriver() {
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  // After a WebView reload the native side may still hold the connection; reuse it instead of creating a duplicate
  const consistent = (await sqlite.checkConnectionsConsistency()).result
  const exists = (await sqlite.isConnection(DATABASE, false)).result
  const conn = consistent && exists
    ? await sqlite.retrieveConnection(DATABASE, false)
    : await sqlite.createConnection(DATABASE, false, 'no-encryption', 1, false)
  await conn.open()

  return {
    exec: (sql) => conn.execute(sql, false),
    all: async (sql, params) => (await conn.query(sql, params)).values ?? [],
    async run(sql, params) {
      const result = await conn.run(sql, params, false)
      return { changes: result.changes?.changes ?? 0, lastId: result.changes?.lastId }
    },
    begin: () => conn.beginTransaction(),
    commit: () => conn.commitTransaction(),
    rollback: () => conn.rollbackTransaction(),
    close: () => sqlite.closeConnection(DATABASE, false),
  }
}
