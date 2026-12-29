import paoCodes from './pao-codes.json'
import objectCodes from './object-codes.json'
import words from './words.json'
import { countRows, getMeta, insertMany, setMeta } from '../db/database'
import { seedCardCodes } from '../services/codes'

// Bump when words.json changes so existing installs pick up new words (user words are never removed)
const WORDS_SEED = `words-v1-${words.length}`

/**
 * Fills empty code tables with the default codes (like the backend data.sql, existing data is never overwritten),
 * adds missing card codes from the object codes (like CardCodeSeeder) and keeps the word bank complete (like WordSeeder).
 */
export async function seedDatabase(db) {
  await db.transaction(async tx => {
    if (await countRows(tx, 'pao_codes') === 0) {
      await insertMany(tx, 'pao_codes', ['number_string', 'person', 'action', 'object'],
        paoCodes.map(c => [c.numberString, c.person, c.action, c.object]))
    }
    if (await countRows(tx, 'object_codes') === 0) {
      await insertMany(tx, 'object_codes', ['number_string', 'object_name', 'hint', 'weight'],
        objectCodes.map(c => [c.numberString, c.objectName, c.hint, c.weight]))
    }
    await seedCardCodes(tx)
    if (await getMeta(tx, 'seed.words') !== WORDS_SEED) {
      await tx.exec('CREATE TEMP TABLE seed_words (word TEXT PRIMARY KEY, category TEXT)')
      await insertMany(tx, 'seed_words', ['word', 'category'], words)
      await tx.exec(`
        INSERT OR IGNORE INTO words (word, category) SELECT word, category FROM seed_words;
        UPDATE words SET category = (SELECT s.category FROM seed_words s WHERE s.word = words.word)
          WHERE category IS NULL;
        DROP TABLE seed_words;
      `)
      await setMeta(tx, 'seed.words', WORDS_SEED)
    }
  })
}
