const DAYS_AHEAD = 5
const FIRST_PAYCHECK_LAST_DAY = 12
const FIFTEENTH_PAYCHECK_LAST_DAY = 26

/** Payday lands on the Friday before when the day is a weekend. */
function payday(year, month, day) {
  const date = new Date(year, month, day)
  const weekday = date.getDay()
  if (weekday === 6) date.setDate(date.getDate() - 1)
  if (weekday === 0) date.setDate(date.getDate() - 2)
  return date
}

function toIso(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * Five days from today, but no later than the 12th in the 1st paycheck (paid at the
 * end of the month) or the 26th in the 15th paycheck. Once that day has passed, the
 * day before payday: the 14th or the 2nd to last of the month, or earlier when a
 * weekend moves payday up.
 */
export function defaultExpenseDate(now = new Date()) {
  const year = now.getFullYear()
  const month = now.getMonth()
  const today = new Date(year, month, now.getDate())
  const midPayday = payday(year, month, 15)
  const endPayday = payday(year, month + 1, 0)

  let limit = new Date(year, month, FIRST_PAYCHECK_LAST_DAY)
  let nextPayday = midPayday
  if (today >= endPayday) {
    limit = new Date(year, month + 1, FIRST_PAYCHECK_LAST_DAY)
    nextPayday = payday(year, month + 1, 15)
  } else if (today >= midPayday) {
    limit = new Date(year, month, FIFTEENTH_PAYCHECK_LAST_DAY)
    nextPayday = endPayday
  }

  if (today > limit) {
    return toIso(
      new Date(nextPayday.getFullYear(), nextPayday.getMonth(), nextPayday.getDate() - 1)
    )
  }
  const ahead = new Date(year, month, now.getDate() + DAYS_AHEAD)
  return toIso(ahead > limit ? limit : ahead)
}
