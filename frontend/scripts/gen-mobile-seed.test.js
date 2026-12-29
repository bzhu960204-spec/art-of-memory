// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { generateSeed, parseInsertValues, serialize, SEED_DIR } from './gen-mobile-seed.mjs'

describe('mobile seed data', () => {
  it('is up to date with the backend seeds (run `npm run seed:mobile` after changing them)', () => {
    for (const [file, items] of Object.entries(generateSeed())) {
      expect(readFileSync(path.join(SEED_DIR, file), 'utf8').replace(/\r\n/g, '\n'), file).toBe(serialize(items))
    }
  })

  it('parses quoted values with escaped quotes, numbers and NULL', () => {
    const sql = "INSERT INTO t (a, b, c)\nSELECT C1, C2, C3 FROM (VALUES\n('it''s, ok', 3, NULL), -- note\n('x', -1, 'y')\n) WHERE 1 = 1;"

    expect(parseInsertValues(sql, 't')).toEqual([["it's, ok", 3, null], ['x', -1, 'y']])
  })
})
