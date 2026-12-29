import { useEffect, useState } from 'react'
import { getAutoBackupStatus } from '../api/local/backupFiles'
import { runAutoBackupIfDue } from './autoBackupRunner'
import { isNative } from '../platform'
import { requestReminderPermission } from '../platform/reminders'
import { feedback } from '../platform/session'
import { loadSettings, saveSettings, MAX_REMINDER_TIMES } from './settings'
import { rescheduleReminders } from './reminderSchedule'

function Toggle({ label, description, checked, onChange }) {
  return (
    <label className="flex items-center gap-3 px-4 py-3">
      <span className="flex-1">
        <span className="block text-sm text-gray-200">{label}</span>
        {description && <span className="block text-xs text-gray-500 mt-0.5">{description}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)}
        className="w-5 h-5 accent-cyan-500" aria-label={label} />
    </label>
  )
}

/** "我的 → 设置": review reminders and feedback (docs/mobile-app-design.md §7). */
export default function SettingsPage() {
  const [settings, setSettings] = useState(loadSettings)
  const [notice, setNotice] = useState(null)
  const [autoStatus, setAutoStatus] = useState(null)

  useEffect(() => {
    getAutoBackupStatus().then(setAutoStatus).catch(() => {})
  }, [])

  const toggleAutoBackup = async (autoBackup) => {
    const next = { ...settings, autoBackup }
    setSettings(next)
    saveSettings(next)
    if (autoBackup) setAutoStatus(await runAutoBackupIfDue())
  }

  const update = (next) => {
    setSettings(next)
    saveSettings(next)
    rescheduleReminders().then(plan => {
      if (next.reminders.enabled) setNotice(isNative() ? `已安排未来 7 天的 ${plan.length} 条提醒` : '浏览器预览中不会发送提醒')
    })
  }

  const setReminders = (patch) => update({ ...settings, reminders: { ...settings.reminders, ...patch } })

  const toggleReminders = async (enabled) => {
    if (enabled && isNative() && !(await requestReminderPermission())) {
      setNotice('没有通知权限：请在系统设置中允许「闪电记忆」发送通知')
      return
    }
    setReminders({ enabled })
  }

  const setTime = (index, value) => setReminders({ times: settings.reminders.times.map((t, i) => (i === index ? value : t)) })

  return (
    <div className="px-4 py-4 space-y-6">
      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wider text-gray-500 px-1">复习提醒</h2>
        <div className="rounded-xl border border-gray-800 bg-gray-900/40 divide-y divide-gray-800">
          <Toggle label="每日复习提醒" description="提醒中显示当天待复习的数量；当天复习完就不再提醒"
            checked={settings.reminders.enabled} onChange={toggleReminders} />
          {settings.reminders.enabled && (
            <div className="px-4 py-3 space-y-2">
              {settings.reminders.times.map((time, i) => (
                <div key={i} className="flex items-center gap-3">
                  <input type="time" value={time} onChange={e => e.target.value && setTime(i, e.target.value)}
                    aria-label={`提醒时间 ${i + 1}`}
                    className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-gray-100" />
                  {settings.reminders.times.length > 1 && (
                    <button onClick={() => setReminders({ times: settings.reminders.times.filter((_, j) => j !== i) })}
                      className="text-sm text-gray-500">删除</button>
                  )}
                </div>
              ))}
              {settings.reminders.times.length < MAX_REMINDER_TIMES && (
                <button onClick={() => setReminders({ times: [...settings.reminders.times, '12:30'] })} className="text-sm text-cyan-400">
                  ＋ 再加一个时间
                </button>
              )}
              <p className="text-xs text-gray-500">提醒会按未来 7 天的到期数量提前安排，每次打开 App 后自动更新。</p>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wider text-gray-500 px-1">训练反馈</h2>
        <div className="rounded-xl border border-gray-800 bg-gray-900/40 divide-y divide-gray-800">
          <Toggle label="振动反馈" description="评分、答对答错和训练结束时轻微振动" checked={settings.haptics}
            onChange={haptics => {
              update({ ...settings, haptics })
              if (haptics) feedback.haptic('tap')
            }} />
          <Toggle label="倒计时提示音" description="记忆和回忆时间的最后 10 秒每秒提示，时间到时提示两声" checked={settings.sounds}
            onChange={sounds => update({ ...settings, sounds })} />
        </div>
        <p className="text-xs text-gray-600 px-1">训练进行中会保持屏幕常亮；中途按返回键会先确认，避免误退出。</p>
      </section>

      {notice && <p role="status" className="text-sm text-cyan-300">{notice}</p>}

      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wider text-gray-500 px-1">自动备份</h2>
        <div className="rounded-xl border border-gray-800 bg-gray-900/40 divide-y divide-gray-800">
          <Toggle label="每周自动备份" description="每 7 天把完整备份写到手机的「文档/ArtOfMemory」文件夹（保留最近 4 份），卸载 App 后仍然保留"
            checked={settings.autoBackup} onChange={toggleAutoBackup} />
          {settings.autoBackup && (
            <div className="px-4 py-3 text-xs space-y-1">
              <p className="text-gray-400">上次自动备份：{autoStatus?.lastAuto ? autoStatus.lastAuto.replace('T', ' ') : '还没有'}</p>
              {autoStatus?.error && <p className="text-red-400">上次自动备份失败：{autoStatus.error}。请在「导入 / 导出」中手动导出。</p>}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
