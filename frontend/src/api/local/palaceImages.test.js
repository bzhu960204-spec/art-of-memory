// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import * as backup from './services/backup'
import * as palaces from './services/palaces'
import * as palaceImages from './services/palaceImages'

// Shared with the backend's BackupControllerTest
const FIXTURES = new URL('../../../../backend/src/test/resources/backup/', import.meta.url)
const palacePack = readFileSync(fileURLToPath(new URL('palace-pack.json', FIXTURES)), 'utf8')
const expected = JSON.parse(readFileSync(fileURLToPath(new URL('expected-reports.json', FIXTURES)), 'utf8'))
const counts = (report) => Object.fromEntries(Object.entries(report.sections)
  .map(([key, c]) => [key, [c.added, c.updated, c.unchanged, c.skipped]]))

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
const openTestDb = async () => initDatabase(createDatabase(await createSqlJsDriver()))
let db
beforeEach(async () => {
  db = await openTestDb()
})

describe('palace pictures', () => {
  it('stores pictures as data URLs, attaches them to loci and detaches them when deleted', async () => {
    const image = await palaceImages.add(db, { title: ' 门口 ', originalName: 'door.jpg', dataUrl: PNG })
    expect(image).toEqual(expect.objectContaining({ title: '门口', originalName: 'door.jpg', contentType: 'image/png', fileSize: 16 }))
    expect(image.fileName).toMatch(/^[0-9a-f-]{36}\.png$/)
    expect((await palaceImages.list(db))[0].dataUrl).toBe(PNG)

    const { id } = await palaces.create(db, { name: '家' })
    const [door] = (await palaces.replaceLoci(db, id, [{ name: '门口', imageId: image.id }])).loci
    expect(door.imageId).toBe(image.id)

    await palaceImages.remove(db, image.id)
    expect((await palaces.get(db, id)).loci[0].imageId).toBeNull()
    await expect(palaceImages.add(db, { title: 'x', dataUrl: 'data:text/plain;base64,aGk=' })).rejects.toThrow('只能上传图片文件')
  })
})

describe('palace packages', () => {
  it('import the shared fixture with the same report as the backend: pictures with data are added', async () => {
    expect(counts(await backup.importBackup(db, palacePack))).toEqual(expected.palacePackFirst)

    const [palace] = await palaces.list(db)
    const route = (await palaces.get(db, palace.id)).loci
    const [picture] = await palaceImages.list(db)
    expect(route.map(l => `${l.name}:${l.imageId}`)).toEqual(['电梯:null', `鞋柜:${picture.id}`, '前台:null'])
    expect(picture).toEqual(expect.objectContaining({ fileName: '3f1c2a9e-1111-4c2b-9d7e-aaaaaaaaaaaa.png', title: '鞋柜照片' }))

    expect(counts(await backup.importBackup(db, palacePack))).toEqual(expected.palacePackAgain)
  })

  it('move palaces with their pictures to another phone', async () => {
    const image = await palaceImages.add(db, { title: '书桌', dataUrl: PNG })
    await palaceImages.add(db, { title: '没用到的图片', dataUrl: PNG })
    const { id } = await palaces.create(db, { name: '书房' })
    await palaces.replaceLoci(db, id, [{ name: '书桌', imageId: image.id }, { name: '台灯' }])

    const pack = await backup.exportPalacePack(db)
    expect(pack).toEqual(expect.objectContaining({ formatVersion: 2, kind: 'palace-pack', source: 'mobile' }))
    expect(pack.data.palaceImages.map(i => i.title)).toEqual(['书桌'])
    expect(pack.data.palaceImages[0].data).toBe(PNG)

    const other = await openTestDb()
    await backup.importBackup(other, JSON.stringify(pack))
    const [copy] = await palaces.list(other)
    const [picture] = await palaceImages.list(other)
    expect((await palaces.get(other, copy.id)).loci.map(l => [l.name, l.imageId])).toEqual([['书桌', picture.id], ['台灯', null]])
    expect(picture.fileName).toBe(image.fileName)
  })

  it('full backups carry picture names only, so loci keep pictures this phone already has', async () => {
    const image = await palaceImages.add(db, { title: '书桌', dataUrl: PNG })
    const { id } = await palaces.create(db, { name: '书房' })
    await palaces.replaceLoci(db, id, [{ name: '书桌', imageId: image.id }])

    const full = await backup.exportBackup(db)
    expect(full.data.palaceImages[0]).not.toHaveProperty('data')

    // Restoring the pre-import snapshot rebuilds the palace and keeps its picture
    await backup.importBackup(db, palacePack)
    const [snapshot] = await backup.listSnapshots(db)
    await backup.restoreSnapshot(db, snapshot.id)
    const restored = await palaces.list(db)
    expect(restored.map(p => p.name)).toEqual(['书房'])
    expect((await palaces.get(db, restored[0].id)).loci[0].imageId).toBe(image.id)
    expect(await countRows(db, 'memory_palaces')).toBe(1)
  })
})
