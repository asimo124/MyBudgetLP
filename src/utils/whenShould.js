/** Storage and calendar helpers for the "When Should I" page. */

import { WEEKDAY_SHORT, todayYmd } from '@/utils/lastTime'
import { addDays, startOfWeek } from '@/utils/pushNotificationCalendar'

export const WHEN_SHOULD_STORAGE_KEY = 'whenShouldI'

export const DEFAULT_COLOR = '#2563eb'

/* Same window as the Last Time I API: 18 whole weeks, ending the week of today + 91 days. */
const ANCHOR_DAYS_AHEAD = 91
const WEEKS_BEFORE_ANCHOR = 17

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

/**
 * @returns {{
 *   items: Array<{id: string, title: string, color: string, is_recurring: boolean}>,
 *   entries: Array<{id: string, item_id: string, date: string}>,
 * }}
 */
export function loadWhenShould() {
  try {
    const saved = JSON.parse(localStorage.getItem(WHEN_SHOULD_STORAGE_KEY) || 'null')
    const items = (Array.isArray(saved?.items) ? saved.items : [])
      .filter((item) => item?.id && String(item.title || '').trim())
      .map((item) => ({
        id: String(item.id),
        title: String(item.title).trim(),
        color: /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : DEFAULT_COLOR,
        is_recurring: Boolean(item.is_recurring),
      }))
    const ids = new Set(items.map((item) => item.id))
    const entries = (Array.isArray(saved?.entries) ? saved.entries : [])
      .filter((e) => e?.id && ids.has(String(e.item_id)) && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
      .map((e) => ({ id: String(e.id), item_id: String(e.item_id), date: e.date }))
    return { items, entries }
  } catch {
    return { items: [], entries: [] }
  }
}

/** False when the browser refuses the write (private browsing, storage full). */
export function saveWhenShould({ items, entries }) {
  try {
    localStorage.setItem(WHEN_SHOULD_STORAGE_KEY, JSON.stringify({ items, entries }))
    return true
  } catch {
    return false
  }
}

/** False when the browser refuses. */
export function clearWhenShould() {
  try {
    localStorage.removeItem(WHEN_SHOULD_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

/** Entries after putting an item on a day. A non-recurring item leaves every other day. */
export function placeEntry(entries, item, date) {
  const kept = item.is_recurring ? entries : entries.filter((e) => e.item_id !== item.id)
  return [...kept, { id: createId(), item_id: item.id, date }]
}

/** Visible range; a negative daysBack moves the window into the future. */
export function whenShouldRange(daysBack, today = todayYmd()) {
  const lastWeek = startOfWeek(addDays(today, ANCHOR_DAYS_AHEAD - daysBack))
  return { start: addDays(lastWeek, -7 * WEEKS_BEFORE_ANCHOR), end: addDays(lastWeek, 6) }
}

/** Weeks in the shape the Last Time I calendar uses. start must be a Sunday. */
export function buildWhenShouldWeeks({ start, end }, items, entries, today = todayYmd()) {
  const itemsById = new Map(items.map((item) => [item.id, item]))
  const byDate = new Map()
  for (const entry of entries) {
    const item = itemsById.get(entry.item_id)
    if (!item) continue
    if (!byDate.has(entry.date)) byDate.set(entry.date, [])
    byDate.get(entry.date).push({ ...entry, title: item.title, color: item.color })
  }

  const weeks = []
  for (let date = start, i = 0; date <= end; date = addDays(date, 1), i++) {
    const dayOfWeek = i % WEEKDAY_SHORT.length
    if (dayOfWeek === 0) weeks.push({ days: [] })
    const dayOfMonth = Number(date.slice(8))
    weeks[weeks.length - 1].days.push({
      date,
      is_today: date === today,
      day_of_week: dayOfWeek,
      day_of_month: dayOfMonth,
      month_label: i === 0 || dayOfMonth === 1 ? MONTH_SHORT[Number(date.slice(5, 7)) - 1] : '',
      items: byDate.get(date) || [],
    })
  }
  return weeks
}
