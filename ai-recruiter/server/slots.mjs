// Interview slots when every chosen interviewer is free. Pure: busy times in,
// slots out, so the rules are tested on their own.
//
// Rules: Monday to Friday, 09:00 to 17:00 in the recruiter's time zone, over
// the next WORKING_DAYS working days, on a 30-minute step, starting no sooner
// than the next half hour. At most MAX_PER_DAY a day and MAX_SLOTS in all, so
// the list spreads over the days.
export const WORKING_DAYS = 5
export const DAY_START_HOUR = 9
export const DAY_END_HOUR = 17
export const STEP_MINUTES = 30
export const MAX_SLOTS = 8
export const MAX_PER_DAY = 2
export const LENGTHS = [30, 45, 60]

const MINUTE = 60_000
const DAY = 86_400_000

// The parts of an instant as a wall clock in `timeZone`.
function wallClock(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  }).formatToParts(new Date(ms))
  const get = (type) => parts.find((p) => p.type === type)?.value
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: get('weekday'),
  }
}

// The instant a wall-clock time in `timeZone` names (DST-safe for whole hours).
export function zoned(year, month, day, hour, minute, timeZone) {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute)
  let guess = asUtc
  for (let i = 0; i < 2; i++) {
    const w = wallClock(guess, timeZone)
    const offset = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - guess
    guess = asUtc - offset
  }
  return guess
}

export function validTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0)
    return typeof timeZone === 'string' && timeZone.length > 0
  } catch {
    return false
  }
}

// Busy ranges of everyone, merged into one sorted list of [start, end] in ms.
export function mergeBusy(byPerson) {
  const all = Object.values(byPerson)
    .flat()
    .map((b) => [Date.parse(b.start), Date.parse(b.end)])
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0])
  const out = []
  for (const [s, e] of all) {
    const last = out[out.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

// The window the busy times are read for: now until the end of the last working day.
export function searchWindow(now, timeZone) {
  const days = workingDays(now, timeZone)
  const last = days[days.length - 1]
  return { from: now, to: zoned(last.year, last.month, last.day, DAY_END_HOUR, 0, timeZone) }
}

function workingDays(now, timeZone) {
  const days = []
  for (let i = 0; days.length < WORKING_DAYS && i < 14; i++) {
    // Noon UTC of each following day lands on the right calendar day in any zone within ±12 h.
    const today = wallClock(now, timeZone)
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + i, 12))
    const weekday = d.getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    days.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() })
  }
  return days
}

export function suggestSlots({ busy, now, timeZone, minutes }) {
  const length = minutes * MINUTE
  const step = STEP_MINUTES * MINUTE
  const earliest = Math.ceil(now / step) * step
  const blocked = mergeBusy(busy)
  const free = (s, e) => !blocked.some(([bs, be]) => bs < e && be > s)
  const slots = []
  for (const d of workingDays(now, timeZone)) {
    const open = zoned(d.year, d.month, d.day, DAY_START_HOUR, 0, timeZone)
    const close = zoned(d.year, d.month, d.day, DAY_END_HOUR, 0, timeZone)
    let taken = 0
    let lastEnd = -Infinity
    for (let s = Math.max(open, earliest); s + length <= close && taken < MAX_PER_DAY && slots.length < MAX_SLOTS; s += step) {
      // Keep a day's two slots apart, so they are real choices.
      if (s < lastEnd + 2 * step) continue
      if (!free(s, s + length)) continue
      slots.push({ start: new Date(s).toISOString(), end: new Date(s + length).toISOString() })
      taken++
      lastEnd = s + length
    }
    if (slots.length >= MAX_SLOTS) break
  }
  return slots
}

export const _test = { wallClock, workingDays, DAY }
