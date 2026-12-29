// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { createSqlJsDriver } from './db/sqljsDriver'
import { createDatabase, countRows } from './db/database'
import { initDatabase } from './db'
import { addDays, today } from './time'
import * as records from './services/records'
import * as progress from './services/progress'
import * as stats from './services/stats'

// Ported from backend TrainRecordServiceTest (streak, daily challenge, achievements)
let db
beforeEach(async () => {
  db = await initDatabase(createDatabase(await createSqlJsDriver()))
})

const TODAY = today()
const record = (moduleType, accuracyRate, extra = {}) =>
  records.save(db, { moduleType, durationSeconds: 60, accuracyRate, totalItems: 20, ...extra }, TODAY)
const givenStreak = (last, current, longest) =>
  db.run('INSERT INTO streak_records (last_train_date, current_streak, longest_streak) VALUES (?, ?, ?)', [last, current, longest])
const streak = () => db.get('SELECT last_train_date, current_streak, longest_streak FROM streak_records')
const achievement = async (key) => (await progress.listAchievements(db)).find(a => a.key === key)

describe('streak', () => {
  it('starts at one, ignores a second training the same day and grows on consecutive days', async () => {
    await record('PAO', 0.8)
    await record('WORDS', 0.8)
    expect(await streak()).toEqual({ last_train_date: TODAY, current_streak: 1, longest_streak: 1 })
  })

  it('continues from yesterday and resets after a missed day, keeping the longest', async () => {
    await givenStreak(addDays(TODAY, -1), 3, 3)
    await record('PAO', 0.8)
    expect(await streak()).toEqual(expect.objectContaining({ current_streak: 4, longest_streak: 4 }))

    await db.run('UPDATE streak_records SET last_train_date = ?, current_streak = 5, longest_streak = 7', [addDays(TODAY, -3)])
    await record('PAO', 0.8)
    expect(await streak()).toEqual(expect.objectContaining({ current_streak: 1, longest_streak: 7 }))
  })

  it('reports a broken streak as zero without changing data, and yesterday’s as alive', async () => {
    await givenStreak(addDays(TODAY, -3), 5, 7)
    expect(await progress.getStreak(db, TODAY)).toEqual({ currentStreak: 0, longestStreak: 7, lastTrainDate: addDays(TODAY, -3) })
    expect((await streak()).current_streak).toBe(5)

    await db.run('UPDATE streak_records SET last_train_date = ?, current_streak = 4', [addDays(TODAY, -1)])
    expect((await progress.getStreak(db, TODAY)).currentStreak).toBe(4)
  })
})

describe('daily challenge', () => {
  it('follows the same rotation as the backend', () => {
    expect(progress.moduleFor('2026-01-01')).toBe('WORDS')
    expect(progress.moduleFor('2026-01-05')).toBe('NUMBERS')
  })

  it('counts attempts and bests of today’s challenge module only', async () => {
    const todays = progress.moduleFor(TODAY)
    await record(todays, 0.5)
    await record(todays, 0.9, { durationSeconds: 42 })
    await record('TEXT', 1.0)

    expect(await progress.getOrCreateChallenge(db, TODAY)).toEqual(expect.objectContaining({
      challengeDate: TODAY, moduleType: todays, attempts: 2, bestAccuracy: 0.9, bestTimeSeconds: 42,
    }))
    expect((await progress.challengeHistory(db)).map(c => c.challengeDate)).toEqual([TODAY])
  })
})

describe('achievements', () => {
  it('ten perfect sessions unlock 完美主义者', async () => {
    for (let i = 0; i < 9; i++) await record('PAO', 1.0)
    expect(await achievement('perfect_10')).toEqual(expect.objectContaining({ unlocked: false, progress: 9 }))

    await record('PAO', 1.0)
    expect(await achievement('perfect_10')).toEqual(expect.objectContaining({ unlocked: true, unlockedTime: expect.any(String) }))
  })

  it('streak achievements track the longest streak; refreshing is idempotent', async () => {
    await givenStreak(addDays(TODAY, -1), 6, 6)
    await record('PAO', 0.5)
    expect((await achievement('streak_7')).unlocked).toBe(true)
    expect((await achievement('streak_30')).progress).toBe(7)

    const first = (await achievement('streak_7')).unlockedTime
    await progress.refreshAchievements(db, TODAY)
    expect((await achievement('streak_7')).unlockedTime).toBe(first)
    expect(await countRows(db, 'achievements')).toBe(5)
  })
})

describe('dashboard statistics', () => {
  it('summarises recent training per module and day, with personal bests', async () => {
    await record('PAO', 0.5, { avgResponseMs: 1000 })
    await record('PAO', 1.0, { avgResponseMs: 3000 })
    await record('NUMBERS', 0.8, { mode: 'COMPETITION', score: 120 })
    await record('NUMBERS', 0.9, { mode: 'COMPETITION', score: 160 })
    await db.run("INSERT INTO train_records (module_type, duration_seconds, accuracy_rate, total_items, created_time) VALUES ('PAO', 1, 1, 1, '2020-01-01T00:00:00')")

    const summary = await stats.summary(db, 30)
    expect(summary.totalSessions).toBe(4)
    expect(summary.modules).toEqual(expect.arrayContaining([
      { moduleType: 'PAO', sessions: 2, avgAccuracy: 0.75, avgResponseMs: 2000 },
      { moduleType: 'NUMBERS', sessions: 2, avgAccuracy: expect.closeTo(0.85, 9), avgResponseMs: 0 },
    ]))
    expect(summary.heatmap).toEqual({ [TODAY]: 4 })

    expect(await stats.trend(db, 30, 'PAO')).toEqual([{ date: TODAY, sessions: 2, avgAccuracy: 0.75, avgResponseMs: 2000, totalItems: 40 }])

    const best = await stats.bests(db)
    expect(best.PAO).toEqual({ bestAccuracy: 1, bestResponseMs: 1000, totalSessions: 3, totalItems: 41, bestCompetitionScore: null, competitionSessions: 0 })
    expect(best.NUMBERS).toEqual(expect.objectContaining({ bestCompetitionScore: 160, competitionSessions: 2 }))
  })

  it('lists the weakest items by error count', async () => {
    await db.run(`INSERT INTO wrong_items (module_type, item_content, error_count, last_failed_time)
      VALUES ('PAO', '12', 2, '2026-12-01T00:00:00'), ('OBJECT', '07', 5, NULL), ('PAO', '13', 1, NULL)`)

    expect((await stats.weakest(db, 2)).map(w => `${w.moduleType}:${w.itemContent}:${w.errorCount}`)).toEqual(['OBJECT:07:5', 'PAO:12:2'])
    expect((await stats.weakest(db, 10, 'PAO')).map(w => w.itemContent)).toEqual(['12', '13'])
  })
})

describe('competition material', () => {
  it('mixed word lists are mostly concrete nouns with some abstract nouns and verbs, without repeats', async () => {
    const words = await stats.getRandomWords(db, 50, true)
    const categories = new Map((await db.all('SELECT word, category FROM words')).map(r => [r.word, r.category ?? 'CONCRETE']))

    expect(new Set(words).size).toBe(50)
    expect(words.filter(w => categories.get(w) === 'ABSTRACT')).toHaveLength(5)
    expect(words.filter(w => categories.get(w) === 'VERB')).toHaveLength(5)
    expect(await stats.getRandomWords(db, 7, false)).toHaveLength(7)
  })

  it('shuffles a full deck', () => {
    const deck = stats.shuffledDeck()
    expect(deck).toHaveLength(52)
    expect(new Set(deck.map(c => c.id)).size).toBe(52)
    expect(deck[0]).toEqual({ suit: expect.any(String), rank: expect.any(String), id: deck[0].suit + deck[0].rank })
  })
})
