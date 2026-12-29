import { now } from '../time'
import { ValidationError } from '../validation'
import { recordDeletion, setWithStamp, TOMBSTONE } from './syncFields'

/**
 * Memory palaces and their ordered loci, plus per-locus mistake statistics from trainings (backend
 * MemoryPalaceService). A locus may show a picture of the gallery (services/palaceImages.js).
 */
export const MAX_LOCI = 2000

const blankToNull = (s) => (s == null || String(s).trim() === '' ? null : String(s).trim())

const locusView = (r) => ({
  id: r.id, palaceId: r.palace_id, position: r.position, name: r.name, note: r.note, imageId: r.image_id,
  useCount: r.use_count, errorCount: r.error_count,
})

async function find(db, id) {
  const palace = await db.get('SELECT * FROM memory_palaces WHERE id = ?', [Number(id)])
  if (!palace) throw new ValidationError('宫殿不存在')
  return palace
}

async function detail(db, palace) {
  const loci = await db.all('SELECT * FROM palace_loci WHERE palace_id = ? ORDER BY position', [palace.id])
  return { id: palace.id, name: palace.name, note: palace.note, loci: loci.map(locusView) }
}

function fields(req) {
  const name = blankToNull(req?.name)
  if (!name) throw new ValidationError('宫殿名称不能为空')
  if (name.length > 100) throw new ValidationError('宫殿名称最多 100 个字')
  const note = blankToNull(req.note)
  if (note && note.length > 500) throw new ValidationError('备注最多 500 个字')
  return { name, note }
}

export async function list(db) {
  return (await db.all(`SELECT p.*, (SELECT COUNT(*) FROM palace_loci l WHERE l.palace_id = p.id) AS loci_count
    FROM memory_palaces p ORDER BY p.created_time, p.id`))
    .map(p => ({ id: p.id, name: p.name, note: p.note, lociCount: p.loci_count, createdTime: p.created_time }))
}

export async function get(db, id) {
  return detail(db, await find(db, id))
}

export async function create(db, req) {
  const { name, note } = fields(req)
  const stamp = now()
  const { lastId } = await db.run('INSERT INTO memory_palaces (uuid, name, note, created_time, updated_time) VALUES (?, ?, ?, ?, ?)',
    [crypto.randomUUID(), name, note, stamp, stamp])
  return get(db, lastId)
}

export async function update(db, id, req) {
  const { name, note } = fields(req)
  const palace = await find(db, id)
  const set = setWithStamp({ name, note })
  await db.run(`UPDATE memory_palaces SET ${set.sql} WHERE id = ?`, [...set.params, palace.id])
  return get(db, palace.id)
}

export async function remove(db, id) {
  const palace = await find(db, id)
  await db.transaction(async tx => {
    await tx.run('DELETE FROM palace_loci WHERE palace_id = ?', [palace.id])
    await recordDeletion(tx, TOMBSTONE.PALACE, palace.uuid)
    await tx.run('DELETE FROM memory_palaces WHERE id = ?', [palace.id])
  })
  return '已删除'
}

/**
 * Replaces the route with the given ordered list. Items whose id is an existing locus of this palace keep their
 * statistics; other items are created; loci missing from the list are deleted.
 */
export async function replaceLoci(db, id, items) {
  const palace = await find(db, id)
  if (!Array.isArray(items)) throw new ValidationError('地点列表格式错误')
  if (items.length > MAX_LOCI) throw new ValidationError(`每个宫殿最多 ${MAX_LOCI} 个地点`)
  for (const item of items) {
    const name = blankToNull(item?.name)
    if (!name || name.length > 100) throw new ValidationError('地点名称不能为空，最多 100 个字')
    if (item.note != null && String(item.note).length > 255) throw new ValidationError('地点备注最多 255 个字')
  }
  const imageIds = [...new Set(items.map(i => i.imageId).filter(id => id != null))]
  if (imageIds.length > 0) {
    const found = await db.all(`SELECT id FROM palace_images WHERE id IN (${imageIds.map(() => '?').join(', ')})`, imageIds)
    if (found.length !== imageIds.length) throw new ValidationError('地点图片不存在')
  }
  await db.transaction(async tx => {
    const existing = new Map((await tx.all('SELECT * FROM palace_loci WHERE palace_id = ?', [palace.id])).map(l => [l.id, l]))
    const kept = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const locus = item.id != null ? existing.get(item.id) : undefined
      if (locus) existing.delete(item.id)
      kept.push([locus ? locus.id : null, i, String(item.name).trim(), blankToNull(item.note), item.imageId ?? null])
    }
    for (const stale of existing.keys()) await tx.run('DELETE FROM palace_loci WHERE id = ?', [stale])
    for (const [locusId, position, name, note, imageId] of kept) {
      if (locusId == null) {
        await tx.run('INSERT INTO palace_loci (palace_id, position, name, note, image_id, use_count, error_count) VALUES (?, ?, ?, ?, ?, 0, 0)',
          [palace.id, position, name, note, imageId])
      } else {
        await tx.run('UPDATE palace_loci SET position = ?, name = ?, note = ?, image_id = ? WHERE id = ?', [position, name, note, imageId, locusId])
      }
    }
    // The loci are synced as part of the palace
    await tx.run('UPDATE memory_palaces SET updated_time = ? WHERE id = ?', [now(), palace.id])
  })
  return get(db, palace.id)
}

/** Counts one training on the used loci and one mistake on the wrong ones (wrong loci count as used). */
export async function recordUsage(db, id, { used, wrong } = {}) {
  if (!Array.isArray(used) || used.length > MAX_LOCI || (wrong != null && (!Array.isArray(wrong) || wrong.length > MAX_LOCI))) {
    throw new ValidationError('地点统计格式错误')
  }
  const palace = await find(db, id)
  const wrongIds = new Set(wrong ?? [])
  const usedIds = new Set([...used, ...wrongIds])
  await db.transaction(async tx => {
    for (const locus of await tx.all('SELECT id FROM palace_loci WHERE palace_id = ?', [palace.id])) {
      if (!usedIds.has(locus.id)) continue
      await tx.run('UPDATE palace_loci SET use_count = use_count + 1, error_count = error_count + ? WHERE id = ?',
        [wrongIds.has(locus.id) ? 1 : 0, locus.id])
    }
  })
  return '已记录'
}

export async function resetStats(db, id) {
  const palace = await find(db, id)
  await db.run('UPDATE palace_loci SET use_count = 0, error_count = 0 WHERE palace_id = ?', [palace.id])
  return '已重置'
}
