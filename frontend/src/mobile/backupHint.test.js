import { describe, it, expect } from 'vitest'
import { backupHint } from './backupHint'

describe('backup hint', () => {
  const now = new Date('2026-12-29T12:00:00')

  it('asks for a first backup once there is training data', () => {
    expect(backupHint(null, 0, now)).toBeNull()
    expect(backupHint(null, 3, now)).toBe('还没有导出过备份，数据只保存在这台手机上')
  })

  it('reminds again after a week', () => {
    expect(backupHint('2026-12-25T09:00:00', 3, now)).toBeNull()
    expect(backupHint('2026-12-20T09:00:00', 3, now)).toBe('距上次导出备份已 9 天')
  })
})
