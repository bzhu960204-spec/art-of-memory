import { useState, useEffect } from 'react'
import { readStored, writeStored } from '../utils/storage'

/**
 * Like useState, but persisted under `key` (localStorage, or Preferences in the phone app; see utils/storage.js).
 * For object values, stored fields are merged over `initial` so newly added settings get their defaults.
 */
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => {
    const stored = readStored(key)
    if (stored === undefined) return initial
    const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v)
    return isPlainObject(initial) && isPlainObject(stored) ? { ...initial, ...stored } : stored
  })

  useEffect(() => {
    writeStored(key, value)
  }, [key, value])

  return [value, setValue]
}
