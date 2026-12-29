import { CapacitorHttp } from '@capacitor/core'
import { isNative } from '../../platform'

/** A failed request to the computer; `status` is 0 when it could not be reached at all. */
export class SyncHttpError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/**
 * Calls the desktop's sync API (`base` = "http://192.168.1.5:8080") and returns the `data` of its Result. On the phone
 * the request goes through Capacitor's native HTTP: the app page is served from https://localhost, which may not fetch
 * plain http addresses. The browser preview of the mobile build uses fetch.
 */
export async function syncRequest(base, path, { method = 'GET', token, body, timeout = 10_000 } = {}) {
  const url = `${base}${path}`
  const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-Sync-Token': token } : {}) }
  let status
  let result
  try {
    if (isNative()) {
      const response = await CapacitorHttp.request({
        url, method, headers, data: body, connectTimeout: Math.min(timeout, 10_000), readTimeout: timeout, responseType: 'json',
      })
      status = response.status
      result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data
    } else {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeout)
      try {
        const response = await fetch(url, {
          method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: controller.signal,
        })
        status = response.status
        result = await response.json()
      } finally {
        clearTimeout(timer)
      }
    }
  } catch {
    throw new SyncHttpError('连不上电脑', status ?? 0)
  }
  if (result?.code === 200) return result.data
  throw new SyncHttpError(result?.msg || `电脑返回错误（HTTP ${status}）`, status)
}
