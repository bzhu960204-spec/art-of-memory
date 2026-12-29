// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import * as palaces from './services/palaces'

// Ported from backend MemoryPalaceControllerTest
let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

const createPalace = async (name) => (await palaces.create(db, { name })).id
const putLoci = async (id, items) => (await palaces.replaceLoci(db, id, items)).loci

describe('memory palaces', () => {
  it('reordering keeps locus statistics and drops removed loci', async () => {
    const id = await createPalace('家')
    const [door, shoes, sofa] = (await putLoci(id, [{ name: '门口' }, { name: ' 鞋柜 ' }, { name: '沙发' }])).map(l => l.id)
    await palaces.recordUsage(db, id, { used: [door, shoes], wrong: [shoes] })

    // Move the shoe cabinet first, drop the sofa, add a new locus
    await putLoci(id, [{ id: shoes, name: '鞋柜' }, { id: door, name: '大门' }, { name: '餐桌', note: ' ' }])

    const loci = (await palaces.get(db, id)).loci
    expect(loci.map(l => [l.name, l.position, l.useCount, l.errorCount, l.note])).toEqual([
      ['鞋柜', 0, 1, 1, null], ['大门', 1, 1, 0, null], ['餐桌', 2, 0, 0, null],
    ])
    expect(await db.get('SELECT id FROM palace_loci WHERE id = ?', [sofa])).toBeUndefined()
    expect((await palaces.list(db))[0]).toEqual(expect.objectContaining({ name: '家', lociCount: 3 }))

    await palaces.resetStats(db, id)
    expect((await palaces.get(db, id)).loci[0]).toEqual(expect.objectContaining({ useCount: 0, errorCount: 0 }))
  })

  it('loci of another palace are neither moved nor counted', async () => {
    const home = await createPalace('家')
    const office = await createPalace('办公室')
    const [desk] = (await putLoci(office, [{ name: '工位' }])).map(l => l.id)

    // An id from another palace is treated as a new locus of this palace
    await putLoci(home, [{ id: desk, name: '门口' }])
    await palaces.recordUsage(db, home, { used: [desk], wrong: [desk] })

    expect((await palaces.get(db, office)).loci[0]).toEqual(expect.objectContaining({ name: '工位', errorCount: 0 }))
    expect((await palaces.get(db, home)).loci).toHaveLength(1)
  })

  it('deleting a palace deletes its loci', async () => {
    const id = await createPalace('家')
    await putLoci(id, [{ name: '门口' }])

    await palaces.remove(db, id)

    expect(await countRows(db, 'palace_loci')).toBe(0)
    await expect(palaces.get(db, id)).rejects.toThrow('宫殿不存在')
  })

  it('rejects blank names and pictures (pictures arrive with M5)', async () => {
    await expect(palaces.create(db, { name: ' ' })).rejects.toThrow('不能为空')
    const id = await createPalace('家')
    await expect(putLoci(id, [{ name: '' }])).rejects.toThrow('不能为空')
    await expect(putLoci(id, [{ name: '门口', imageId: 999999 }])).rejects.toThrow('地点图片不存在')
  })

  it('new palaces get a stable uuid for backups', async () => {
    const id = await createPalace('家')
    expect((await db.get('SELECT uuid FROM memory_palaces WHERE id = ?', [id])).uuid).toMatch(/^[0-9a-f-]{36}$/)
  })
})
