// Knowledge cards: parsing of pasted / uploaded card lists and the study queue.

const MAX_QUESTION = 500
const MAX_ANSWER = 1000

function card(question, answer, note) {
  const q = String(question ?? '').trim()
  const a = String(answer ?? '').trim()
  const n = String(note ?? '').trim()
  if (!q || !a || q.length > MAX_QUESTION || a.length > MAX_ANSWER || n.length > MAX_ANSWER) return null
  return { question: q, answer: a, ...(n ? { note: n } : {}) }
}

/**
 * Parses cards from text: a JSON array of `{ question, answer, note }`, or one card per line as
 * "问题<Tab>答案<Tab>备注" (spreadsheet copy), "问题 | 答案 | 备注" or "问题,答案,备注".
 * Returns `{ cards, skipped }`; skipped counts non-empty lines that are not a valid card.
 */
export function parseCardImport(text) {
  const source = String(text ?? '').trim()
  if (!source) return { cards: [], skipped: 0 }
  if (source.startsWith('[')) {
    try {
      const items = JSON.parse(source)
      if (Array.isArray(items)) {
        const cards = items.map(i => card(i?.question, i?.answer, i?.note))
        return { cards: cards.filter(Boolean), skipped: cards.filter(c => !c).length }
      }
    } catch {
      // Not JSON after all: fall through to line parsing
    }
  }
  const cards = []
  let skipped = 0
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim()) continue
    const separator = line.includes('\t') ? '\t' : line.includes('|') ? '|' : ','
    const [question, answer, ...rest] = line.split(separator)
    const parsed = card(question, answer, rest.join(separator === '\t' ? ' ' : separator))
    if (parsed) cards.push(parsed)
    else skipped++
  }
  return { cards, skipped }
}

/** Ratings: 1 = remembered, 2 = hesitant, 3 = forgot (the shared spaced repetition scale). */
export const RATINGS = [
  { value: 3, label: '忘记了', key: '1', className: 'bg-red-800 hover:bg-red-700' },
  { value: 2, label: '有点模糊', key: '2', className: 'bg-amber-700 hover:bg-amber-600' },
  { value: 1, label: '记得', key: '3', className: 'bg-green-700 hover:bg-green-600' },
]

/**
 * Next queue after rating its first card: a forgotten card comes back at the end of the session
 * (only the first rating of a card is scheduled, the retry is for learning).
 */
export function advanceQueue(queue, rating) {
  const [current, ...rest] = queue
  return rating === 3 ? [...rest, current] : rest
}

/** Summary of a session from its ratings in order: first ratings per card decide the score. */
export function summarizeReviews(reviews) {
  const first = new Map()
  reviews.forEach(r => { if (!first.has(r.cardId)) first.set(r.cardId, r.rating) })
  const ratings = [...first.values()]
  return {
    cards: ratings.length,
    remembered: ratings.filter(r => r === 1).length,
    hesitant: ratings.filter(r => r === 2).length,
    forgotten: ratings.filter(r => r === 3).length,
    forgottenIds: [...first.entries()].filter(([, r]) => r === 3).map(([id]) => id),
  }
}
