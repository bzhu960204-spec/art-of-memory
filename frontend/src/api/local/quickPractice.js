import { getDb } from './db'
import { today } from './time'
import * as quick from './services/quick'

/** Mobile-only data of the home tab, quick practice and reminders (not part of the api shared with the desktop). */
export async function getDueSummary(date = today()) {
  return quick.dueSummary(await getDb(), date)
}

export async function getQuickPracticeItems(limit) {
  return quick.dueItems(await getDb(), today(), limit)
}
