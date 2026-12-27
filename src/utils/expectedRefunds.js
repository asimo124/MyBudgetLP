const STORAGE_KEY = 'mybudget_expected_refunds'

/** Text typed per account, keyed by the account's first number. */
export function loadExpectedRefunds() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch {
    return {}
  }
}

export function saveExpectedRefunds(refunds) {
  const filled = Object.fromEntries(Object.entries(refunds).filter(([, text]) => text))
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filled))
  } catch {
    // iOS private browsing can throw
  }
}

/** Dollars, 0 when blank, or null when the text is not an amount. May be negative. */
export function parseRefund(text) {
  const cleaned = String(text ?? '').replace(/[$,\s]/g, '')
  if (!cleaned) return 0
  return /^-?(\d+\.?\d{0,2}|\.\d{1,2})$/.test(cleaned) ? Number(cleaned) : null
}

/** A positive amount adds to cash and lowers what is owed on a card; a negative one does the reverse. */
export function balanceAfterRefund(account, refund) {
  const change = account.type === 'cash' ? refund : -refund
  return Math.round((account.balance + change) * 100) / 100
}

/** Cash plus any card credit (a card balance below zero); money owed is left out. */
export function currentFunds(accounts, balanceOf) {
  const cents = accounts.reduce((sum, account) => {
    const balance = balanceOf(account)
    const funds = account.type === 'cash' ? balance : Math.max(0, -balance)
    return sum + Math.round(funds * 100)
  }, 0)
  return cents / 100
}

/** What all the cards owe together; card credits lower it, so it can go below zero. */
export function totalOwed(accounts, balanceOf) {
  const cents = accounts
    .filter((account) => account.type === 'credit')
    .reduce((sum, account) => sum + Math.round(balanceOf(account) * 100), 0)
  return cents / 100
}
