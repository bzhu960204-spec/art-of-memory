// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from '../../api/local/db/sqljsDriver'
import { createDatabase } from '../../api/local/db/database'
import { initDatabase } from '../../api/local/db'
import { applyChanges, collectChanges } from '../../api/local/services/sync'
import * as knowledge from '../../api/local/services/knowledge'
import * as palaces from '../../api/local/services/palaces'
import * as palaceImages from '../../api/local/services/palaceImages'
import { dateTime, now } from '../../api/local/time'
import { describeSync, pairWithDesktop, runSync } from './engine'
import { SyncHttpError } from './http'
import { getPairing } from './state'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const openDb = async () => initDatabase(createDatabase(await createSqlJsDriver()))
const json = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

/**
 * A desktop app in memory: the sync API of SyncController on its own database, with the same sync rules (the backend
 * applies them too, checked by the shared fixture). Answers only on `desktop.hosts`; bodies go through JSON like HTTP.
 */
async function fakeDesktop() {
  const desktop = {
    db: await openDb(), id: 'desk-1', name: 'PC', code: '123456', hosts: ['192.168.1.5'], tokens: new Set(),
    bank: null, bankDownloads: 0,
  }
  const handle = async (path, { method = 'GET', token, body }) => {
    if (path === '/api/sync/hello') return { app: 'art-of-memory', desktopId: desktop.id, desktopName: desktop.name, syncFormat: 1, serverTime: now() }
    if (path === '/api/sync/pair') {
      if (body.code !== desktop.code) throw new SyncHttpError('配对码不正确', 400)
      const issued = `token-${desktop.tokens.size + 1}`
      desktop.tokens.add(issued)
      return { token: issued, desktopId: desktop.id, desktopName: desktop.name, serverTime: now() }
    }
    if (!desktop.tokens.has(token)) throw new SyncHttpError('这台手机未配对或已被移除', 401)
    const images = (await desktop.db.all('SELECT file_name FROM palace_images')).map(r => r.file_name)
    if (path === '/api/sync/status') {
      return { serverTime: now(), images, historyBankVersion: desktop.bank ? `${desktop.bank.data.historyEvents.length}:v` : '0:' }
    }
    if (path === '/api/sync/exchange' && method === 'POST') {
      const { snapshot: _snapshot, ...report } = await applyChanges(desktop.db, body.changes, { ties: 'local' })
      const watermark = dateTime(new Date(Date.now() - 1000))
      const changes = await collectChanges(desktop.db, body.since, { withImages: images.filter(f => !body.haveImages.includes(f)) })
      return { report, changes, watermark }
    }
    if (path === '/api/sync/history-bank') {
      desktop.bankDownloads++
      return desktop.bank
    }
    throw new SyncHttpError('not found', 404)
  }
  desktop.request = async (base, path, options = {}) => {
    if (!desktop.hosts.includes(new URL(base).hostname)) throw new SyncHttpError('连不上电脑', 0)
    return json(await handle(path, { ...options, body: json(options.body) }))
  }
  return desktop
}

const OFFER = { hosts: ['192.168.1.5'], port: 8080, code: '123456', desktopId: 'desk-1' }

let phone
let desktop
beforeEach(async () => {
  phone = await openDb()
  desktop = await fakeDesktop()
})

const deckNames = async (db) => (await db.all('SELECT name FROM knowledge_decks ORDER BY name')).map(d => d.name)

describe('desktop sync', () => {
  it('pairs with the code from the QR code, then syncs both ways and only the news afterwards', async () => {
    await knowledge.createDeck(phone, { name: 'Phone deck' })
    const deskDeck = await knowledge.createDeck(desktop.db, { name: 'Desk deck' })
    await knowledge.addCard(desktop.db, deskDeck.id, { question: 'Q', answer: 'A' })

    await pairWithDesktop(phone, OFFER, { request: desktop.request })
    const first = await runSync(phone, { request: desktop.request })

    expect(await deckNames(phone)).toEqual(['Desk deck', 'Phone deck'])
    expect(await deckNames(desktop.db)).toEqual(['Desk deck', 'Phone deck'])
    expect(await phone.get('SELECT question FROM knowledge_cards')).toEqual({ question: 'Q' })
    expect(first.toPhone).toBeGreaterThan(0)
    expect(first.toDesktop).toBeGreaterThan(0)
    const pairing = await getPairing(phone)
    expect(pairing).toMatchObject({ desktopName: 'PC', token: 'token-1', lastHost: '192.168.1.5', lastSync: { ok: true } })
    expect(pairing.desktopSince).toEqual(expect.any(String))

    const second = await runSync(phone, { request: desktop.request })
    expect(describeSync(second)).toBe('两边已经一致')
  })

  it('sends a palace with its picture in the same sync, so its locus keeps the picture on the computer', async () => {
    const image = await palaceImages.add(phone, { title: 'Door', originalName: 'door.png', dataUrl: PNG })
    const palace = await palaces.create(phone, { name: 'Home' })
    await palaces.replaceLoci(phone, palace.id, [{ name: 'Door', imageId: image.id }])
    await pairWithDesktop(phone, OFFER, { request: desktop.request })

    await runSync(phone, { request: desktop.request })

    expect(await desktop.db.get(`SELECT l.name, i.file_name FROM palace_loci l JOIN palace_images i ON i.id = l.image_id`))
      .toEqual({ name: 'Door', file_name: image.fileName })
  })

  it('a wrong pairing code pairs nothing', async () => {
    await expect(pairWithDesktop(phone, { ...OFFER, code: '000000' }, { request: desktop.request })).rejects.toThrow('配对码不正确')
    expect(await getPairing(phone)).toBeNull()
  })

  it('finds the computer on a new address in the same network', async () => {
    await pairWithDesktop(phone, OFFER, { request: desktop.request })
    desktop.hosts = ['192.168.1.77']

    await runSync(phone, { request: desktop.request })

    expect((await getPairing(phone)).lastHost).toBe('192.168.1.77')
  })

  it('reaches the computer through the USB cable when the Wi-Fi is blocked', async () => {
    desktop.hosts = ['127.0.0.1']
    await pairWithDesktop(phone, { ...OFFER, hosts: ['192.168.1.5', '127.0.0.1'] }, { request: desktop.request })
    expect((await getPairing(phone)).lastHost).toBe('127.0.0.1')

    // Paired over Wi-Fi earlier: the cable still works without pairing again
    await phone.run("UPDATE app_meta SET value = json_set(value, '$.lastHost', '192.168.1.5', '$.hosts', json_array('192.168.1.5')) WHERE key = 'sync.desktop'")
    await runSync(phone, { request: desktop.request, scan: false })

    expect((await getPairing(phone)).lastHost).toBe('127.0.0.1')
  })

  it('downloads the history question bank only when it changed', async () => {
    await pairWithDesktop(phone, OFFER, { request: desktop.request })
    desktop.bank = {
      formatVersion: 2, kind: 'history-bank', source: 'desktop',
      data: { historyEvents: [{ wikidataId: 'Q1', title: '事件', year: 1900, importance: 3, category: '政治', source: 'WIKIDATA' }] },
    }

    expect((await runSync(phone, { request: desktop.request })).historyUpdated).toBe(true)
    expect((await runSync(phone, { request: desktop.request })).historyUpdated).toBe(false)
    expect(desktop.bankDownloads).toBe(1)
    expect(await phone.get('SELECT title FROM history_events WHERE wikidata_id = ?', ['Q1'])).toEqual({ title: '事件' })
  })

  it('a phone removed on the computer is marked, so it is asked to pair again', async () => {
    await pairWithDesktop(phone, OFFER, { request: desktop.request })
    desktop.tokens.clear()

    await expect(runSync(phone, { request: desktop.request })).rejects.toThrow('已被移除')

    expect(await getPairing(phone)).toMatchObject({ revoked: true, lastSync: { ok: false } })
  })
})
