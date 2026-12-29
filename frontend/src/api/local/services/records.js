import { now, today as currentDay } from '../time'
import { requireModule, ValidationError } from '../validation'
import { afterTraining } from './progress'

const toRecord = (row) => ({
  id: row.id,
  moduleType: row.module_type,
  durationSeconds: row.duration_seconds,
  accuracyRate: row.accuracy_rate,
  avgResponseMs: row.avg_response_ms,
  totalItems: row.total_items,
  mode: row.train_mode,
  score: row.score,
  createdTime: row.created_time,
})

const nonNegativeInt = (value, name, required = true) => {
  if (value == null && !required) return null
  if (!Number.isInteger(value) || value < 0) throw new ValidationError(`${name} 必须是非负整数`)
  return value
}

/** Saves a finished session and updates streak, daily challenge and achievements (backend TrainRecordService.save). */
export async function save(db, request, today = currentDay()) {
  const moduleType = requireModule(request?.moduleType)
  if (typeof request.accuracyRate !== 'number' || Number.isNaN(request.accuracyRate)) {
    throw new ValidationError('accuracyRate 必须是数字')
  }
  const values = [
    moduleType,
    nonNegativeInt(request.durationSeconds, 'durationSeconds'),
    Math.max(0, Math.min(1, request.accuracyRate)),
    nonNegativeInt(request.avgResponseMs, 'avgResponseMs', false),
    nonNegativeInt(request.totalItems, 'totalItems'),
    request.mode ?? 'PRACTICE',
    nonNegativeInt(request.score, 'score', false),
    now(),
  ]
  return db.transaction(async tx => {
    const { lastId } = await tx.run(
      `INSERT INTO train_records (module_type, duration_seconds, accuracy_rate, avg_response_ms, total_items, train_mode, score, created_time)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      values)
    const saved = toRecord(await tx.get('SELECT * FROM train_records WHERE id = ?', [lastId]))
    await afterTraining(tx, saved, today)
    return saved
  })
}

export async function getRecent(db, module, limit) {
  const rows = module
    ? await db.all('SELECT * FROM train_records WHERE module_type = ? ORDER BY created_time DESC, id DESC LIMIT ?', [module, limit])
    : await db.all('SELECT * FROM train_records ORDER BY created_time DESC, id DESC LIMIT ?', [limit])
  return rows.map(toRecord)
}
