import { useState, useRef, useEffect } from 'react'
import { api } from '../api'
import { useCountdown } from './useCountdown'
import { feedback, useTrainingGuard } from '../platform/session'

export const PHASES = { CONFIG: 'CONFIG', MEMORIZE: 'MEMORIZE', RECALL: 'RECALL', RESULTS: 'RESULTS' }
export const TRAIN_MODES = { PRACTICE: 'PRACTICE', COMPETITION: 'COMPETITION' }

/**
 * Shared CONFIG → MEMORIZE → RECALL → RESULTS flow of the memorize-then-recall trainers.
 *
 * - `start({ memorizeSeconds, recallSeconds, mode })` starts memorizing; when the time is up the session
 *   moves to RECALL on its own. `recallSeconds` is optional (no recall limit when omitted).
 * - When the recall limit expires `onRecallTimeout` is called; it should grade the answers and call `finish`.
 * - `finish({ accuracyRate, totalItems, score, ...details })` stores the result and saves the training record.
 */
export function useTrainingSession({ moduleType, onRecallTimeout }) {
  const [phase, setPhase] = useState(PHASES.CONFIG)
  const [result, setResult] = useState(null)
  const session = useRef({ mode: TRAIN_MODES.PRACTICE, recallSeconds: 0, memorizeStart: 0, memorizeMs: 0, recallStart: 0, finished: false })
  const onRecallTimeoutRef = useRef(onRecallTimeout)

  useEffect(() => {
    onRecallTimeoutRef.current = onRecallTimeout
  })

  const memorize = useCountdown(() => enterRecall())
  const recall = useCountdown(() => onRecallTimeoutRef.current?.())
  useTrainingGuard(phase === PHASES.MEMORIZE || phase === PHASES.RECALL)

  function start({ memorizeSeconds, recallSeconds = 0, mode = TRAIN_MODES.PRACTICE }) {
    session.current = { mode, recallSeconds, memorizeStart: Date.now(), memorizeMs: 0, recallStart: 0, finished: false }
    setResult(null)
    memorize.start(memorizeSeconds)
    setPhase(PHASES.MEMORIZE)
  }

  function enterRecall() {
    const s = session.current
    memorize.stop()
    s.memorizeMs = Date.now() - s.memorizeStart
    s.recallStart = Date.now()
    if (s.recallSeconds > 0) recall.start(s.recallSeconds)
    setPhase(PHASES.RECALL)
  }

  function finish({ accuracyRate, totalItems, score = null, ...details }) {
    const s = session.current
    // The recall timeout and a manual submit can race; only the first one counts
    if (s.finished) return
    s.finished = true
    recall.stop()

    const memorizeSeconds = Math.round(s.memorizeMs / 1000)
    const recallSeconds = Math.round((Date.now() - s.recallStart) / 1000)
    setResult({ ...details, accuracyRate, totalItems, score, mode: s.mode, memorizeSeconds, recallSeconds })
    setPhase(PHASES.RESULTS)
    feedback.haptic(accuracyRate >= 1 ? 'success' : 'tap')

    api.saveRecord({
      moduleType,
      mode: s.mode,
      durationSeconds: memorizeSeconds,
      accuracyRate,
      avgResponseMs: null,
      totalItems,
      score,
    }).catch(() => {})
  }

  function reset() {
    memorize.stop()
    recall.stop()
    setResult(null)
    setPhase(PHASES.CONFIG)
  }

  return {
    phase,
    result,
    mode: session.current.mode,
    memorizeRemaining: memorize.remaining,
    recallRemaining: recall.running ? recall.remaining : null,
    start,
    enterRecall,
    finish,
    reset,
  }
}
