// Years use historical numbering: negative = BC, there is no year 0.

/** Names of an event's learning topics, e.g. ['CHINA', 'WORLD'] → "中国史、世界史"; `topics` are the `{ key, name }` from the stats. */
export function topicNames(keys, topics) {
  const names = Object.fromEntries((topics ?? []).map(t => [t.key, t.name]))
  return (keys ?? []).map(k => names[k] ?? k).join('、')
}

export function formatYear(year) {
  return year < 0 ? `公元前${-year}年` : `${year}年`
}

export function formatEventDate(event, withDay = true) {
  const year = formatYear(event.year)
  return withDay && event.month != null ? `${year}${event.month}月${event.day}日` : year
}

/**
 * Parses a typed year: "1949", "1949年", "-221", "前221", "公元前221年", "BC 221". Returns null if not a year.
 */
export function parseYearInput(text) {
  const m = String(text ?? '').trim().match(/^(公元前|前|-|bc\s*)?\s*(?:公元)?\s*(\d{1,4})\s*年?$/i)
  if (!m) return null
  const year = Number(m[2])
  if (year === 0) return null
  return m[1] ? -year : year
}

/** Hides years in a title during recall, e.g. "1917年俄国革命" → "□□□□年俄国革命", so the prompt does not give the answer away. */
export function maskYears(text) {
  return String(text ?? '').replace(/(公元前|前)?\d{1,4}(?=\s*年)/g, '□□□□')
}

/** Parses "10-1", "10/01", "10.1" or "10月1日" into { month, day }; null if invalid. */
export function parseMonthDayInput(text) {
  const m = String(text ?? '').trim().match(/^(\d{1,2})\s*(?:[-/.]|月)\s*(\d{1,2})\s*日?$/)
  if (!m) return null
  const month = Number(m[1])
  const day = Number(m[2])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { month, day }
}

/** Events sorted by year; events of the same year keep their relative order. */
export function chronological(events) {
  return [...events].sort((a, b) => a.year - b.year)
}

/**
 * Grades a user's chronological ordering position by position. Only years are compared,
 * so events of the same year may be placed in either order.
 */
export function gradeChronologicalOrder(events) {
  const years = chronological(events).map(e => e.year)
  return events.map((e, i) => e.year === years[i])
}

/** Returns a copy of `list` with the item at `from` moved to index `to`. */
export function moveItem(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}
