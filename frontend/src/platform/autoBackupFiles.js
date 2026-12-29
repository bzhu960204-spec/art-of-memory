import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { isNative } from './index'

/**
 * Writes a file to the public Documents/<dir> folder and deletes the given stale files there.
 * Android 11+ lets apps create files in Documents without a permission; Android 8–9 need the storage permission
 * (declared with maxSdkVersion 28 in AndroidManifest.xml) and Android 10 uses requestLegacyExternalStorage.
 */
export async function writeDocumentsFile(dir, fileName, text, staleOf) {
  if (!isNative()) throw new Error('浏览器预览中不能写入手机的文档目录')
  const permission = await Filesystem.checkPermissions().catch(() => ({ publicStorage: 'granted' }))
  if (permission.publicStorage !== 'granted' && (await Filesystem.requestPermissions()).publicStorage !== 'granted') {
    throw new Error('没有存储权限')
  }
  await Filesystem.writeFile({ path: `${dir}/${fileName}`, data: text, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true })
  const { files } = await Filesystem.readdir({ path: dir, directory: Directory.Documents })
  for (const stale of staleOf(files.map(f => f.name))) {
    await Filesystem.deleteFile({ path: `${dir}/${stale}`, directory: Directory.Documents }).catch(() => {})
  }
}
