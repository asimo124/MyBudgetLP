const STORAGE_KEY = 'mybudget_pending_balance_days'

/** The API sends 7 days of transactions, so longer choices need a change there too. */
export const DAY_OPTIONS = [4, 5, 6, 7]

export function loadDays() {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY))
    return DAY_OPTIONS.includes(saved) ? saved : DAY_OPTIONS[0]
  } catch {
    return DAY_OPTIONS[0]
  }
}

export function saveDays(days) {
  try {
    localStorage.setItem(STORAGE_KEY, String(days))
  } catch {
    // iOS private browsing can throw
  }
}
