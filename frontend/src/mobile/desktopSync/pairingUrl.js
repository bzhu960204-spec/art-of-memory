/**
 * The desktop's pairing QR code (SyncPairingService on the backend, docs/mobile-app-design.md §4.7):
 * `aom-sync://pair?v=1&id=<desktop id>&name=<name>&hosts=<ip,ip>&port=<port>&code=<6 digits>`.
 * Returns { desktopId, desktopName, hosts, port, code }, or null when the text is not such a code.
 */
export function parsePairingUrl(text) {
  let url
  try {
    url = new URL(String(text ?? '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'aom-sync:' || url.host !== 'pair') return null
  const p = url.searchParams
  const code = p.get('code') ?? ''
  const port = Number(p.get('port'))
  const hosts = (p.get('hosts') ?? '').split(',').map(h => h.trim()).filter(Boolean)
  if (!/^\d{6}$/.test(code) || !Number.isInteger(port) || port < 1 || port > 65535 || hosts.length === 0) return null
  return { desktopId: p.get('id') || null, desktopName: p.get('name') || '电脑', hosts, port, code }
}

/** A typed-in computer address: "192.168.1.5" or "192.168.1.5:8080" (the default port). Returns { host, port } or null. */
export function parseAddress(text, defaultPort = 8080) {
  const match = /^\s*(?:https?:\/\/)?([\w.-]+)(?::(\d{1,5}))?\/?\s*$/.exec(String(text ?? ''))
  if (!match) return null
  const port = match[2] ? Number(match[2]) : defaultPort
  return port >= 1 && port <= 65535 ? { host: match[1], port } : null
}

/** The phone model from the WebView's user agent ("Pixel 8"), used as this phone's name on the computer. */
export function phoneName(userAgent = globalThis.navigator?.userAgent ?? '') {
  const model = /Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build\/|\))/i.exec(userAgent)?.[1]?.trim()
  return model && model !== 'K' ? model : 'Android 手机'
}
