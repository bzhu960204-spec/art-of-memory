// Memory palace loci (地点桩) shared by the trainers: which locus holds which item, and where the mistakes were.

/** Number of loci needed for `itemCount` items. */
export function lociNeeded(itemCount, perLocus) {
  return Math.ceil(itemCount / perLocus)
}

/**
 * Per-item status and locus of rows graded by scoreRows (digit rows, word columns, card decks).
 * Items are placed `perLocus` to a locus in reading order; with `rowAligned` every row starts on a new locus
 * (cards: a group of cards never spans two decks).
 * @returns {{ locus: number, status: 'correct'|'wrong'|'skipped' }[]}
 */
export function gradedRowItems(expected, answers, gradedRows, { perLocus, rowAligned = false, equals = (a, b) => a === b }) {
  const items = []
  let offset = 0
  expected.forEach((row, i) => {
    const length = gradedRows[i].length
    const answer = answers[i] ?? []
    for (let k = 0; k < row.length; k++) {
      const given = answer[k]
      const status = k >= length ? 'skipped'
        : given != null && given !== '' && equals(row[k], given) ? 'correct' : 'wrong'
      items.push({ locus: rowAligned ? offset + Math.floor(k / perLocus) : Math.floor((offset + k) / perLocus), status })
    }
    offset += rowAligned ? Math.ceil(row.length / perLocus) : row.length
  })
  return items
}

/**
 * Groups graded items by locus.
 * @param {{ locus: number, status: 'correct'|'wrong'|'skipped' }[]} items one entry per item, in memorisation order
 * @param {{ id: number, name: string }[]} loci the palace route; items beyond the route are not attributed
 * @returns {{ index: number, locus: object, total: number, wrong: number, wrongItems: number[] }[]}
 *   one entry per locus with at least one attempted item; `wrongItems` are 0-based item indexes
 */
export function attributeToLoci(items, loci) {
  const byLocus = new Map()
  items.forEach((item, i) => {
    if (item.status === 'skipped' || item.locus >= loci.length) return
    let entry = byLocus.get(item.locus)
    if (!entry) {
      entry = { index: item.locus, locus: loci[item.locus], total: 0, wrong: 0, wrongItems: [] }
      byLocus.set(item.locus, entry)
    }
    entry.total++
    if (item.status === 'wrong') {
      entry.wrong++
      entry.wrongItems.push(i)
    }
  })
  return [...byLocus.values()].sort((a, b) => a.index - b.index)
}

/**
 * Abstract images: per-image status in memorisation order (row by row, original position left to right).
 * `order[i][k]` is the original position of the k-th image shown in recall, `answers[i][k]` the position given to it;
 * rows not attempted are skipped. Each row starts on a new locus.
 */
export function imageRowItems(order, answers, gradedRows, perLocus) {
  const items = []
  let offset = 0
  order.forEach((positions, i) => {
    for (let p = 0; p < positions.length; p++) {
      const k = positions.indexOf(p)
      const status = !gradedRows[i].attempted ? 'skipped' : answers[i]?.[k] === p ? 'correct' : 'wrong'
      items.push({ locus: offset + Math.floor(p / perLocus), status })
    }
    offset += Math.ceil(positions.length / perLocus)
  })
  return items
}

/** Request body of POST /memory-palaces/{id}/usage. */
export function usagePayload(report) {
  return {
    used: report.map(r => r.locus.id),
    wrong: report.filter(r => r.wrong > 0).map(r => r.locus.id),
  }
}

/** Mistake rate of a locus over the trainings that used it (null when never used). */
export function errorRate(locus) {
  return locus.useCount > 0 ? locus.errorCount / locus.useCount : null
}

/** A "bad" locus: used at least 3 times and wrong in at least 40% of them. */
export function isBadLocus(locus) {
  return locus.useCount >= 3 && errorRate(locus) >= 0.4
}

/** Loci with mistakes, worst first (by rate, then by count). */
export function worstLoci(loci, limit = 5) {
  return loci
    .filter(l => l.errorCount > 0)
    .sort((a, b) => errorRate(b) - errorRate(a) || b.errorCount - a.errorCount || a.position - b.position)
    .slice(0, limit)
}

/** Splits pasted text into locus names: one per line, blank lines ignored. */
export function parseLocusNames(text) {
  return text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => s.slice(0, 100))
}

let nextDraftKey = 1
/** Editable copy of a locus for the palace editor; `key` identifies it for drag and drop, also before it is saved. */
export function toDraft(locus) {
  return { key: `k${nextDraftKey++}`, id: locus.id ?? null, name: locus.name ?? '', note: locus.note ?? '',
    imageId: locus.imageId ?? null, useCount: locus.useCount ?? 0, errorCount: locus.errorCount ?? 0 }
}

/** Request body of PUT /memory-palaces/{id}/loci. */
export function draftsPayload(drafts) {
  return drafts.map(d => ({ id: d.id, name: d.name.trim(), note: d.note.trim() || null, imageId: d.imageId }))
}

const normalize = (s) => (s ?? '').replace(/\s+/g, '').toLowerCase()

/** Route review: a recalled locus name counts when it matches ignoring spaces and case. */
export function sameLocusName(expected, given) {
  return normalize(expected) !== '' && normalize(expected) === normalize(given)
}
