// Generates the mobile app's seed data (src/api/local/seed/*.json) from the backend's seed files, so both apps start
// with the same PAO codes, object codes and word bank. Run `npm run seed:mobile` after changing the backend seeds;
// scripts/gen-mobile-seed.test.js fails when the committed JSON is out of date.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FRONTEND = fileURLToPath(new URL('..', import.meta.url))
export const BACKEND_RESOURCES = path.join(FRONTEND, '../backend/src/main/resources')
export const SEED_DIR = path.join(FRONTEND, 'src/api/local/seed')

/** Rows of `INSERT INTO <table> ... SELECT ... FROM (VALUES (...), (...)) WHERE ...` in data.sql. */
export function parseInsertValues(sql, table) {
  const start = sql.indexOf(`INSERT INTO ${table} `)
  if (start < 0) throw new Error(`data.sql: no INSERT INTO ${table}`)
  const from = sql.indexOf('(VALUES', start) + '(VALUES'.length
  const to = sql.indexOf(') WHERE', from)
  const body = sql.slice(from, to)

  const rows = []
  let row = null
  let i = 0
  while (i < body.length) {
    const c = body[i]
    if (c === '-' && body[i + 1] === '-') {
      i = body.indexOf('\n', i) < 0 ? body.length : body.indexOf('\n', i)
    } else if (c === '(') {
      row = []
      i++
    } else if (c === ')') {
      rows.push(row)
      row = null
      i++
    } else if (c === "'" && row) {
      let value = ''
      i++
      while (i < body.length) {
        if (body[i] === "'" && body[i + 1] === "'") {
          value += "'"
          i += 2
        } else if (body[i] === "'") {
          i++
          break
        } else {
          value += body[i++]
        }
      }
      row.push(value)
    } else if (row && /[-\d]/.test(c)) {
      const number = /^-?\d+(\.\d+)?/.exec(body.slice(i))[0]
      row.push(Number(number))
      i += number.length
    } else if (row && body.startsWith('NULL', i)) {
      row.push(null)
      i += 4
    } else {
      i++
    }
  }
  return rows
}

/** Word → category in file order; a word listed twice keeps its first category (same as the backend WordSeeder). */
export function parseWordBank(text) {
  const words = new Map()
  let category = null
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      category = trimmed.slice(1, -1)
      continue
    }
    if (!category) throw new Error('words-zh.txt: words before the first [CATEGORY] header')
    for (const word of trimmed.split(/\s+/)) if (!words.has(word)) words.set(word, category)
  }
  return words
}

/** Seed file name → content. */
export function generateSeed(resources = BACKEND_RESOURCES) {
  const sql = readFileSync(path.join(resources, 'data.sql'), 'utf8')
  const bank = parseWordBank(readFileSync(path.join(resources, 'seed/words-zh.txt'), 'utf8'))

  // Same end state as the backend: data.sql words first (categorised from the bank when listed there), then the bank
  const words = new Map()
  for (const [word] of parseInsertValues(sql, 'words')) words.set(word, bank.get(word) ?? null)
  for (const [word, category] of bank) if (!words.has(word)) words.set(word, category)

  return {
    'pao-codes.json': parseInsertValues(sql, 'pao_codes')
      .map(([numberString, person, action, object]) => ({ numberString, person, action, object })),
    'object-codes.json': parseInsertValues(sql, 'object_codes')
      .map(([numberString, objectName, hint, weight]) => ({ numberString, objectName, hint, weight })),
    'words.json': [...words],
  }
}

/** One item per line keeps diffs of the generated files readable. */
export function serialize(items) {
  return `[\n${items.map(item => JSON.stringify(item)).join(',\n')}\n]\n`
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
if (invokedDirectly) {
  for (const [file, items] of Object.entries(generateSeed())) {
    writeFileSync(path.join(SEED_DIR, file), serialize(items), 'utf8')
    console.log(`${file}: ${items.length} items`)
  }
}
