const STORAGE_KEY = 'mybudget_current_disposable'

export const DISPOSABLE_STEP = 10

export function loadDisposable() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveDisposable(text) {
  try {
    localStorage.setItem(STORAGE_KEY, text)
  } catch {
    // iOS private browsing can throw
  }
}

/** Dollars (may be negative), 0 when blank, or null when the text is not an amount. */
export function parseDisposable(text) {
  const cleaned = String(text ?? '').replace(/[$,\s]/g, '')
  if (!cleaned) return 0
  return /^-?(\d+\.?\d{0,2}|\.\d{1,2})$/.test(cleaned) ? Number(cleaned) : null
}

/** The text after adding `change` dollars; text that is not an amount is left alone. */
export function stepDisposable(text, change) {
  const amount = parseDisposable(text)
  return amount === null ? text : (Math.round((amount + change) * 100) / 100).toFixed(2)
}
