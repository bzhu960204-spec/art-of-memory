import { NAV_ITEMS } from '../constants/modules'

/**
 * Release plan of the mobile app (docs/mobile-app-design.md §1.3 and §9): route → 'ready' once its local api is
 * ported, otherwise the milestone that brings it. Modules missing here are not offered on the phone.
 */
export const MOBILE_PLAN = {
  pao: 'ready',
  object: 'ready',
  cardCode: 'ready',
  knowledge: 'ready',
  dates: 'ready',
  dashboard: 'ready',
  challenge: 'ready',
  numbers: 'ready',
  cards: 'ready',
  binary: 'ready',
  words: 'ready',
  warmup: 'ready',
  palace: 'ready',
}

export const TABS = [
  { id: 'today', name: '今日', icon: '☀️' },
  { id: 'train', name: '训练', icon: '🏋️' },
  { id: 'library', name: '知识库', icon: '📚' },
  { id: 'me', name: '我的', icon: '👤' },
]

export const TAB_IDS = new Set(TABS.map(t => t.id))

/** Pages that only exist in the phone app: route → title and the tab their back button returns to. */
export const MOBILE_PAGES = {
  backup: { name: '导入 / 导出', tab: 'me' },
  desktopSync: { name: '电脑同步', tab: 'me' },
  quick: { name: '快速练习', tab: 'today' },
  settings: { name: '设置', tab: 'me' },
}

// Sidebar group (constants/modules.js) → the tab that lists its modules
const TAB_OF_GROUP = { stats: 'me', codes: 'train', events: 'train', warmup: 'train', knowledge: 'library', tools: 'library' }

const ITEM_BY_ID = new Map(NAV_ITEMS.map(item => [item.id, item]))

export function navItem(route) {
  return ITEM_BY_ID.get(route.split('/')[0])
}

/** The tab a module page belongs to: where its back button returns to. */
export function tabOfRoute(route) {
  return MOBILE_PAGES[route]?.tab ?? TAB_OF_GROUP[navItem(route)?.group] ?? 'today'
}

/** Mobile modules of the given sidebar groups, in sidebar order, with their release status. */
export function mobileModules(groups) {
  return NAV_ITEMS
    .filter(item => groups.includes(item.group) && MOBILE_PLAN[item.id])
    .map(item => ({ ...item, status: MOBILE_PLAN[item.id] }))
}
