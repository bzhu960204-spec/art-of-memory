import { Preferences } from '@capacitor/preferences'
import { setStorageBackend, STORAGE_PREFIX } from '../utils/storage'
import { isNative } from './index'

/**
 * Moves persistent settings to Capacitor Preferences (native SharedPreferences), which survives the system clearing
 * WebView storage. All values are read into memory once at startup so reads stay synchronous; writes go to both.
 * Settings already in localStorage (from earlier versions) are copied over the first time.
 */
export async function installPreferencesStorage() {
  if (!isNative()) return
  const cache = new Map()
  const { keys } = await Preferences.keys()
  for (const key of keys.filter(k => k.startsWith(STORAGE_PREFIX))) {
    cache.set(key, (await Preferences.get({ key })).value)
  }
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(STORAGE_PREFIX) && !cache.has(key)) {
      const value = localStorage.getItem(key)
      cache.set(key, value)
      await Preferences.set({ key, value })
    }
  }
  setStorageBackend({
    get: (key) => cache.get(key) ?? null,
    set: (key, value) => {
      cache.set(key, value)
      Preferences.set({ key, value }).catch(() => {})
    },
  })
}
