import { Capacitor } from '@capacitor/core'
import { createDatabase } from './database'
import { migrate } from './migrations'
import { seedDatabase } from '../seed'

/** Migrates and seeds a freshly opened database. */
export async function initDatabase(db) {
  await migrate(db)
  await seedDatabase(db)
  return db
}

async function openDriver() {
  if (Capacitor.isNativePlatform()) {
    const { createCapacitorDriver } = await import('./capacitorDriver')
    return createCapacitorDriver()
  }
  // Browser preview of the mobile build (`npm run dev:mobile`): sql.js persisted in IndexedDB
  const [{ createSqlJsDriver }, { default: wasmUrl }, persistence] = await Promise.all([
    import('./sqljsDriver'),
    import('sql.js/dist/sql-wasm.wasm?url'),
    import('./webPersistence'),
  ])
  return createSqlJsDriver({
    data: await persistence.loadBytes(),
    locateFile: () => wasmUrl,
    onChange: persistence.saveSoon,
  })
}

let dbPromise = null

/** The app's database, opened, migrated and seeded on first use. */
export function getDb() {
  if (!dbPromise) {
    dbPromise = openDriver()
      .then(driver => initDatabase(createDatabase(driver)))
      .catch(e => {
        dbPromise = null
        throw e
      })
  }
  return dbPromise
}
