import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Share } from '@capacitor/share'
import { KeepAwake } from '@capacitor-community/keep-awake'

export { IS_MOBILE_BUILD, capabilities } from './target'

/**
 * Native device features for the mobile app. Every function is a safe no-op in a plain browser
 * (the browser preview of the mobile build), so callers never need to check the platform themselves.
 * System bar style and safe-area insets are configured in capacitor.config.json (SystemBars).
 */
export const isNative = () => Capacitor.isNativePlatform()

async function nativeOnly(action) {
  if (!isNative()) return
  try {
    await action()
  } catch (e) {
    console.warn('Native call failed', e)
  }
}

/** kind: 'tap' (light), 'success' or 'error'. */
export function haptic(kind = 'tap') {
  return nativeOnly(() => {
    if (kind === 'success') return Haptics.notification({ type: NotificationType.Success })
    if (kind === 'error') return Haptics.notification({ type: NotificationType.Error })
    return Haptics.impact({ style: ImpactStyle.Light })
  })
}

/** Keeps the screen on during training. */
export function keepAwake(on) {
  return nativeOnly(() => (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()))
}

/** Android hardware back button; returns an unsubscribe function. */
export function onBackButton(handler) {
  if (!isNative()) return () => {}
  const registration = App.addListener('backButton', handler)
  return () => {
    registration.then(r => r.remove())
  }
}

export function exitApp() {
  return nativeOnly(() => App.exitApp())
}

/**
 * Hands a text file to the user: the share sheet on the phone (save to files, send via chat or mail),
 * a download in the browser preview.
 */
export async function shareTextFile(fileName, text, title) {
  if (!isNative()) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: fileName })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return
  }
  const { uri } = await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
  await Share.share({ title, files: [uri], dialogTitle: title })
}
