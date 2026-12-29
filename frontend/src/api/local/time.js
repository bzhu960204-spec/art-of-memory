// Dates use the device's local time zone, like the backend's LocalDate.now() / LocalDateTime.now()
const pad = (n) => String(n).padStart(2, '0')

/** 'YYYY-MM-DD' (LocalDate). */
export function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function today() {
  return formatDate(new Date())
}

/** 'YYYY-MM-DDTHH:mm:ss' (LocalDateTime). */
export function now() {
  return dateTime(new Date())
}

/** 'YYYY-MM-DDTHH:mm:ss' of the given date. */
export function dateTime(d) {
  return `${formatDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number)
  // Noon avoids landing on the wrong day around daylight saving changes
  return formatDate(new Date(y, m - 1, d + days, 12))
}
