const HELLO_TIMEOUT = 2500
const SCAN_TIMEOUT = 900
const SCAN_PARALLEL = 48

/** Whether the computer at `host` answers as the desktop app (and as the paired one, when `desktopId` is given). */
async function hello(request, host, port, desktopId, timeout) {
  try {
    const answer = await request(`http://${host}:${port}`, '/api/sync/hello', { timeout })
    if (answer?.app !== 'art-of-memory' || (desktopId && answer.desktopId !== desktopId)) return null
    return { host, hello: answer }
  } catch {
    return null
  }
}

/** The first of the hosts to answer, or null; all are asked at once. */
async function firstAnswer(request, hosts, port, desktopId, timeout) {
  const answers = hosts.map(host => hello(request, host, port, desktopId, timeout))
  return new Promise(resolve => {
    let pending = answers.length
    if (pending === 0) resolve(null)
    answers.forEach(p => p.then(found => {
      pending--
      if (found) resolve(found)
      else if (pending === 0) resolve(null)
    }))
  })
}

const subnetOf = (host) => (/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(host)?.[1] ?? null)
/** Reaches the computer through the USB cable, mapped there with `adb reverse` (backend UsbBridgeService). */
export const USB_HOST = '127.0.0.1'

/**
 * Finds the paired computer: through the USB cable, the address that worked last time and the addresses from pairing
 * (all at once), then every address of those /24 subnets (the computer got a new address from the router). Returns
 * { host, hello } or null.
 */
export async function findDesktop(pairing, { request, scan = true } = {}) {
  const known = [...new Set([pairing.lastHost, ...(pairing.hosts ?? []), USB_HOST].filter(Boolean))]
  const direct = await firstAnswer(request, known, pairing.port, pairing.desktopId, HELLO_TIMEOUT)
  if (direct || !scan) return direct
  const subnets = [...new Set(known.filter(h => h !== USB_HOST).map(subnetOf).filter(Boolean))]
  const candidates = subnets.flatMap(net => Array.from({ length: 254 }, (_, i) => `${net}.${i + 1}`))
    .filter(host => !known.includes(host))
  for (let i = 0; i < candidates.length; i += SCAN_PARALLEL) {
    const found = await firstAnswer(request, candidates.slice(i, i + SCAN_PARALLEL), pairing.port, pairing.desktopId, SCAN_TIMEOUT)
    if (found) return found
  }
  return null
}
