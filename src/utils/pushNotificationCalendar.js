/** Calendar helpers for the Push Notifications "Calendar" tab. */

import { DAYS_BACK_STEP, todayYmd } from '@/utils/lastTime'

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Days of history shown before the window's anchor day. */
export const WINDOW_DAYS = DAYS_BACK_STEP

/** Badge colors, picked by reminder id so each reminder keeps its color. */
const PALETTE = [
  '#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c',
  '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#ca8a04',
  '#0d9488', '#be123c', '#7c3aed', '#059669', '#c2410c',
]

export function colorForId(id) {
  const n = Math.abs(Number(id) || 0)
  return PALETTE[n % PALETTE.length]
}

function parseYmd(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function toYmd(date) {
  return todayYmd(date)
}

export function addDays(ymd, days) {
  const d = parseYmd(ymd)
  d.setDate(d.getDate() + days)
  return toYmd(d)
}

/** Sunday on or before ymd. */
export function startOfWeek(ymd) {
  return addDays(ymd, -parseYmd(ymd).getDay())
}

/** Saturday on or after ymd. */
export function endOfWeek(ymd) {
  return addDays(ymd, 6 - parseYmd(ymd).getDay())
}

/** First 10 chars of a MySQL date/datetime, or '' if it isn't one. */
export function dateOnly(value) {
  const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

/** The day a reminder sits on: last confirmed, falling back to when it was created. */
export function reminderDate(reminder) {
  return dateOnly(reminder.last_confirmed) || dateOnly(reminder.created_at)
}

/** Visible range for a given offset into the past. */
export function calendarRange(daysBack, today = todayYmd()) {
  const anchor = addDays(today, -daysBack)
  return {
    start: startOfWeek(addDays(anchor, -WINDOW_DAYS)),
    end: endOfWeek(addDays(anchor, 7)),
  }
}

/** daysBack value whose window contains ymd (0 when it's already in the current window). */
export function daysBackFor(ymd, today = todayYmd()) {
  const { start } = calendarRange(0, today)
  if (ymd >= start) return 0
  const gap = Math.round((parseYmd(start) - parseYmd(ymd)) / 86400000)
  return Math.ceil(gap / DAYS_BACK_STEP) * DAYS_BACK_STEP
}

/**
 * Weeks shaped like the Last Time I calendar:
 * [{ days: [{ date, is_today, day_of_week, day_of_month, month_label, items }] }]
 */
export function buildWeeks(start, end, reminders, today = todayYmd()) {
  const byDate = new Map()
  for (const reminder of reminders) {
    const date = reminderDate(reminder)
    if (!date || date < start || date > end) continue
    if (!byDate.has(date)) byDate.set(date, [])
    byDate.get(date).push(reminder)
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => String(a.task_name).localeCompare(String(b.task_name)))
  }

  const weeks = []
  let week = null
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const d = parseYmd(date)
    if (d.getDay() === 0 || !week) {
      week = { days: [] }
      weeks.push(week)
    }
    const dayOfMonth = d.getDate()
    week.days.push({
      date,
      is_today: date === today,
      day_of_week: d.getDay(),
      day_of_month: dayOfMonth,
      month_label: dayOfMonth === 1 || date === start ? MONTH_SHORT[d.getMonth()] : '',
      items: byDate.get(date) || [],
    })
  }
  return weeks
}
