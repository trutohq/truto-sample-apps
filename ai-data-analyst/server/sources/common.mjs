// Small helpers the three readers share.

// The most records read from one list. More than this, and the answer says
// the list was cut, so a huge account never fills the server's memory.
export const MAX_RECORDS = 5000

export const DAY_MS = 86_400_000

// 'YYYY-MM-DD' in UTC from an ISO date, a Unix time in seconds, or null.
export function isoDay(value) {
  if (value === null || value === undefined || value === '') return null
  const ms = typeof value === 'number' ? value * 1000 : Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null
}

// Whole days from `from` to `to` (both 'YYYY-MM-DD'); null when either is missing.
export function daysBetween(from, to) {
  if (!from || !to) return null
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

export const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)

// Email services anyone can sign up to: their domain names no company, so a
// customer paying from one is never joined to a company by domain.
export const FREE_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'hotmail.co.uk',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.uk',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.de',
  'web.de',
  'mail.com',
  'zoho.com',
  'yandex.com',
  'yandex.ru',
  'qq.com',
  '163.com',
  'fastmail.com',
])

// A company's domain, from a domain or an email address: lower case, without
// "www.". Null for free email services.
export function companyDomain(value) {
  let domain = lower(value)
  if (!domain) return null
  if (domain.includes('@')) domain = domain.slice(domain.lastIndexOf('@') + 1)
  domain = domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  if (!domain || FREE_MAIL_DOMAINS.has(domain)) return null
  return domain
}

// Amounts in Stripe are in the currency's smallest unit (cents), except
// these currencies, which have no smaller unit (docs.stripe.com/currencies#zero-decimal).
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'])
export function fromMinorUnits(amount, currency) {
  if (typeof amount !== 'number') return null
  return ZERO_DECIMAL.has(String(currency).toLowerCase()) ? amount : Math.round(amount) / 100
}

// A number from HubSpot's string properties; null when empty.
export function num(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
