// How late an invoice is, and which ageing bucket it falls in.
// Used by the server (to build the collections) and the browser (labels).

const DAY_MS = 86_400_000

// Whole calendar days, counted in UTC, from a `YYYY-MM-DD` date to `today`.
// Positive when `today` is after the date.
export function daysBetween(date, today) {
  const from = Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`)
  const to = Date.parse(`${String(today).slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0
  return Math.round((to - from) / DAY_MS)
}

// Days past the due date; 0 or less means not yet due.
export function daysOverdue(dueDate, today) {
  return dueDate ? daysBetween(dueDate, today) : 0
}

// Today's date in UTC as `YYYY-MM-DD`.
export function utcToday(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10)
}

// `weight` is how much an overdue amount counts in "Chase first": older debt counts more.
export const BUCKETS = [
  { key: 'current', label: 'Not yet due', weight: 0 },
  { key: 'late_1_30', label: '1–30 days', weight: 1 },
  { key: 'late_31_60', label: '31–60 days', weight: 1.5 },
  { key: 'late_60_plus', label: '60+ days', weight: 2 },
]

export function bucketOf(days) {
  if (days <= 0) return 'current'
  if (days <= 30) return 'late_1_30'
  if (days <= 60) return 'late_31_60'
  return 'late_60_plus'
}

const WEIGHT = Object.fromEntries(BUCKETS.map((b) => [b.key, b.weight]))

// The "Chase first" score of a customer's open invoices: each overdue
// balance, weighted by its bucket. Invoices not yet due add nothing.
export function chaseScore(invoices) {
  return invoices.reduce((sum, invoice) => sum + invoice.balance * WEIGHT[bucketOf(invoice.daysOverdue)], 0)
}
