import { readStored, writeStored } from '../utils/storage'

/** Phone app settings ("我的 → 设置"), stored with the other persistent state (Preferences on the device). */
export const SETTINGS_KEY = 'mobile.settings'

export const DEFAULT_SETTINGS = {
  reminders: { enabled: false, times: ['20:30'] },
  haptics: true,
  sounds: true,
  autoBackup: false,
  // Sync with the paired computer when the app opens (mobile/desktopSync/autoSync.js)
  autoSync: true,
}

export const MAX_REMINDER_TIMES = 2

export function loadSettings() {
  const stored = readStored(SETTINGS_KEY) ?? {}
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    reminders: { ...DEFAULT_SETTINGS.reminders, ...stored.reminders },
  }
}

export function saveSettings(settings) {
  writeStored(SETTINGS_KEY, settings)
}
