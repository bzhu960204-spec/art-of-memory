import { haptic } from './index'
import { installFeedback } from './session'

/**
 * Phone feedback behind platform/session.js `feedback`: vibration through Haptics and short beeps through Web Audio
 * (no audio files needed). `getSettings()` is read on every call so changes apply immediately.
 */
let audio = null

function beep(frequency, durationMs, delayMs = 0) {
  try {
    audio ??= new AudioContext()
    const start = audio.currentTime + delayMs / 1000
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(0.15, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000)
    osc.connect(gain).connect(audio.destination)
    osc.start(start)
    osc.stop(start + durationMs / 1000)
  } catch {
    // No audio output available
  }
}

export function installPhoneFeedback(getSettings) {
  installFeedback({
    haptic: (kind) => {
      if (getSettings().haptics) haptic(kind)
    },
    tick: (secondsLeft) => {
      if (getSettings().sounds) beep(secondsLeft <= 3 ? 1046 : 880, 80)
    },
    timeUp: () => {
      const { sounds, haptics } = getSettings()
      if (sounds) {
        beep(660, 150)
        beep(660, 150, 200)
      }
      if (haptics) haptic('error')
    },
  })
}
