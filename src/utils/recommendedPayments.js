/**
 * Splits `available` dollars across card balances in proportion to what each owes.
 * Returns one payment per balance, or null when there is enough to pay them all.
 * A card at or below zero gets 0, and its credit does not help pay the others.
 */
export function recommendedPayments(balances, available) {
  const owed = balances.map((balance) => Math.max(0, Math.round(balance * 100)))
  const total = owed.reduce((sum, cents) => sum + cents, 0)
  const budget = Math.max(0, Math.round(available * 100))
  if (total === 0 || budget >= total) return null

  const shares = owed.map((cents) => (cents * budget) / total)
  const payments = shares.map(Math.floor)

  // Give the cents lost to rounding down to the largest remainders, so it adds up exactly.
  let left = budget - payments.reduce((sum, cents) => sum + cents, 0)
  const byRemainder = shares
    .map((share, index) => ({ index, remainder: share - payments[index] }))
    .sort((a, b) => b.remainder - a.remainder)
  for (const { index } of byRemainder) {
    if (left <= 0) break
    payments[index] += 1
    left -= 1
  }
  return payments.map((cents) => cents / 100)
}
