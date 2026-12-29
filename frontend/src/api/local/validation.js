/** A rejected request, reported like a backend 400 response. */
export class ValidationError extends Error {}

export function requireModule(module) {
  if (!MODULE_TYPE_NAMES.has(module)) throw new ValidationError(`未知的训练模块：${module}`)
  return module
}

/** Same rules as the backend ReviewItem record. */
export function validateReviewItems(items) {
  if (!Array.isArray(items)) throw new ValidationError('复习结果格式错误')
  for (const item of items) {
    if (!/^\d{2}$/.test(item?.numberString ?? '')) throw new ValidationError(`编号格式错误：${item?.numberString}`)
    if (![1, 2, 3].includes(item.rating)) throw new ValidationError(`评分必须是 1–3：${item.rating}`)
  }
  return items
}

export function checkLimit(limit, max) {
  if (!Number.isInteger(limit) || limit < 1 || limit > max) throw new ValidationError(`数量必须在 1–${max} 之间`)
  return limit
}

// Must match backend com.memory.common.ModuleType
export const MODULE_TYPE_NAMES = new Set([
  'PAO', 'OBJECT', 'WORDS', 'CARDS', 'NUMBERS', 'NUM_MEMORY', 'NAMES', 'TEXT', 'BINARY', 'DATES', 'SPOKEN', 'IMAGES',
  'CARD_CODE', 'BINARY_CODE', 'WARMUP', 'KNOWLEDGE',
])
