// A backup file opened from another app ("用闪电记忆打开"), handed from the shell to the import page
let pending = null
const listeners = new Set()

export function setPendingImport(file) {
  pending = file
  listeners.forEach(fn => fn(file))
}

/** Takes the pending file (once) and subscribes to later ones; returns an unsubscribe function. */
export function takePendingImport(handler) {
  if (pending) {
    handler(pending)
    pending = null
  }
  const listener = (file) => {
    pending = null
    handler(file)
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}
