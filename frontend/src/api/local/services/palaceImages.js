import { now } from '../time'
import { ValidationError } from '../validation'
import { recordDeletion, TOMBSTONE } from './syncFields'

/**
 * Pictures of memory palace loci (backend PalaceService). On the phone the compressed picture is kept in the database
 * as a data URL, so it needs no file storage and travels inside palace packages (docs/mobile-app-design.md §6.6).
 * `fileName` is a stable name ("<uuid>.jpg") that identifies the same picture on both apps.
 */
export const MAX_DATA_URL_CHARS = 14 * 1024 * 1024
const DATA_URL = /^data:(image\/[\w.+-]+);base64,[A-Za-z0-9+/]+=*$/

export const imageView = (r) => ({
  id: r.id, title: r.title, fileName: r.file_name, originalName: r.original_name, contentType: r.content_type,
  fileSize: r.file_size, createdTime: r.created_time,
})

/** The gallery; `dataUrl` lets the pages show a picture without a server. */
export async function list(db) {
  return (await db.all('SELECT * FROM palace_images ORDER BY created_time, id'))
    .map(r => ({ ...imageView(r), dataUrl: r.data }))
}

/** Size in bytes of the image a base64 data URL holds. */
export function dataUrlBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
}

/** Stores a picture given as a data URL; `fileName` defaults to a new "<uuid>.<ext>". */
export async function add(db, { title, originalName, dataUrl, fileName, createdTime }) {
  const match = typeof dataUrl === 'string' && dataUrl.length <= MAX_DATA_URL_CHARS ? DATA_URL.exec(dataUrl) : null
  if (!match) throw new ValidationError('只能上传图片文件（最大 10MB）')
  const contentType = match[1]
  const name = fileName ?? `${crypto.randomUUID()}.${contentType === 'image/jpeg' ? 'jpg' : contentType.split('/')[1]}`
  const cleanTitle = String(title ?? '').trim() || originalName || '未命名'
  const { lastId } = await db.run(
    `INSERT INTO palace_images (title, file_name, original_name, content_type, file_size, created_time, data)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [cleanTitle.slice(0, 100), name, originalName || 'unknown', contentType, dataUrlBytes(dataUrl), createdTime ?? now(), dataUrl])
  return imageView(await db.get('SELECT * FROM palace_images WHERE id = ?', [lastId]))
}

/** Deletes the picture and takes it off the loci that used it. */
export async function remove(db, id) {
  const image = await db.get('SELECT id, file_name FROM palace_images WHERE id = ?', [Number(id)])
  if (!image) throw new ValidationError('图片不存在')
  await db.transaction(async tx => {
    await tx.run('UPDATE palace_loci SET image_id = NULL WHERE image_id = ?', [image.id])
    await recordDeletion(tx, TOMBSTONE.IMAGE, image.file_name)
    await tx.run('DELETE FROM palace_images WHERE id = ?', [image.id])
  })
  return '已删除'
}
