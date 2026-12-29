/**
 * Hands a JSON file to the user: a browser download on the desktop, the share sheet in the phone app
 * (a WebView cannot download blob links). The Capacitor plugins are only loaded in the mobile build.
 */
export async function saveJsonFile(fileName, data) {
  const text = JSON.stringify(data, null, 2)
  if (import.meta.env.VITE_TARGET === 'mobile') {
    const { shareTextFile } = await import('../platform')
    await shareTextFile(fileName, text, fileName)
    return
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}
