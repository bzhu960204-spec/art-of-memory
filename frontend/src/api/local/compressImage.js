/**
 * Shrinks a picture before it is stored on the phone: longest side at most `maxSide` px, re-encoded as JPEG.
 * Camera photos of 3–10 MB become ~150–300 KB, which keeps the database and palace packages small.
 */
export async function compressImage(file, { maxSide = 1280, quality = 0.82 } = {}) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return canvas.toDataURL('image/jpeg', quality)
}
