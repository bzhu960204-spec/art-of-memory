/**
 * Competition row scoring (WMC style) for digit rows and word columns:
 * - a complete row with no mistakes scores its full length, one mistake scores half, two or more score 0;
 * - the last attempted row may be partial: only its filled items count, with the same mistake rules;
 * - rows after the last attempted one are ignored (blank rows are not penalised).
 * Half points are rounded up.
 *
 * Rows are strings (one digit per character) or arrays (one word per element; blanks are empty strings).
 *
 * @param {Array<string|string[]>} expected the rows that were shown
 * @param {Array<string|string[]>} answers  the rows the user wrote (may be shorter, missing or empty)
 * @param {{ equals?: (expected: string, given: string) => boolean }} options
 */
export function scoreRows(expected, answers, { equals = (a, b) => a === b } = {}) {
  let lastAttempted = -1
  expected.forEach((_, i) => { if (filledLength(answers[i]) > 0) lastAttempted = i })

  let correctItems = 0
  let attemptedItems = 0
  const rows = expected.map((row, i) => {
    const answer = answers[i] ?? ''
    if (i > lastAttempted) return { score: 0, errors: 0, length: 0, attempted: false }

    const filled = filledLength(answer)
    const length = i === lastAttempted && filled < row.length ? filled : row.length
    let errors = 0
    for (let k = 0; k < length; k++) {
      if (answer[k] != null && answer[k] !== '' && equals(row[k], answer[k])) correctItems++
      else errors++
    }
    attemptedItems += length
    const score = errors === 0 ? length : errors === 1 ? Math.ceil(length / 2) : 0
    return { score, errors, length, attempted: true }
  })

  return {
    score: rows.reduce((sum, r) => sum + r.score, 0),
    rows,
    correctItems,
    attemptedItems,
    totalItems: expected.reduce((sum, row) => sum + row.length, 0),
  }
}

/** Items written up to the last non-blank one (strings have no blanks). */
function filledLength(answer) {
  if (!answer) return 0
  if (typeof answer === 'string') return answer.length
  for (let k = answer.length - 1; k >= 0; k--) {
    if (answer[k] && answer[k].trim() !== '') return k + 1
  }
  return 0
}

/**
 * Spoken numbers: the score is the number of digits recalled correctly before the first mistake (WMC rule).
 * correctDigits counts every digit in the right position, for practice feedback.
 */
export function scoreSpoken(expected, answer) {
  let score = 0
  while (score < expected.length && answer[score] === expected[score]) score++
  const correctDigits = [...expected].filter((d, i) => answer[i] === d).length
  return { score, correctDigits, firstError: score < expected.length ? score : -1 }
}

/**
 * Abstract images: each row of images is recalled by giving the original position of every image.
 * A fully correct row scores its size; in competition an attempted but wrong row costs 1 point (total never below 0).
 *
 * @param {number[][]} answers per row, the original position (0-based) chosen for each displayed image; null = not chosen
 * @param {number[][]} order   per row, the original position of each displayed image
 */
export function scoreImageRows(order, answers, { penalty = false } = {}) {
  const rows = order.map((positions, i) => {
    const given = answers[i] ?? []
    const attempted = given.some(p => p != null)
    const correctImages = positions.filter((p, k) => given[k] === p).length
    const correct = correctImages === positions.length
    return { attempted, correct, correctImages, score: correct ? positions.length : attempted && penalty ? -1 : 0 }
  })
  return {
    score: Math.max(0, rows.reduce((sum, r) => sum + r.score, 0)),
    rows,
    correctRows: rows.filter(r => r.correct).length,
    correctImages: rows.reduce((sum, r) => sum + r.correctImages, 0),
    attemptedImages: rows.reduce((sum, r, i) => sum + (r.attempted ? order[i].length : 0), 0),
  }
}

/**
 * Playing cards; `decks` and `answers` hold one array of card keys per deck (answers may be shorter or missing).
 * - speed cards (one deck, competition): the score is the number of cards recalled correctly before the first error (WMC);
 * - otherwise every deck is scored like a row of scoreRows: a correct deck scores its size, one error half, more 0.
 * `missed` lists the shown cards that were recalled wrongly or left blank, up to the last attempted card.
 */
export function scoreCards(decks, answers, { speed = false } = {}) {
  const graded = scoreRows(decks, answers)
  const expected = decks.flat()
  const given = decks.flatMap((deck, i) => deck.map((_, k) => answers[i]?.[k] ?? null))
  let prefix = 0
  while (prefix < expected.length && given[prefix] === expected[prefix]) prefix++

  const missed = decks.flatMap((deck, i) =>
    deck.slice(0, graded.rows[i].length).filter((key, k) => answers[i]?.[k] !== key))
  return {
    score: speed ? prefix : graded.score,
    decks: graded.rows,
    correctCards: graded.correctItems,
    totalCards: graded.totalItems,
    missed: [...new Set(missed)],
  }
}
