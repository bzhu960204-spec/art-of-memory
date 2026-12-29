import { useEffect } from 'react'

/**
 * Training state and feedback shared by the pages and the app shell, free of Capacitor imports so desktop pages can
 * use it: on the desktop nothing listens and feedback is a no-op; the phone shell keeps the screen on while a session
 * is active, asks before leaving it, and installs haptics / sounds (docs/mobile-app-design.md §7).
 */
let activeSessions = 0
const listeners = new Set()

function changeActive(delta) {
  const before = activeSessions > 0
  activeSessions += delta
  if (before !== activeSessions > 0) listeners.forEach(fn => fn(activeSessions > 0))
}

export function isTrainingActive() {
  return activeSessions > 0
}

/** Calls `fn(active)` whenever a training session starts or the last one ends; returns an unsubscribe function. */
export function onTrainingActiveChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Marks a training session as running while `active` is true (e.g. memorizing or recalling). */
export function useTrainingGuard(active) {
  useEffect(() => {
    if (!active) return undefined
    changeActive(1)
    return () => changeActive(-1)
  }, [active])
}

const noop = () => {}
let feedbackImpl = { haptic: noop, tick: noop, timeUp: noop }

/** Installed by the phone shell; each call respects the user's feedback settings there. */
export function installFeedback(impl) {
  feedbackImpl = { ...feedbackImpl, ...impl }
}

export const feedback = {
  /** kind: 'tap' | 'success' | 'error' */
  haptic: (kind) => feedbackImpl.haptic(kind),
  /** A countdown's last seconds. */
  tick: (secondsLeft) => feedbackImpl.tick(secondsLeft),
  timeUp: () => feedbackImpl.timeUp(),
}
