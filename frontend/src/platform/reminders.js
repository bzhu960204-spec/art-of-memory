import { LocalNotifications } from '@capacitor/local-notifications'
import { isNative } from './index'

/**
 * Daily review reminders (docs/mobile-app-design.md §7). Instead of a repeating notification, one notification per
 * reminder time is scheduled for each of the next DAYS days with that day's due count, and the plan is rebuilt
 * whenever the app goes to the background. A day with nothing due gets no reminder, so finishing today's reviews
 * silences today's reminder.
 */
export const DAYS = 7
const FIRST_ID = 1000
const LAST_ID = FIRST_ID + DAYS * 10
export const REMINDER_ROUTE = 'quick'

const pad = (n) => String(n).padStart(2, '0')
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/**
 * The notifications to schedule: `times` are 'HH:mm' strings, `summaryFor(isoDate)` resolves to
 * { total, modules: [{ label, due }] } for that day. Pure, so it can be tested without a device.
 */
export async function planReminders({ times, now, summaryFor, days = DAYS }) {
  const plan = []
  for (let day = 0; day < days; day++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day)
    const summary = await summaryFor(isoDate(date))
    if (summary.total === 0) continue
    const detail = summary.modules.filter(m => m.due > 0).map(m => `${m.label} ${m.due}`).join(' · ')
    times.forEach((time, slot) => {
      const [h, m] = time.split(':').map(Number)
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m)
      if (at <= now) return
      plan.push({
        id: FIRST_ID + day * 10 + slot,
        title: '闪电记忆 · 该复习了',
        body: `今日待复习 ${summary.total} 项（${detail}）`,
        schedule: { at, allowWhileIdle: true },
        extra: { route: REMINDER_ROUTE },
      })
    })
  }
  return plan
}

/** Asks for the notification permission (Android 13+); resolves to whether reminders can be shown. */
export async function requestReminderPermission() {
  if (!isNative()) return false
  const { display } = await LocalNotifications.requestPermissions()
  return display === 'granted'
}

/** Replaces all scheduled reminders with the plan for the given settings (none when disabled). */
export async function scheduleReminders(reminders, summaryFor) {
  if (!isNative()) return []
  const ids = []
  for (let id = FIRST_ID; id < LAST_ID; id++) ids.push({ id })
  await LocalNotifications.cancel({ notifications: ids })
  if (!reminders.enabled || reminders.times.length === 0) return []
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return []
  const notifications = await planReminders({ times: reminders.times, now: new Date(), summaryFor })
  if (notifications.length > 0) await LocalNotifications.schedule({ notifications })
  return notifications
}

/** Calls `handler(route)` when a reminder is tapped; returns an unsubscribe function. */
export function onReminderTap(handler) {
  if (!isNative()) return () => {}
  const registration = LocalNotifications.addListener('localNotificationActionPerformed',
    (action) => handler(action.notification.extra?.route ?? REMINDER_ROUTE))
  return () => {
    registration.then(r => r.remove())
  }
}
