import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import BackupImport from './BackupImport'
import { api } from '../api'

const report = (snapshot) => ({
  kind: 'full-backup',
  source: 'mobile',
  sections: { trainRecords: { added: 3, updated: 0, unchanged: 1, skipped: 0 }, paoCodes: { added: 0, updated: 2, unchanged: 98, skipped: 0 } },
  snapshot,
})

vi.mock('../api', () => ({
  api: {
    previewBackupImport: vi.fn(() => Promise.resolve(report(null))),
    importBackup: vi.fn(() => Promise.resolve(report('2026-12-29T12:00:00'))),
  },
}))

describe('BackupImport', () => {
  it('previews the chosen file and imports it only after confirmation', async () => {
    const onImported = vi.fn()
    render(<BackupImport onImported={onImported} />)

    const file = new File(['{"formatVersion":2}'], 'phone.json', { type: 'application/json' })
    fireEvent.change(screen.getByLabelText('选择备份文件'), { target: { files: [file] } })

    const row = (await screen.findByText('训练记录')).closest('tr')
    expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(['训练记录', '3', '0', '1', '0'])
    expect(screen.getByText(/手机的完整备份/)).toBeInTheDocument()
    expect(api.previewBackupImport).toHaveBeenCalledWith('{"formatVersion":2}')
    expect(api.importBackup).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByText(/导入完成/)).toHaveTextContent('2026-12-29T12:00:00')
    expect(api.importBackup).toHaveBeenCalledWith('{"formatVersion":2}')
    expect(onImported).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: '确认导入' })).not.toBeInTheDocument()
  })
})
