import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Encoding, Filesystem } from '@capacitor/filesystem'
import { isNative } from './index'

/**
 * "用闪电记忆打开": backup files opened from other apps (WeChat, file managers) arrive as ACTION_VIEW intents with a
 * content:// URL (intent filters in android/app/src/main/AndroidManifest.xml). The text is read through Capacitor's
 * local server, which serves content:// URLs, falling back to the Filesystem plugin.
 */
async function readText(url) {
  try {
    const response = await fetch(Capacitor.convertFileSrc(url))
    if (response.ok) return await response.text()
  } catch {
    // Fall through to the Filesystem plugin
  }
  return (await Filesystem.readFile({ path: url, encoding: Encoding.UTF8 })).data
}

const fileName = (url) => decodeURIComponent(url.split('/').pop() || '备份文件')

/** Calls `handler({ name, text })` for a file the app was launched with or that is opened while it runs. */
export function onOpenedFile(handler, onError) {
  if (!isNative()) return () => {}
  const open = (url) => {
    if (!url || !/^(content|file):/.test(url)) return
    readText(url).then(text => handler({ name: fileName(url), text })).catch(e => onError?.(e))
  }
  App.getLaunchUrl().then(launch => open(launch?.url)).catch(() => {})
  const registration = App.addListener('appUrlOpen', (event) => open(event.url))
  return () => {
    registration.then(r => r.remove())
  }
}

/** Calls `handler()` whenever the app goes to the background; returns an unsubscribe function. */
export function onAppPause(handler) {
  if (!isNative()) return () => {}
  const registration = App.addListener('pause', handler)
  return () => {
    registration.then(r => r.remove())
  }
}

/** Calls `handler()` whenever the app comes back to the foreground; returns an unsubscribe function. */
export function onAppResume(handler) {
  if (!isNative()) return () => {}
  const registration = App.addListener('resume', handler)
  return () => {
    registration.then(r => r.remove())
  }
}

/**
 * The desktop's pairing QR code scanned with the camera or a chat app opens the app with its aom-sync://pair?... link
 * (intent filter in AndroidManifest.xml); calls `handler(url)` for it. Returns an unsubscribe function.
 */
export function onPairingLink(handler) {
  if (!isNative()) return () => {}
  const open = (url) => {
    if (url && url.startsWith('aom-sync://')) handler(url)
  }
  App.getLaunchUrl().then(launch => open(launch?.url)).catch(() => {})
  const registration = App.addListener('appUrlOpen', (event) => open(event.url))
  return () => {
    registration.then(r => r.remove())
  }
}
