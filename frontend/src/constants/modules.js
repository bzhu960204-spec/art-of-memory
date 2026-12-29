// Single source of truth for module metadata used across the app.
// Tailwind only generates classes that appear literally in source, so colour classes are spelled out in full.

/** Training-record module types (must match backend com.memory.common.ModuleType). `route` is the page to train it. */
export const MODULE_TYPES = {
  PAO: { label: '数字编码', route: 'pao', icon: '🔢', text: 'text-cyan-400', bar: 'bg-cyan-500' },
  OBJECT: { label: '物品编码', route: 'object', icon: '🎯', text: 'text-green-400', bar: 'bg-green-500' },
  WORDS: { label: '随机词汇', route: 'words', icon: '📝', text: 'text-purple-400', bar: 'bg-purple-500' },
  CARDS: { label: '扑克记忆', route: 'cards', icon: '🃏', text: 'text-pink-400', bar: 'bg-pink-500' },
  NUMBERS: { label: '快速/马拉松数字', route: 'numbers', icon: '⚡', text: 'text-yellow-400', bar: 'bg-yellow-500' },
  NUM_MEMORY: { label: '数字冲刺', route: 'numbers', icon: '🧠', text: 'text-orange-400', bar: 'bg-orange-500' },
  NAMES: { label: '人脸名字', route: 'names', icon: '👤', text: 'text-rose-400', bar: 'bg-rose-500' },
  TEXT: { label: '文章段落', route: 'textMemory', icon: '📖', text: 'text-emerald-400', bar: 'bg-emerald-500' },
  BINARY: { label: '二进制', route: 'binary', icon: '🎲', text: 'text-indigo-400', bar: 'bg-indigo-500' },
  DATES: { label: '历史日期', route: 'dates', icon: '📅', text: 'text-amber-400', bar: 'bg-amber-500' },
  SPOKEN: { label: '听记数字', route: 'spoken', icon: '🔊', text: 'text-sky-400', bar: 'bg-sky-500' },
  IMAGES: { label: '抽象图形', route: 'images', icon: '🌀', text: 'text-teal-400', bar: 'bg-teal-500' },
  CARD_CODE: { label: '扑克编码', route: 'cardCode', icon: '🎴', text: 'text-red-400', bar: 'bg-red-500' },
  BINARY_CODE: { label: '二进制编码', route: 'binaryCode', icon: '💡', text: 'text-lime-400', bar: 'bg-lime-500' },
  WARMUP: { label: '工作记忆热身', route: 'warmup', icon: '🧩', text: 'text-fuchsia-400', bar: 'bg-fuchsia-500' },
  KNOWLEDGE: { label: '知识卡片', route: 'knowledge', icon: '🗂️', text: 'text-violet-400', bar: 'bg-violet-500' },
}

const FALLBACK = { icon: '🎯', text: 'text-gray-400', bar: 'bg-gray-500' }

export function moduleTypeInfo(type) {
  return MODULE_TYPES[type] ?? { ...FALLBACK, label: type }
}

/**
 * Sidebar navigation entries, in display order within their `group` (see NAV_GROUPS). `id` is also the URL hash route.
 * `hidden` entries are left out of the sidebar but their route still works and their history stays in the stats.
 * `hasConfig` entries also have an `<id>/config` page for editing their codes.
 */
export const NAV_ITEMS = [
  { id: 'dashboard', name: '训练仪表盘', icon: '📊', desc: 'Analytics Dashboard', group: 'stats' },
  { id: 'challenge', name: '挑战与成就', icon: '🏆', desc: 'Challenge & Achievements', group: 'stats' },
  { id: 'pao', name: '数字编码大师', icon: '🔢', desc: 'PAO System', group: 'codes' },
  { id: 'object', name: '物品编码系统', icon: '🎯', desc: 'Object System 00-99', hasConfig: true, group: 'codes' },
  { id: 'cardCode', name: '扑克编码', icon: '🎴', desc: 'Card Images', hasConfig: true, group: 'codes' },
  { id: 'binaryCode', name: '二进制编码', icon: '💡', desc: 'Binary → Digit', group: 'codes' },
  { id: 'numbers', name: '数字记忆', icon: '⚡', desc: 'Speed / Marathon / Sprint', group: 'events' },
  // Merged into the numbers page as the "sprint" tab (M5); route kept for old links
  { id: 'numMemory', name: '数字记忆训练', icon: '🧠', desc: 'Number Memory', hidden: true, group: 'events' },
  { id: 'spoken', name: '听记数字', icon: '🔊', desc: 'Spoken Numbers', group: 'events' },
  { id: 'cards', name: '扑克记忆', icon: '🃏', desc: 'Speed / Marathon Cards', group: 'events' },
  { id: 'words', name: '随机词汇', icon: '📝', desc: 'Random Words', group: 'events' },
  { id: 'binary', name: '二进制数字', icon: '🎲', desc: 'Binary Digits', group: 'events' },
  { id: 'images', name: '抽象图形', icon: '🌀', desc: 'Abstract Images', group: 'events' },
  // Abstract SVG "faces" do not train face memory; hidden until rebuilt with real photos (M8)
  { id: 'names', name: '人脸名字配对', icon: '👤', desc: 'Names & Faces', hidden: true, group: 'events' },
  { id: 'dates', name: '历史重要事件', icon: '📅', desc: 'Historic Events', group: 'knowledge' },
  { id: 'knowledge', name: '知识卡片', icon: '🗂️', desc: 'Q&A Flashcards', group: 'knowledge' },
  { id: 'warmup', name: '工作记忆热身', icon: '🧩', desc: 'N-back / Corsi', group: 'warmup' },
  { id: 'palace', name: '记忆宫殿', icon: '🏛️', desc: 'Memory Palace Loci', group: 'tools' },
  // Desktop only (App.jsx DESKTOP_PAGES); not in the phone's MOBILE_PLAN
  { id: 'phoneSync', name: '手机同步', icon: '📲', desc: 'Sync with the Phone App', group: 'tools' },
  // Not a competition event; hidden (M4)
  { id: 'textMemory', name: '文章段落记忆', icon: '📖', desc: 'Text Memory', hidden: true, group: 'tools' },
]

/** Sidebar sections, in display order. */
export const NAV_GROUPS = [
  { id: 'stats', name: '统计' },
  { id: 'codes', name: '编码基础' },
  { id: 'events', name: '比赛项目' },
  { id: 'knowledge', name: '知识记忆' },
  { id: 'warmup', name: '脑力热身' },
  { id: 'tools', name: '工具' },
]

export const VISIBLE_NAV_ITEMS = NAV_ITEMS.filter(item => !item.hidden)

/** Visible entries per sidebar section; sections without visible entries are left out. */
export const NAV_SECTIONS = NAV_GROUPS
  .map(group => ({ ...group, items: VISIBLE_NAV_ITEMS.filter(item => item.group === group.id) }))
  .filter(section => section.items.length > 0)
