import api from '@/api/client'

export const INCOME_CHANGES_API = {
  list: '/api/income_changes/list.php',
  create: '/api/income_changes/create.php',
  update: '/api/income_changes/update.php',
  delete: '/api/income_changes/delete.php',
}

/** cu_income_change rows, oldest paycheck first. Throws when the request fails. */
export async function fetchIncomeChanges() {
  const { data } = await api.get(INCOME_CHANGES_API.list)
  return (data?.items || []).map((item) => ({
    id: Number(item.id),
    paycheck_date: String(item.paycheck_date),
    income_change: Number(item.income_change) || 0,
  }))
}

/**
 * Total of every change in effect for a paycheck. The 1st and the 15th keep
 * separate running totals: a change dated the 1st only moves later 1sts.
 *
 * @param {Array<{paycheck_date: string, income_change: number}>} changes
 * @param {string} paycheckKey YYYY-MM-DD, day 01 or 15
 */
export function runningIncomeChange(changes, paycheckKey) {
  const day = paycheckKey.slice(8)
  const total = changes
    .filter((c) => c.paycheck_date.slice(8) === day && c.paycheck_date <= paycheckKey)
    .reduce((sum, c) => sum + c.income_change, 0)
  return Math.round(total * 100) / 100
}

/** Identifies a set of changes, to tell when saved results were built from different ones. */
export function incomeChangesSignature(changes) {
  return changes
    .map((c) => `${c.paycheck_date}:${c.income_change}`)
    .sort()
    .join('|')
}

/** "+$200.00" / "-$200.00" */
export function formatChange(value) {
  const n = Number(value) || 0
  const amount = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `${n < 0 ? '-' : '+'}$${amount}`
}

/** "March 1, 2027" */
export function formatPaycheckDate(key) {
  const [year, month, day] = String(key).split('-').map(Number)
  if (!year || !month || !day) return ''
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

/** Every 1st and 15th from monthsBack before this month through monthsAhead after it. */
export function paycheckDateOptions(monthsBack = 12, monthsAhead = 36, now = new Date()) {
  const keys = []
  for (let i = -monthsBack; i <= monthsAhead; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    keys.push(`${prefix}-01`, `${prefix}-15`)
  }
  return keys
}
