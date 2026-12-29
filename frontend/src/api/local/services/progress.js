import { addDays, now } from '../time'

/**
 * Streak, daily challenge and achievements, ported from the backend StreakService, DailyChallengeService and
 * AchievementService. They are updated whenever a training record is saved (records.save), as on the desktop.
 */

// ---- streak ----

async function storedStreak(db) {
  return db.get('SELECT * FROM streak_records ORDER BY id LIMIT 1')
}

/** Registers a training on the given day and updates current / longest streak. */
export async function recordTraining(db, day) {
  const streak = await storedStreak(db)
  const last = streak?.last_train_date ?? null
  if (last != null && day <= last) return
  const current = last != null && last === addDays(day, -1) ? (streak.current_streak ?? 0) + 1 : 1
  const longest = Math.max(streak?.longest_streak ?? 0, current)
  if (streak) {
    await db.run('UPDATE streak_records SET last_train_date = ?, current_streak = ?, longest_streak = ? WHERE id = ?',
      [day, current, longest, streak.id])
  } else {
    await db.run('INSERT INTO streak_records (last_train_date, current_streak, longest_streak) VALUES (?, ?, ?)',
      [day, current, longest])
  }
}

/** Current streak as of `today`; a streak broken by a missed day is reported as 0 without modifying data. */
export async function getStreak(db, today) {
  const streak = await storedStreak(db)
  if (!streak) return { currentStreak: 0, longestStreak: 0, lastTrainDate: null }
  const last = streak.last_train_date
  const alive = last != null && last >= addDays(today, -1)
  return { currentStreak: alive ? streak.current_streak : 0, longestStreak: streak.longest_streak, lastTrainDate: last }
}

// ---- daily challenge ----

// Order must stay as on the backend (ModuleType.DAILY_CHALLENGE_ROTATION) so both apps pick the same module per day
const ROTATION = ['NUMBERS', 'WORDS', 'CARDS', 'PAO', 'OBJECT']

function dayOfYear(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1
}

const epochDay = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}

export function moduleFor(isoDate) {
  return ROTATION[dayOfYear(isoDate) % ROTATION.length]
}

const challengeView = (r) => ({
  id: r.id,
  challengeDate: r.challenge_date,
  moduleType: r.module_type,
  seed: r.seed,
  bestAccuracy: r.best_accuracy,
  bestTimeSeconds: r.best_time_seconds,
  attempts: r.attempts,
})

export async function getOrCreateChallenge(db, date) {
  let row = await db.get('SELECT * FROM daily_challenges WHERE challenge_date = ?', [date])
  if (!row) {
    await db.run('INSERT INTO daily_challenges (challenge_date, module_type, seed, attempts) VALUES (?, ?, ?, 0)',
      [date, moduleFor(date), epochDay(date)])
    row = await db.get('SELECT * FROM daily_challenges WHERE challenge_date = ?', [date])
  }
  return challengeView(row)
}

/** Counts the record towards the challenge of its day if it was trained in the challenge module. */
export async function recordChallengeResult(db, record, date) {
  const challenge = await getOrCreateChallenge(db, date)
  if (challenge.moduleType !== record.moduleType) return
  const bestAccuracy = challenge.bestAccuracy == null || record.accuracyRate > challenge.bestAccuracy
    ? record.accuracyRate : challenge.bestAccuracy
  const seconds = record.durationSeconds
  const bestTime = seconds > 0 && (challenge.bestTimeSeconds == null || seconds < challenge.bestTimeSeconds)
    ? seconds : challenge.bestTimeSeconds
  await db.run('UPDATE daily_challenges SET attempts = ?, best_accuracy = ?, best_time_seconds = ? WHERE id = ?',
    [challenge.attempts + 1, bestAccuracy, bestTime, challenge.id])
}

export async function challengeHistory(db) {
  return (await db.all('SELECT * FROM daily_challenges ORDER BY challenge_date DESC LIMIT 10')).map(challengeView)
}

// ---- achievements ----

const DEFINITIONS = [
  { key: 'streak_7', name: '周练达人', description: '连续训练7天', icon: '🔥', target: 7, metric: 'LONGEST_STREAK' },
  { key: 'streak_30', name: '月练大师', description: '连续训练30天', icon: '💪', target: 30, metric: 'LONGEST_STREAK' },
  { key: 'perfect_10', name: '完美主义者', description: '获得10次满分', icon: '⭐', target: 10, metric: 'PERFECT_SESSIONS' },
  { key: 'sessions_50', name: '坚持不懈', description: '完成50次训练', icon: '🎯', target: 50, metric: 'TOTAL_SESSIONS' },
  { key: 'sessions_200', name: '记忆大师', description: '完成200次训练', icon: '🏆', target: 200, metric: 'TOTAL_SESSIONS' },
]

/** Recomputes progress of every achievement from training data and unlocks newly reached ones. */
export async function refreshAchievements(db, today) {
  const values = {
    LONGEST_STREAK: (await getStreak(db, today)).longestStreak,
    PERFECT_SESSIONS: (await db.get('SELECT COUNT(*) AS n FROM train_records WHERE accuracy_rate >= 1.0')).n,
    TOTAL_SESSIONS: (await db.get('SELECT COUNT(*) AS n FROM train_records')).n,
  }
  const stored = new Map((await db.all('SELECT * FROM achievements')).map(a => [a.achievement_key, a]))
  for (const def of DEFINITIONS) {
    const row = stored.get(def.key)
    const progress = Math.max(row?.progress ?? 0, values[def.metric])
    const unlocked = row?.unlocked_time ?? (progress >= def.target ? now() : null)
    if (row) {
      await db.run('UPDATE achievements SET target = ?, progress = ?, unlocked_time = ? WHERE id = ?',
        [def.target, progress, unlocked, row.id])
    } else {
      await db.run('INSERT INTO achievements (achievement_key, unlocked_time, progress, target) VALUES (?, ?, ?, ?)',
        [def.key, unlocked, progress, def.target])
    }
  }
}

export async function listAchievements(db) {
  const stored = new Map((await db.all('SELECT * FROM achievements')).map(a => [a.achievement_key, a]))
  return DEFINITIONS.map(({ key, name, description, icon, target }) => {
    const row = stored.get(key)
    return {
      key, name, description, icon, target,
      progress: row?.progress ?? 0,
      unlocked: row?.unlocked_time != null,
      unlockedTime: row?.unlocked_time ?? null,
    }
  })
}

/** What saving a training record triggers (backend TrainRecordService.save). */
export async function afterTraining(db, record, today) {
  await recordTraining(db, today)
  await recordChallengeResult(db, record, today)
  await refreshAchievements(db, today)
}
