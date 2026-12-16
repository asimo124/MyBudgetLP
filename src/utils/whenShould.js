/** Storage and calendar helpers for the "When Should I" page. */

import { WEEKDAY_SHORT, todayYmd } from '@/utils/lastTime'
import { addDays, startOfWeek } from '@/utils/pushNotificationCalendar'

export const WHEN_SHOULD_STORAGE_KEY = 'whenShouldI'

/** Colors a todo item can have: the ones Last Time I uses, most used first. */
export const ITEM_COLORS = [
  { hex: '#1de9b6', name: 'Teal' },
  { hex: '#ff0266', name: 'Pink' },
  { hex: '#ff7043', name: 'Orange' },
  { hex: '#7e57c2', name: 'Purple' },
  { hex: '#40c4ff', name: 'Light blue' },
  { hex: '#ffc412', name: 'Yellow' },
  { hex: '#000000', name: 'Black' },
  { hex: '#007bff', name: 'Blue' },
]

/* Same window as the Last Time I API: 18 whole weeks, ending the week of today + 91 days. */
const ANCHOR_DAYS_AHEAD = 91
const WEEKS_BEFORE_ANCHOR = 17

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Items with one put at a 1-based position; a blank or too-large position means last. */
export function placeItem(items, item, position) {
  const rest = items.filter((existing) => existing.id !== item.id)
  const wanted = Math.round(Number(position)) || rest.length + 1
  const index = Math.min(Math.max(wanted, 1), rest.length + 1) - 1
  return [...rest.slice(0, index), item, ...rest.slice(index)]
}

/** First color no item has; once all are taken, the least used one. */
export function nextColor(items) {
  const uses = (hex) => items.filter((item) => item.color === hex).length
  return ITEM_COLORS.map((c) => c.hex).reduce((best, hex) => (uses(hex) < uses(best) ? hex : best))
}

export function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

/**
 * Keeps only the valid items and entries of saved or pasted data. Items stay in
 * the user's sort order.
 *
 * @returns {{
 *   items: Array<{id: string, title: string, color: string, is_recurring: boolean}>,
 *   entries: Array<{id: string, item_id: string, date: string}>,
 * }}
 */
function cleanWhenShould(data) {
  const items = (Array.isArray(data?.items) ? data.items : [])
    .filter((item) => item?.id && String(item.title || '').trim())
    .map((item) => ({
      id: String(item.id),
      title: String(item.title).trim(),
      color: /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : ITEM_COLORS[0].hex,
      is_recurring: Boolean(item.is_recurring),
    }))
  const ids = new Set(items.map((item) => item.id))
  const entries = (Array.isArray(data?.entries) ? data.entries : [])
    .filter((e) => e?.id && ids.has(String(e.item_id)) && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .map((e) => ({ id: String(e.id), item_id: String(e.item_id), date: e.date }))
  return { items, entries }
}

export function loadWhenShould() {
  try {
    return cleanWhenShould(JSON.parse(localStorage.getItem(WHEN_SHOULD_STORAGE_KEY) || 'null'))
  } catch {
    return cleanWhenShould(null)
  }
}

/** The JSON that parseWhenShouldImport reads back in another browser. */
export function exportWhenShould({ items, entries }) {
  return JSON.stringify({ items, entries }, null, 2)
}

/** Throws an Error with a message for the user when the text can't be imported. */
export function parseWhenShouldImport(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error("That isn't valid JSON. Copy the whole export and paste it again.")
  }
  const clean = cleanWhenShould(data)
  if (!clean.items.length) throw new Error('No todo items found in that JSON.')
  return clean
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
