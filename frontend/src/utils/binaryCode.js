import { shuffle } from './random'

/** `value` as a binary string of `bits` digits, split into groups of 3 ("101 110"). */
export function binaryOf(value, bits) {
  const raw = value.toString(2).padStart(bits, '0')
  return raw.match(/.{1,3}/g).join(' ')
}

/** Answer for a value: one octal digit per group of 3 bits (6 bits → two digits, e.g. 46 → "56"). */
export function answerOf(value, bits) {
  return value.toString(8).padStart(bits / 3, '0')
}

/**
 * `count` values of `bits` bits. Every value appears equally often (all values are dealt before any repeats),
 * and the same value never shows twice in a row.
 */
export function makeQueue(count, bits, random = Math.random) {
  const size = 2 ** bits
  const queue = []
  while (queue.length < count) {
    let round = shuffle([...Array(size).keys()], random)
    if (round[0] === queue[queue.length - 1]) round = [...round.slice(1), round[0]]
    queue.push(...round)
  }
  return queue.slice(0, count)
}

/**
 * Summary of a session; `results` are `{ value, correct, responseMs }`.
 * `patterns` are per value: the ones with errors first, then the slowest (by average response time).
 */
export function summarize(results, bits) {
  const byValue = new Map()
  for (const r of results) {
    const s = byValue.get(r.value) ?? { value: r.value, binary: binaryOf(r.value, bits), answer: answerOf(r.value, bits), count: 0, errors: 0, totalMs: 0 }
    s.count++
    if (!r.correct) s.errors++
    s.totalMs += r.responseMs
    byValue.set(r.value, s)
  }
  const patterns = [...byValue.values()]
    .map(({ totalMs, ...s }) => ({ ...s, avgMs: Math.round(totalMs / s.count) }))
    .sort((a, b) => b.errors - a.errors || b.avgMs - a.avgMs)
  const totalMs = results.reduce((sum, r) => sum + r.responseMs, 0)
  const correct = results.filter(r => r.correct).length
  return {
    total: results.length,
    correct,
    accuracyRate: results.length ? correct / results.length : 0,
    avgResponseMs: results.length ? Math.round(totalMs / results.length) : 0,
    totalSeconds: Math.round(totalMs / 1000),
    patterns,
  }
}
