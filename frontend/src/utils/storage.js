// Synchronous key/value store behind usePersistentState. localStorage by default; the phone app swaps in a
// Preferences-backed cache at startup (platform/storage.js), because the WebView's localStorage can be cleared.
export const STORAGE_PREFIX = 'aom:'

let backend = {
  get: (key) => localStorage.getItem(key),
  set: (key, value) => localStorage.setItem(key, value),
}

export function setStorageBackend(next) {
  backend = next
}

/** Stored JSON value of `key` (without prefix), or undefined when missing or unreadable. */
export function readStored(key) {
  try {
    const raw = backend.get(STORAGE_PREFIX + key)
    return raw == null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function writeStored(key, value) {
  try {
    backend.set(STORAGE_PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage full or unavailable: settings simply won't persist
  }
}
