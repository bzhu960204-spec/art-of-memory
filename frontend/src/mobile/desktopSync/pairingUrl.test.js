import { describe, it, expect } from 'vitest'
import { parseAddress, parsePairingUrl, phoneName } from './pairingUrl'

describe('pairing codes', () => {
  it('reads the QR code of the desktop app', () => {
    expect(parsePairingUrl('aom-sync://pair?v=1&id=abc&name=W-PC%20%E5%AE%B6&hosts=192.168.1.5%2C10.0.0.2&port=8080&code=048213'))
      .toEqual({ desktopId: 'abc', desktopName: 'W-PC 家', hosts: ['192.168.1.5', '10.0.0.2'], port: 8080, code: '048213' })
  })

  it('rejects other QR codes and incomplete pairing links', () => {
    expect(parsePairingUrl('https://example.com/?code=123456')).toBeNull()
    expect(parsePairingUrl('aom-sync://pair?hosts=192.168.1.5&port=8080&code=12345')).toBeNull()
    expect(parsePairingUrl('aom-sync://pair?port=8080&code=123456')).toBeNull()
    expect(parsePairingUrl('not a url')).toBeNull()
  })

  it('reads typed-in addresses with or without a port', () => {
    expect(parseAddress(' 192.168.1.5 ')).toEqual({ host: '192.168.1.5', port: 8080 })
    expect(parseAddress('http://192.168.1.5:9090/')).toEqual({ host: '192.168.1.5', port: 9090 })
    expect(parseAddress('192.168.1.5:99999')).toBeNull()
    expect(parseAddress('')).toBeNull()
  })

  it('names the phone after its model', () => {
    expect(phoneName('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36')).toBe('Pixel 8')
    expect(phoneName('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36')).toBe('Android 手机')
    expect(phoneName('Mozilla/5.0 (Windows NT 10.0)')).toBe('Android 手机')
  })
})
