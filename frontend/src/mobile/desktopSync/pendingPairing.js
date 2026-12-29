// A pairing link (aom-sync://pair?...) the app was opened with, handed from the shell to the sync page
let pending = null
const listeners = new Set()

export function setPendingPairing(url) {
  pending = url
  listeners.forEach(fn => fn(url))
}

/** Takes the pending link (once) and subscribes to later ones; returns an unsubscribe function. */
export function takePendingPairing(handler) {
  if (pending) {
    handler(pending)
    pending = null
  }
  const listener = (url) => {
    pending = null
    handler(url)
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}
