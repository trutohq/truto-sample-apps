// Money and dates, formatted the same way on the server and in the browser.

// How many decimals a currency's amounts have: 2 for dollars and euros,
// 0 for yen, 3 for Kuwaiti dinars (Intl's own currency data). 2 when the
// currency is unknown or not given.
export function currencyDigits(currency) {
  if (!currency) return 2
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  } catch {
    return 2
  }
}

// An amount in its currency, with that currency's own decimals: $1,234.50,
// ¥1,200. With no currency (QuickBooks did not say which one is the
// business's own), a plain number: 1,234.50.
/** @param {number} amount @param {string | null} [currency] @param {{ cents?: boolean }} [options] */
export function formatMoney(amount, currency = 'USD', { cents = true } = {}) {
  const digits = cents ? currencyDigits(currency) : 0
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits }
  if (!currency) return new Intl.NumberFormat('en-US', options).format(amount)
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, ...options }).format(amount)
  } catch {
    // An unknown currency code: show the number with the code.
    return `${currency} ${Number(amount).toFixed(digits)}`
  }
}

// Amounts in several currencies, as one phrase: "€1,000.00 and $200.00".
// `balances` is a list of { currency, [key]: amount }; zero amounts are left out.
export function formatBalances(balances, key = 'owed') {
  const parts = (balances || []).filter((b) => b[key] > 0).map((b) => formatMoney(b[key], b.currency))
  if (!parts.length) return formatMoney(0, balances?.[0]?.currency || 'USD')
  return listText(parts)
}

// "a", "a and b", "a, b and c".
export function listText(parts) {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

// A plain amount with its currency's decimals, as in a HubSpot note: 954.75, 1200
export function plainAmount(amount, currency) {
  return Number(amount).toFixed(currencyDigits(currency))
}

// Rounds an amount to its currency's decimals.
export function roundMoney(amount, currency) {
  const scale = 10 ** currencyDigits(currency)
  return Math.round(amount * scale) / scale
}

// `YYYY-MM-DD` or an ISO time → "11 Dec 2026", read in UTC.
export function formatDate(value) {
  if (!value) return ''
  const text = String(value)
  const time = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text)
  if (!Number.isFinite(time)) return text
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(time)
}
