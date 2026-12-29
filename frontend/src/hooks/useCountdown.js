import { useState, useEffect, useRef, useCallback } from 'react'
import { feedback } from '../platform/session'

const TICK_FROM_SECONDS = 10

/**
 * Second-based countdown. `onExpire` is called once when the countdown reaches 0
 * (always with the latest closure), but not when it is stopped manually.
 * The last seconds tick and expiry are announced through `feedback` (sounds in the phone app, nothing on the desktop).
 */
export function useCountdown(onExpire) {
  const [remaining, setRemaining] = useState(0)
  const [running, setRunning] = useState(false)
  const onExpireRef = useRef(onExpire)

  useEffect(() => {
    onExpireRef.current = onExpire
  })

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setRemaining(r => Math.max(0, r - 1)), 1000)
    return () => clearInterval(id)
  }, [running])

  useEffect(() => {
    if (running && remaining > 0 && remaining <= TICK_FROM_SECONDS) feedback.tick(remaining)
  }, [running, remaining])

  useEffect(() => {
    if (running && remaining === 0) {
      setRunning(false)
      feedback.timeUp()
      onExpireRef.current?.()
    }
  }, [running, remaining])

  const start = useCallback((seconds) => {
    setRemaining(seconds)
    setRunning(true)
  }, [])

  const stop = useCallback(() => setRunning(false), [])

  return { remaining, running, start, stop }
}
