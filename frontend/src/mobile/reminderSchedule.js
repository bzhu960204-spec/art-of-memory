import { getDueSummary } from '../api/local/quickPractice'
import { moduleTypeInfo } from '../constants/modules'
import { scheduleReminders } from '../platform/reminders'
import { loadSettings } from './settings'

async function summaryFor(date) {
  const summary = await getDueSummary(date)
  return { total: summary.total, modules: summary.modules.map(m => ({ label: moduleTypeInfo(m.module).label, due: m.due })) }
}

/** Rebuilds the reminder plan from the current settings and due counts (at startup, when paused, after changes). */
export function rescheduleReminders() {
  return scheduleReminders(loadSettings().reminders, summaryFor).catch(e => {
    console.warn('Scheduling reminders failed', e)
    return []
  })
}
