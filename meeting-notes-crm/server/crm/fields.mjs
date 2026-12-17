// The deal fields the app can propose, with one normalizer each. Every
// comparison goes through these: the "Now" value, the second read before a
// write, and dropping a proposal equal to the current value. So HubSpot's
// amount "12000.00" and Claude's 12000 are the same, and so are HubSpot's
// closedate "2027-01-31T00:00:00Z" and "2027-01-31".

export const DEAL_FIELDS = ['stage', 'amount', 'closeDate', 'nextStep']
export const FIELD_LABELS = { stage: 'Stage', amount: 'Amount', closeDate: 'Close date', nextStep: 'Next step', contact: 'New contact' }
export const MAX_NEXT_STEP = 255

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

// True for a real calendar day written as YYYY-MM-DD (no 2027-02-30).
export function isRealDate(value) {
  const m = typeof value === 'string' && value.match(DATE)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

const empty = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

export const normalize = {
  stage: (v) => (empty(v) ? null : String(v).trim()),
  // A number, or null. "12,000.50" and 12000.5 are the same.
  amount: (v) => {
    if (empty(v)) return null
    const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, '').trim())
    return Number.isFinite(n) ? n : null
  },
  // A UTC day, YYYY-MM-DD, or null. A datetime is read in UTC, so it never
  // moves a day with the computer's time zone.
  closeDate: (v) => {
    if (empty(v)) return null
    if (typeof v === 'string' && DATE.test(v.trim())) return isRealDate(v.trim()) ? v.trim() : null
    const d = new Date(typeof v === 'number' ? v : String(v))
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
  },
  nextStep: (v) => (empty(v) ? null : String(v).trim()),
}

export const sameValue = (field, a, b) => normalize[field](a) === normalize[field](b)
