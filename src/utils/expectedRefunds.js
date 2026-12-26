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

/** Dollars, 0 when blank, or null when the text is not a positive amount. */
export function parseRefund(text) {
  const cleaned = String(text ?? '').replace(/[$,\s]/g, '')
  if (!cleaned) return 0
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(cleaned) ? Number(cleaned) : null
}

/** A refund adds to cash and lowers what is owed on a card. */
export function balanceAfterRefund(account, refund) {
  const change = account.type === 'cash' ? refund : -refund
  return Math.round((account.balance + change) * 100) / 100
}
