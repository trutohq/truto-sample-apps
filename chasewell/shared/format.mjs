// Money and dates, formatted the same way on the server and in the browser.

export function formatMoney(amount, currency = 'USD', { cents = true } = {}) {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    }).format(amount)
  } catch {
    // An unknown currency code: show the number with the code.
    return `${currency} ${Number(amount).toFixed(cents ? 2 : 0)}`
  }
}

// A plain amount with two decimals, as in a HubSpot note: 954.75
export function plainAmount(amount) {
  return Number(amount).toFixed(2)
}

// `YYYY-MM-DD` or an ISO time → "11 Dec 2026", read in UTC.
export function formatDate(value) {
  if (!value) return ''
  const text = String(value)
  const time = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text)
  if (!Number.isFinite(time)) return text
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(time)
}
