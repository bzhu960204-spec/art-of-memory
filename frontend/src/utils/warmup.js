// Working-memory warm-ups (not competition events): N-back and Corsi block span.

export const NBACK_LETTERS = ['C', 'H', 'K', 'L', 'Q', 'R', 'S', 'T']
export const NBACK_GRID = 9
export const NBACK_MAX_LEVEL = 9
// Brain Workshop style thresholds: move up at 80%, down below 50%
const LEVEL_UP = 0.8
const LEVEL_DOWN = 0.5

/** Trials in one N-back block (20 + N, so every block has 20 scored trials). */
export function nbackTrialCount(n) {
  return 20 + n
}

function pickOther(count, avoid, rng) {
  const value = Math.floor(rng() * (count - 1))
  return value >= avoid ? value + 1 : value
}

function pickChannel(previous, count, matchRate, rng) {
  if (previous == null) return Math.floor(rng() * count)
  return rng() < matchRate ? previous : pickOther(count, previous, rng)
}

/**
 * Stimuli of one block: `{ position: 0-8, letter: index into NBACK_LETTERS | null }`.
 * Each channel matches the item n back with probability `matchRate` (decided separately per channel).
 */
export function makeNbackSequence(n, { dual = false, rng = Math.random, length = nbackTrialCount(n), matchRate = 0.3 } = {}) {
  const sequence = []
  for (let i = 0; i < length; i++) {
    const back = i >= n ? sequence[i - n] : null
    sequence.push({
      position: pickChannel(back?.position, NBACK_GRID, matchRate, rng),
      letter: dual ? pickChannel(back?.letter, NBACK_LETTERS.length, matchRate, rng) : null,
    })
  }
  return sequence
}

export function nbackChannels(dual) {
  return dual ? ['position', 'letter'] : ['position']
}

/**
 * Scores a block; `responses[i]` holds `{ position, letter }` booleans (pressed "same as n back").
 * Per channel the score is hits / (hits + misses + false alarms); the block score is the lowest channel score.
 * `accuracy` counts every correct decision (hit or correct rejection) over all trials and channels.
 */
export function scoreNback(sequence, responses, n, { dual = false } = {}) {
  const channels = {}
  let correct = 0
  let decisions = 0
  for (const channel of nbackChannels(dual)) {
    const c = { hits: 0, misses: 0, falseAlarms: 0, correctRejections: 0 }
    sequence.forEach((item, i) => {
      const target = i >= n && item[channel] === sequence[i - n][channel]
      const pressed = Boolean(responses[i]?.[channel])
      if (target && pressed) c.hits++
      else if (target) c.misses++
      else if (pressed) c.falseAlarms++
      else c.correctRejections++
    })
    const counted = c.hits + c.misses + c.falseAlarms
    c.score = counted === 0 ? 1 : c.hits / counted
    channels[channel] = c
    correct += c.hits + c.correctRejections
    decisions += sequence.length
  }
  return {
    channels,
    score: Math.min(...Object.values(channels).map(c => c.score)),
    accuracy: decisions > 0 ? correct / decisions : 0,
  }
}

/** Adaptive level for the next block. */
export function nextNbackLevel(n, score) {
  if (score >= LEVEL_UP) return Math.min(NBACK_MAX_LEVEL, n + 1)
  if (score < LEVEL_DOWN) return Math.max(1, n - 1)
  return n
}

/** Corsi board: 9 blocks at fixed, irregular positions (percent of the board). */
export const CORSI_BLOCKS = [
  { x: 8, y: 12 }, { x: 42, y: 6 }, { x: 76, y: 16 },
  { x: 24, y: 38 }, { x: 60, y: 34 }, { x: 84, y: 52 },
  { x: 10, y: 70 }, { x: 46, y: 64 }, { x: 72, y: 82 },
]
export const CORSI_MIN_SPAN = 2
export const CORSI_MAX_SPAN = CORSI_BLOCKS.length

/** `span` different blocks in random order. */
export function makeCorsiSequence(span, rng = Math.random) {
  const blocks = [...CORSI_BLOCKS.keys()]
  for (let i = blocks.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
  }
  return blocks.slice(0, span)
}

/** Whether the tapped blocks reproduce the sequence (in reverse order for backward span). */
export function checkCorsi(sequence, taps, backward = false) {
  const expected = backward ? [...sequence].reverse() : sequence
  return taps.length === expected.length && taps.every((b, i) => b === expected[i])
}

/** One-up one-down staircase: a correct trial lengthens the next sequence, a wrong one shortens it. */
export function nextCorsiSpan(span, correct) {
  return correct ? Math.min(CORSI_MAX_SPAN, span + 1) : Math.max(CORSI_MIN_SPAN, span - 1)
}

/** Longest span reproduced correctly (0 when none). */
export function longestSpan(history) {
  return history.reduce((best, t) => (t.correct && t.span > best ? t.span : best), 0)
}
