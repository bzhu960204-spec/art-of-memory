/**
 * Schema migrations, applied in order and recorded in schema_migrations. Never edit a released migration: add a new one.
 * Tables and columns mirror the backend JPA entities (com.memory.entity) so backups map one-to-one.
 */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'initial',
    sql: `
      CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT
      );
      CREATE TABLE pao_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        number_string TEXT NOT NULL UNIQUE,
        person TEXT NOT NULL,
        action TEXT NOT NULL,
        object TEXT NOT NULL
      );
      CREATE TABLE object_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        number_string TEXT NOT NULL UNIQUE,
        object_name TEXT NOT NULL,
        hint TEXT,
        weight INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE card_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_key TEXT NOT NULL UNIQUE,
        image_name TEXT NOT NULL,
        hint TEXT,
        weight INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        word TEXT NOT NULL UNIQUE,
        category TEXT
      );
      CREATE TABLE srs_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        module_type TEXT NOT NULL,
        item_key TEXT NOT NULL,
        ease_factor REAL NOT NULL DEFAULT 2.5,
        interval_days INTEGER NOT NULL DEFAULT 0,
        repetitions INTEGER NOT NULL DEFAULT 0,
        due_date TEXT NOT NULL,
        last_reviewed TEXT,
        created_time TEXT,
        known_before INTEGER,
        UNIQUE (module_type, item_key)
      );
      CREATE INDEX idx_srs_cards_due ON srs_cards (module_type, due_date);
      CREATE TABLE wrong_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        module_type TEXT NOT NULL,
        item_content TEXT NOT NULL,
        error_count INTEGER DEFAULT 1,
        last_failed_time TEXT,
        UNIQUE (module_type, item_content)
      );
      CREATE TABLE train_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        module_type TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL,
        accuracy_rate REAL NOT NULL,
        avg_response_ms INTEGER,
        total_items INTEGER NOT NULL,
        train_mode TEXT,
        score INTEGER,
        created_time TEXT
      );
      CREATE INDEX idx_train_records_module_time ON train_records (module_type, created_time);
    `,
  },
  {
    version: 2,
    name: 'backup-sections',
    // Everything a desktop backup carries, so M1 can import it before the modules using it are ported
    sql: `
      CREATE TABLE knowledge_decks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT,
        topic TEXT,
        created_time TEXT
      );
      CREATE TABLE knowledge_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        deck_id INTEGER NOT NULL,
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        note TEXT,
        suspended INTEGER NOT NULL DEFAULT 0,
        created_time TEXT
      );
      CREATE INDEX idx_knowledge_cards_deck ON knowledge_cards (deck_id);
      CREATE TABLE history_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wikidata_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT,
        event_year INTEGER NOT NULL,
        event_month INTEGER,
        event_day INTEGER,
        importance INTEGER NOT NULL,
        category TEXT NOT NULL,
        topics TEXT,
        source TEXT NOT NULL,
        parent_wikidata_id TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        updated_time TEXT
      );
      CREATE INDEX idx_history_status_importance ON history_events (status, importance);
      CREATE TABLE memory_palaces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        note TEXT,
        created_time TEXT
      );
      CREATE TABLE palace_loci (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        palace_id INTEGER NOT NULL,
        position INTEGER NOT NULL,
        name TEXT NOT NULL,
        note TEXT,
        image_id INTEGER,
        use_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_palace_loci_palace ON palace_loci (palace_id, position);
      CREATE TABLE achievements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        achievement_key TEXT NOT NULL UNIQUE,
        unlocked_time TEXT,
        progress INTEGER DEFAULT 0,
        target INTEGER
      );
      CREATE TABLE streak_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        last_train_date TEXT,
        current_streak INTEGER DEFAULT 0,
        longest_streak INTEGER DEFAULT 0
      );
      CREATE TABLE daily_challenges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        challenge_date TEXT NOT NULL UNIQUE,
        module_type TEXT NOT NULL,
        seed INTEGER NOT NULL,
        best_accuracy REAL,
        best_time_seconds INTEGER,
        attempts INTEGER DEFAULT 0
      );
      CREATE TABLE backup_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_time TEXT NOT NULL,
        reason TEXT NOT NULL,
        content TEXT NOT NULL
      );
    `,
  },
  {
    version: 3,
    name: 'palace-images',
    // Pictures of loci; on the phone the (compressed) image itself is stored as a data URL in `data`
    sql: `
      CREATE TABLE palace_images (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL UNIQUE,
        original_name TEXT NOT NULL,
        content_type TEXT,
        file_size INTEGER,
        created_time TEXT,
        data TEXT NOT NULL
      );
    `,
  },
  {
    version: 4,
    name: 'sync-fields',
    // Fields for syncing with the computer (services/syncFields.js): last edit times (taken as the creation time for
    // existing rows; codes never edited stay null), a stable uuid per card and the record of deleted items
    sql: `
      ALTER TABLE pao_codes ADD COLUMN updated_time TEXT;
      ALTER TABLE object_codes ADD COLUMN updated_time TEXT;
      ALTER TABLE card_codes ADD COLUMN updated_time TEXT;
      ALTER TABLE knowledge_decks ADD COLUMN updated_time TEXT;
      ALTER TABLE knowledge_cards ADD COLUMN updated_time TEXT;
      ALTER TABLE knowledge_cards ADD COLUMN uuid TEXT;
      ALTER TABLE memory_palaces ADD COLUMN updated_time TEXT;
      UPDATE knowledge_decks SET updated_time = substr(created_time, 1, 19);
      UPDATE knowledge_cards SET updated_time = substr(created_time, 1, 19);
      UPDATE memory_palaces SET updated_time = substr(created_time, 1, 19);
      CREATE TABLE sync_tombstones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL,
        sync_key TEXT NOT NULL,
        deleted_time TEXT NOT NULL,
        UNIQUE (entity_type, sync_key)
      );
    `,
    async run(tx) {
      for (const { id } of await tx.all('SELECT id FROM knowledge_cards WHERE uuid IS NULL')) {
        await tx.run('UPDATE knowledge_cards SET uuid = ? WHERE id = ?', [crypto.randomUUID(), id])
      }
      await tx.exec('CREATE UNIQUE INDEX idx_knowledge_cards_uuid ON knowledge_cards (uuid)')
    },
  },
]

export async function migrate(db, migrations = MIGRATIONS) {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_time TEXT NOT NULL
  )`)
  const applied = new Set((await db.all('SELECT version FROM schema_migrations')).map(r => r.version))
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue
    await db.transaction(async tx => {
      await tx.exec(migration.sql)
      // Steps SQL alone cannot do, e.g. a new random id per row
      if (migration.run) await migration.run(tx)
      await tx.run('INSERT INTO schema_migrations (version, name, applied_time) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()])
    })
  }
}

export async function schemaVersion(db) {
  return (await db.get('SELECT MAX(version) AS v FROM schema_migrations'))?.v ?? 0
}
