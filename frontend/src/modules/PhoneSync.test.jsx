import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import PhoneSync from './PhoneSync'
import { api } from '../api'

const overview = (devices) => ({ desktopId: 'd', desktopName: 'PC', addresses: ['192.168.1.5'], port: 8080, lanApiAccess: false, devices })
const PHONE = { id: 7, name: 'Pixel', pairedTime: '2026-12-29T15:00:00', lastSyncTime: null, lastAddress: null }

vi.mock('../api', () => ({
  api: {
    getSyncOverview: vi.fn(),
    startSyncPairing: vi.fn(() => Promise.resolve({
      code: '123456', expiresAt: new Date(Date.now() + 300_000).toISOString(), pairingUrl: 'aom-sync://pair?v=1&code=123456',
    })),
    cancelSyncPairing: vi.fn(() => Promise.resolve(null)),
    removeSyncDevice: vi.fn(() => Promise.resolve(null)),
  },
}))

describe('PhoneSync', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  it('shows the pairing code with its QR code until the phone has paired', async () => {
    api.getSyncOverview.mockResolvedValue(overview([]))
    render(<PhoneSync />)
    expect(await screen.findByText(/192\.168\.1\.5:8080/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '生成配对二维码' }))
    expect(await screen.findByTestId('pairing-code')).toHaveTextContent('123456')
    expect(await screen.findByAltText('配对二维码')).toHaveAttribute('src', expect.stringMatching(/^data:image\/png/))

    api.getSyncOverview.mockResolvedValue(overview([PHONE]))
    await act(() => vi.advanceTimersByTimeAsync(2500))

    expect(await screen.findByText(/已配对：Pixel/)).toBeInTheDocument()
    expect(screen.queryByTestId('pairing-code')).not.toBeInTheDocument()
    vi.useRealTimers()
  })
})
