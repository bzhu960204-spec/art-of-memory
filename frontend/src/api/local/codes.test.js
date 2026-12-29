// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import { seedDatabase } from './seed'
import { addDays } from './time'
import * as codes from './services/codes'
import * as srs from './services/srs'

// Ported from backend ObjectServiceTest and CardCodeServiceTest
const TODAY = '2026-10-31'
let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

const object = (n) => db.get('SELECT * FROM object_codes WHERE number_string = ?', [n])
const card = (k) => db.get('SELECT * FROM card_codes WHERE card_key = ?', [k])
const errorCount = async (module, key) =>
  (await db.get('SELECT error_count FROM wrong_items WHERE module_type = ? AND item_content = ?', [module, key]))?.error_count

describe('object codes', () => {
  it('clamps weights to 1..10, accumulates repeated updates and ignores unknown numbers', async () => {
    await codes.updateWeights(db, 'OBJECT', [{ numberString: '01', delta: 100 }, { numberString: '02', delta: -100 },
      { numberString: '11', delta: 2 }, { numberString: '11', delta: 3 }, { numberString: '99', delta: 0 }])

    expect([(await object('01')).weight, (await object('02')).weight, (await object('11')).weight]).toEqual([10, 1, 6])
    await expect(codes.updateWeights(db, 'OBJECT', [{ numberString: 'XX', delta: 3 }])).rejects.toThrow('权重更新格式错误')

    await codes.resetWeights(db, 'OBJECT')
    expect(await db.get('SELECT MAX(weight) AS w FROM object_codes')).toEqual({ w: 1 })
  })

  it('imports only existing codes, trims values and keeps the name when the new one is blank', async () => {
    const original = (await object('06')).object_name

    const message = await codes.importCodes(db, 'OBJECT', [
      { numberString: '05', objectName: '  手套 ', hint: ' 五指 ' },
      { numberString: '100', objectName: '不存在' },
      { numberString: '06', objectName: '  ' },
    ])

    expect(message).toBe('Imported 2 items')
    expect(await object('05')).toEqual(expect.objectContaining({ object_name: '手套', hint: '五指' }))
    expect((await object('06')).object_name).toBe(original)
    expect(await countRows(db, 'object_codes')).toBe(100)
  })

  it('updates trimmed values, keeps omitted fields and rejects unknown codes', async () => {
    const hint = (await object('10')).hint

    expect(await codes.update(db, 'OBJECT', '10', { objectName: '  棒球 ' }))
      .toEqual(expect.objectContaining({ numberString: '10', objectName: '棒球', hint }))
    await expect(codes.update(db, 'OBJECT', '1X', { objectName: 'x' })).rejects.toThrow('1X')
  })

  it('records rusty and unknown ratings as wrong items and lists codes by number', async () => {
    await codes.processReview(db, 'OBJECT', [{ numberString: '07', rating: 1 }, { numberString: '08', rating: 2 }, { numberString: '09', rating: 3 }], TODAY)
    await codes.processReview(db, 'OBJECT', [{ numberString: '08', rating: 3 }], TODAY)

    expect([await errorCount('OBJECT', '07'), await errorCount('OBJECT', '08'), await errorCount('OBJECT', '09')]).toEqual([undefined, 2, 1])
    const all = await codes.getAll(db, 'OBJECT')
    expect(all.map(c => c.numberString).slice(0, 3)).toEqual(['00', '01', '02'])
    expect(all[0]).toEqual({ id: expect.any(Number), numberString: '00', objectName: expect.any(String), hint: expect.any(String), weight: 1 })
  })
})

describe('card codes', () => {
  it('seeds all 52 cards in suit then rank order', async () => {
    const all = await codes.getAll(db, 'CARD_CODE')

    expect(all).toHaveLength(52)
    expect([all[0].cardKey, all[12].cardKey, all[13].cardKey, all[51].cardKey]).toEqual(['SA', 'SK', 'HA', 'DK'])
  })

  it('defaults number cards to the object code of their number', () => {
    const objects = new Map([['11', '筷子'], ['40', '司令']])

    expect(codes.defaultCardCode('SA', objects).image_name).toBe('筷子')
    expect(codes.defaultCardCode('D10', objects)).toEqual(expect.objectContaining({ image_name: '司令', hint: '♦10 → 40' }))
    expect(codes.defaultCardCode('H5', objects).image_name).toBe('25')
    expect(codes.defaultCardCode('CQ', objects).image_name).toBe('梅花王后')
  })

  it('seeding again keeps user changes and restores missing cards', async () => {
    await codes.update(db, 'CARD_CODE', 'SA', { imageName: '  火箭 ' })
    await db.run("DELETE FROM card_codes WHERE card_key = 'HK'")

    await seedDatabase(db)

    expect(await countRows(db, 'card_codes')).toBe(52)
    expect((await card('SA')).image_name).toBe('火箭')
    expect((await card('HK')).image_name).toBe('红桃国王')
  })

  it('imports only existing cards', async () => {
    const message = await codes.importCodes(db, 'CARD_CODE', [
      { cardKey: 'S2', imageName: ' 鹅 ', hint: '像 2' }, { cardKey: 'Z1', imageName: 'x' }, { cardKey: 'S3', imageName: ' ' },
    ])

    expect(message).toBe('Imported 2 items')
    expect(await card('S2')).toEqual(expect.objectContaining({ image_name: '鹅', hint: '像 2' }))
    expect((await card('S3')).image_name).not.toBe('')
  })

  it('missed cards become due for review and are listed as weak', async () => {
    await codes.processReview(db, 'CARD_CODE', [{ cardKey: 'D7', rating: 3, responseMs: 0 }, { cardKey: 'SA', rating: 1, responseMs: 800 }], TODAY)

    expect(await errorCount('CARD_CODE', 'D7')).toBe(1)
    expect(await errorCount('CARD_CODE', 'SA')).toBeUndefined()
    expect((await srs.dueItems(db, 'CARD_CODE', addDays(TODAY, 1), 10)).sort()).toEqual(['D7', 'SA'])
    expect(await srs.dueItems(db, 'CARD_CODE', TODAY, 10)).toEqual([])
    await expect(codes.processReview(db, 'CARD_CODE', [{ cardKey: 'X9', rating: 1 }], TODAY)).rejects.toThrow('X9')
  })
})
