import { describe, it, expect } from 'vitest'
import { autoBackupDue, autoBackupFileName, staleAutoBackups } from './autoBackup'

describe('weekly automatic backup', () => {
  const now = new Date(2026, 11, 29, 20, 0)

  it('is due when never made or a week old', () => {
    expect(autoBackupDue(null, now)).toBe(true)
    expect(autoBackupDue('2026-12-25T09:00:00', now)).toBe(false)
    expect(autoBackupDue('2026-12-22T19:00:00', now)).toBe(true)
  })

  it('names files by day and keeps only the newest four automatic backups', () => {
    expect(autoBackupFileName(now)).toBe('art-of-memory-auto-20261229.json')
    const files = ['art-of-memory-auto-20261201.json', 'art-of-memory-auto-20261229.json', 'art-of-memory-auto-20261208.json',
      'my-notes.json', 'art-of-memory-auto-20261215.json', 'art-of-memory-auto-20261222.json']

    expect(staleAutoBackups(files)).toEqual(['art-of-memory-auto-20261201.json'])
  })
})
