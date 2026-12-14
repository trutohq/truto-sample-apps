// The outstanding balance over the last weeks, estimated from invoices
// already fetched (no extra calls). QuickBooks keeps no paid date on an
// invoice, so its last update stands in for it: before that day the invoice
// counts at its total, from that day at its balance. An invoice edited after
// it was paid (emailed again, a memo changed) therefore counts as unpaid
// until the edit, which makes the past look higher than it was.

const DAY_MS = 86_400_000

// `YYYY-MM-DD` of a date `days` after `date` (negative for before), in UTC.
export function shiftDay(date, days) {
  return new Date(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

// The UTC day of an ISO time with an offset, such as QuickBooks'
// "2026-11-20T10:15:00-08:00"; null when it cannot be read.
export function utcDay(time) {
  const ms = Date.parse(time || '')
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null
}

// What one invoice added to the outstanding balance at the end of `day`.
// Nothing before it was issued. With no last-update time, its balance today.
// An invoice dated after `today` (billed ahead) is open today and Outstanding
// counts it, so the trend counts it from today.
export function balanceOn(invoice, day, today) {
  const issuedOn = invoice.issuedDate ? String(invoice.issuedDate).slice(0, 10) : null
  const from = issuedOn && today && issuedOn > today ? today : issuedOn
  if (from && from > day) return 0
  const updated = utcDay(invoice.updatedAt)
  if (updated && day < updated) return invoice.total
  return invoice.balance
}

export const balanceAt = (invoices, day, today) =>
  invoices.reduce((sum, invoice) => sum + balanceOn(invoice, day, today), 0)

// One point a week for `weeks` weeks, oldest first, today last.
export function trendPoints(invoices, today, weeks = 8) {
  return Array.from({ length: weeks + 1 }, (_, i) => {
    const date = shiftDay(today, (i - weeks) * 7)
    return { date, amount: balanceAt(invoices, date, today) }
  })
}

// The change from 30 days ago to today as a fraction (-0.12 is down 12%),
// or null when nothing was outstanding 30 days ago.
export function trendChange(invoices, today, days = 30) {
  const before = balanceAt(invoices, shiftDay(today, -days), today)
  if (!(before > 0)) return null
  return (balanceAt(invoices, today, today) - before) / before
}

export function buildTrend(invoices, today) {
  return { points: trendPoints(invoices, today), change: trendChange(invoices, today) }
}
