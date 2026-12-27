import { api } from '../api'
import { CARD_KEYS, normalizeCardKey } from '../utils/cards'

// Code systems trained with the shared flash-card trainer and config table (components/codes).
// Items are normalised to { key, name, hint, weight }; each system maps them to its own API fields.

/** Entries of an imported JSON: an array of objects or a { key: name | { name, hint } } map. */
function parseEntries(raw, { keyFields, nameFields }) {
  const parsed = JSON.parse(raw)
  const pick = (obj, fields) => fields.map(f => obj?.[f]).find(v => v != null)
  const entries = Array.isArray(parsed)
    ? parsed.map(item => ({ key: pick(item, keyFields), value: item }))
    : Object.entries(parsed).map(([key, value]) => ({ key, value }))
  return entries.map(({ key, value }) => ({
    key,
    name: String((typeof value === 'string' ? value : pick(value, nameFields)) ?? ''),
    hint: String((typeof value === 'string' ? '' : pick(value, ['hint', 'tip', 'memo'])) ?? ''),
  }))
}

export const OBJECT_CODES = {
  id: 'object',
  moduleType: 'OBJECT',
  keyKind: 'number',
  title: '物品编码',
  keyLabel: '编号',
  nameLabel: '物品',
  exportFile: 'object-codes.json',
  importTemplate: `[
  {"numberString": "00", "objectName": "铃铛", "hint": "铃铛摇一摇"},
  {"numberString": "01", "objectName": "烟斗", "hint": ""},
  {"numberString": "02", "objectName": "恩人", "hint": ""},
  {"numberString": "03", "objectName": "扇子", "hint": ""},
  {"numberString": "04", "objectName": "司机", "hint": ""}
]`,
  importShorthand: '{"00":"铃铛","01":"烟斗"}',
  weightsUrl: '/api/objects/weights',
  load: async () => (await api.getObjectAll()).map(c => ({ key: c.numberString, name: c.objectName, hint: c.hint, weight: c.weight })),
  update: async (key, { name, hint }) => {
    const c = await api.putObject(key, { objectName: name, hint })
    return { key: c.numberString, name: c.objectName, hint: c.hint, weight: c.weight }
  },
  weightsPayload: updates => updates.map(u => ({ numberString: u.key, delta: u.delta })),
  postWeights: updates => api.postObjectWeights(OBJECT_CODES.weightsPayload(updates)),
  postReview: results => api.postObjectReview(results.map(r => ({ numberString: r.key, rating: r.rating, responseMs: r.responseMs }))),
  parseImport: raw => parseEntries(raw, { keyFields: ['numberString', 'number'], nameFields: ['objectName', 'object', 'name'] })
    .map(i => ({ ...i, key: String(i.key ?? '').padStart(2, '0') }))
    .filter(i => /^\d{2}$/.test(i.key) && i.name),
  postImport: items => api.postObjectImport(items.map(i => ({ numberString: i.key, objectName: i.name, hint: i.hint }))),
  exportItem: c => ({ numberString: c.key, objectName: c.name, hint: c.hint || '' }),
}

export const CARD_CODES = {
  id: 'cardCode',
  moduleType: 'CARD_CODE',
  keyKind: 'card',
  title: '扑克编码',
  keyLabel: '牌',
  nameLabel: '形象',
  exportFile: 'card-codes.json',
  importTemplate: `[
  {"cardKey": "SA", "imageName": "筷子", "hint": "♠A → 11"},
  {"cardKey": "H2", "imageName": "鳄鱼", "hint": "♥2 → 22"},
  {"cardKey": "C10", "imageName": "三轮车", "hint": "♣10 → 30"},
  {"cardKey": "DK", "imageName": "国王", "hint": ""}
]`,
  importShorthand: '{"♠A":"筷子","♥2":"鳄鱼","SK":"国王"}',
  weightsUrl: '/api/card-codes/weights',
  load: async () => {
    const codes = await api.getCardCodeAll()
    const byKey = new Map(codes.map(c => [c.cardKey, c]))
    // Keep the canonical ♠ ♥ ♣ ♦ / A..K order regardless of the server order
    return CARD_KEYS.filter(k => byKey.has(k)).map(k => {
      const c = byKey.get(k)
      return { key: c.cardKey, name: c.imageName, hint: c.hint, weight: c.weight }
    })
  },
  update: async (key, { name, hint }) => {
    const c = await api.putCardCode(key, { imageName: name, hint })
    return { key: c.cardKey, name: c.imageName, hint: c.hint, weight: c.weight }
  },
  weightsPayload: updates => updates.map(u => ({ cardKey: u.key, delta: u.delta })),
  postWeights: updates => api.postCardCodeWeights(CARD_CODES.weightsPayload(updates)),
  postReview: results => api.postCardCodeReview(results.map(r => ({ cardKey: r.key, rating: r.rating, responseMs: r.responseMs }))),
  parseImport: raw => parseEntries(raw, { keyFields: ['cardKey', 'card', 'key'], nameFields: ['imageName', 'image', 'name'] })
    .map(i => ({ ...i, key: normalizeCardKey(i.key) }))
    .filter(i => i.key && i.name),
  postImport: items => api.postCardCodeImport(items.map(i => ({ cardKey: i.key, imageName: i.name, hint: i.hint }))),
  exportItem: c => ({ cardKey: c.key, imageName: c.name, hint: c.hint || '' }),
}
