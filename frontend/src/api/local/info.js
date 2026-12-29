import { getDb } from './db'
import { countRows } from './db/database'
import { schemaVersion } from './db/migrations'

/** Mobile-only diagnostics for the "我的 → 关于" section; not part of the shared api surface. */
export async function getDatabaseInfo() {
  const db = await getDb()
  return {
    schemaVersion: await schemaVersion(db),
    paoCodes: await countRows(db, 'pao_codes'),
    objectCodes: await countRows(db, 'object_codes'),
    words: await countRows(db, 'words'),
    trainRecords: await countRows(db, 'train_records'),
    knowledgeCards: await countRows(db, 'knowledge_cards'),
    historyEvents: await countRows(db, 'history_events'),
  }
}
