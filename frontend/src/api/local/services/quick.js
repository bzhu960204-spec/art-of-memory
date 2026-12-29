/**
 * Quick practice (docs/mobile-app-design.md §7): due spaced-repetition items of every review module, mixed, most
 * overdue / hardest first. Items whose content is gone (deleted card, suspended card, hidden event) are left out, so
 * the due counts on the home tab match what quick practice offers.
 */
export const QUICK_MODULES = ['PAO', 'OBJECT', 'CARD_CODE', 'KNOWLEDGE', 'DATES']

// One SELECT per module with the item's content as front / back / hint (and the event date for history)
const SOURCES = {
  PAO: `SELECT 'PAO' AS module, s.item_key, s.due_date, s.ease_factor,
      p.number_string AS front, p.person || ' · ' || p.action || ' · ' || p.object AS back, NULL AS hint,
      NULL AS year, NULL AS month, NULL AS day
    FROM srs_cards s JOIN pao_codes p ON p.number_string = s.item_key
    WHERE s.module_type = 'PAO' AND s.due_date <= ?`,
  OBJECT: `SELECT 'OBJECT' AS module, s.item_key, s.due_date, s.ease_factor,
      o.number_string AS front, o.object_name AS back, o.hint AS hint, NULL AS year, NULL AS month, NULL AS day
    FROM srs_cards s JOIN object_codes o ON o.number_string = s.item_key
    WHERE s.module_type = 'OBJECT' AND s.due_date <= ?`,
  CARD_CODE: `SELECT 'CARD_CODE' AS module, s.item_key, s.due_date, s.ease_factor,
      c.card_key AS front, c.image_name AS back, c.hint AS hint, NULL AS year, NULL AS month, NULL AS day
    FROM srs_cards s JOIN card_codes c ON c.card_key = s.item_key
    WHERE s.module_type = 'CARD_CODE' AND s.due_date <= ?`,
  KNOWLEDGE: `SELECT 'KNOWLEDGE' AS module, s.item_key, s.due_date, s.ease_factor,
      k.question AS front, k.answer AS back, k.note AS hint, NULL AS year, NULL AS month, NULL AS day
    FROM srs_cards s JOIN knowledge_cards k ON CAST(k.id AS TEXT) = s.item_key AND k.suspended = 0
    WHERE s.module_type = 'KNOWLEDGE' AND s.due_date <= ?`,
  DATES: `SELECT 'DATES' AS module, s.item_key, s.due_date, s.ease_factor,
      h.title AS front, NULL AS back, h.description AS hint, h.event_year AS year, h.event_month AS month, h.event_day AS day
    FROM srs_cards s JOIN history_events h ON h.wikidata_id = s.item_key AND h.status = 'ACTIVE'
    WHERE s.module_type = 'DATES' AND s.due_date <= ?`,
}

/** Due items per module (every quick-practice module listed, also with 0) and their total. */
export async function dueSummary(db, today) {
  const modules = []
  for (const module of QUICK_MODULES) {
    const row = await db.get(`SELECT COUNT(*) AS due FROM (${SOURCES[module]})`, [today])
    modules.push({ module, due: row.due })
  }
  return { total: modules.reduce((sum, m) => sum + m.due, 0), modules }
}

/** Up to `limit` due items of all modules, most overdue then lowest ease first. */
export async function dueItems(db, today, limit) {
  const rows = await db.all(
    `${QUICK_MODULES.map(m => SOURCES[m]).join(' UNION ALL ')} ORDER BY due_date, ease_factor, module, item_key LIMIT ?`,
    [...QUICK_MODULES.map(() => today), limit])
  return rows.map(r => ({
    module: r.module,
    key: r.item_key,
    front: r.front,
    back: r.back,
    hint: r.hint,
    ...(r.module === 'DATES' ? { date: { year: r.year, month: r.month, day: r.day } } : {}),
  }))
}
