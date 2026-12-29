// Event-based error notification, shared by the remote (desktop) and local (mobile) api implementations
const errorListeners = new Set()

export function onApiError(listener) {
  errorListeners.add(listener)
  return () => errorListeners.delete(listener)
}

export function notifyError(msg) {
  errorListeners.forEach(fn => fn(msg))
}
