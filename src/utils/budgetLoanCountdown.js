import {
  compareByMilestone,
  roundMoney,
  towardOriginalBalancePercent,
} from '@/utils/loanCountdown'

function keyToDate(key) {
  const [year, month, day] = String(key || '').split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function paycheckMonth(key) {
  return String(key || '').slice(0, 7)
}

/**
 * Snowball the cu_loan balances using each Budget Progress paycheck's disposable.
 *
 * - Loans are paid in milestone_order (0 = last), one at a time.
 * - Leftover from a paid-off loan rolls onto the next loan in the same paycheck.
 * - Each month, unpaid loans drop by amount_to_principal (the minimum payment the
 *   bills already cover), applied on the first paycheck of that month.
 * - Once a loan is paid off, its min_payment is freed: half is added to every
 *   following paycheck (1st + 15th = the full monthly payment).
 *
 * @param {Array} loansInput cu_loan rows from /api/credit_utilization/list.php
 * @param {Array<{key: string, amount: number}>} paychecks key = YYYY-MM-DD
 */
export function simulateBudgetLoanCountdown(loansInput, paychecks) {
  const loans = (Array.isArray(loansInput) ? loansInput : [])
    .filter((loan) => Number(loan.debt_owed) > 0)
    .slice()
    .sort(compareByMilestone)

  const results = loans.map((loan) => ({
    id: loan.id,
    name: loan.title,
    startingBalance: roundMoney(loan.debt_owed),
    minPayment: roundMoney(Number(loan.min_payment) || 0),
    schedule: [],
    paidOffLabel: '',
  }))
  const bals = loans.map((loan) => roundMoney(loan.debt_owed) || 0)
  const totalStart = roundMoney(bals.reduce((sum, b) => sum + b, 0))

  let freedPerPaycheck = 0
  let lastMonth = ''
  const list = Array.isArray(paychecks) ? paychecks : []

  for (const paycheck of list) {
    if (!bals.some((b) => b > 0)) break
    const label = paycheck.label || paycheck.key || ''
    const paidThisPaycheck = []

    const month = paycheckMonth(paycheck.key)
    if (month && month !== lastMonth) {
      lastMonth = month
      loans.forEach((loan, i) => {
        const minP = Number(loan.amount_to_principal)
        if (bals[i] <= 0 || !Number.isFinite(minP) || minP <= 0) return
        bals[i] = roundMoney(Math.max(0, bals[i] - minP))
        if (bals[i] <= 0) paidThisPaycheck.push(i)
      })
    }

    const base = roundMoney(Math.max(0, Number(paycheck.amount) || 0))
    const freed = roundMoney(freedPerPaycheck)
    let pool = roundMoney(base + freed)

    for (let i = 0; i < bals.length && pool > 0; i++) {
      if (bals[i] <= 0) continue
      const applied = roundMoney(Math.min(bals[i], pool))
      bals[i] = roundMoney(bals[i] - applied)
      pool = roundMoney(pool - applied)
      if (bals[i] <= 0) paidThisPaycheck.push(i)

      const remaining = roundMoney(bals.reduce((sum, b) => sum + Math.max(0, b), 0))
      results[i].schedule.push({
        key: paycheck.key,
        dateLabel: label,
        paycheckAmount: base,
        freedMinPayments: freed,
        applied,
        runningTotal: bals[i],
        towardOriginalPercent: towardOriginalBalancePercent(
          bals[i],
          loans[i].original_debt_owed
        ),
        allDebtPercent:
          totalStart > 0 ? Math.round(((totalStart - remaining) / totalStart) * 100) : 0,
      })
    }

    paidThisPaycheck.forEach((i) => {
      if (results[i].paidOffLabel) return
      results[i].paidOffLabel = label
      freedPerPaycheck = roundMoney(freedPerPaycheck + results[i].minPayment / 2)
    })
  }

  results.forEach((row, i) => {
    row.endingBalance = roundMoney(Math.max(0, bals[i]))
  })

  const remainingDebt = roundMoney(bals.reduce((sum, b) => sum + Math.max(0, b), 0))

  // Bars for LoanPayoffGantt: first to last paycheck that touched each loan.
  const bars = results
    .map((row) => {
      const first = keyToDate(row.schedule[0]?.key)
      const last = keyToDate(row.schedule[row.schedule.length - 1]?.key)
      if (!first || !last) return null
      return {
        id: row.id,
        title: row.paidOffLabel ? row.name : `${row.name} (not paid off)`,
        start: first,
        end: last,
        monthsLeft: Math.round((row.schedule.length / 2) * 10) / 10,
      }
    })
    .filter(Boolean)

  return {
    bars,
    results,
    totalStart,
    remainingDebt,
    freedPerPaycheck: roundMoney(freedPerPaycheck),
    paidOffCount: results.filter((row) => row.paidOffLabel).length,
  }
}
