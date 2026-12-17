// When each interviewer is busy, from Google Calendar through Truto's Proxy
// API. Only busy times are kept: never a title, attendee or description.
//
// First choice: Google's free/busy query (Truto's googlecalendar resource
// `free_busy`, catalog page truto.one/integrations/detail/googlecalendar,
// "calendar_query_free_busy": timeMin, timeMax and items with calendar ids;
// it answers busy ranges and errors per calendar). It needs only "See only
// free/busy" sharing on each interviewer's calendar, and reads them all in one call.
// When the Truto account has no such resource (Truto answers 400 or 404 for
// the resource itself), the app falls back to events.list per interviewer,
// which needs "See all event details" sharing.
import { TrutoApiError } from './truto.mjs'

const MAX_EVENTS = 500

// Google's freeBusy answer: { calendars: { [id]: { busy: [{ start, end }], errors: [{ reason }] } } }.
// Truto may pass it as the record, or as `result` (a list of one).
function calendarsOf(answer) {
  const body = Array.isArray(answer?.result) ? answer.result : answer?.result ?? answer
  if (Array.isArray(body)) {
    // One record per calendar ({ id, busy, errors }), or one record with `calendars`.
    if (body.length === 1 && body[0]?.calendars) return body[0].calendars
    return Object.fromEntries(body.filter((c) => c && (c.id || c.calendar)).map((c) => [c.id || c.calendar, c]))
  }
  return body?.calendars || null
}

const span = (start, end) => {
  const s = Date.parse(start)
  const e = Date.parse(end)
  return Number.isFinite(s) && Number.isFinite(e) && e > s ? { start: new Date(s).toISOString(), end: new Date(e).toISOString() } : null
}

async function freeBusy(truto, accountId, emails, from, to) {
  const answer = await truto.get('/proxy/free_busy', {
    integrated_account_id: accountId,
    timeMin: new Date(from).toISOString(),
    timeMax: new Date(to).toISOString(),
    items: emails.map((id) => ({ id })),
  })
  const calendars = calendarsOf(answer)
  if (!calendars || typeof calendars !== 'object') throw new Error('Google Calendar answered the free/busy query in a shape the app does not know.')
  const busy = {}
  const unreadable = []
  for (const email of emails) {
    const entry = calendars[email] || calendars[email.toLowerCase()]
    if (!entry || (Array.isArray(entry.errors) && entry.errors.length)) {
      unreadable.push(email)
      continue
    }
    busy[email] = (entry.busy || []).map((b) => span(b.start, b.end)).filter(Boolean)
  }
  return { busy, unreadable, via: 'free_busy' }
}

// An event that blocks time: not cancelled, not "free" (transparent), and not declined by the interviewer.
function blocks(event, email) {
  if (event.status === 'cancelled' || event.transparency === 'transparent') return false
  const me = (event.attendees || []).find((a) => a?.self || String(a?.email || '').toLowerCase() === email)
  return me?.responseStatus !== 'declined'
}

async function eventsBusy(truto, accountId, emails, from, to) {
  const busy = {}
  const unreadable = []
  for (const email of emails) {
    try {
      const events = await truto.listAll(
        '/proxy/events',
        { integrated_account_id: accountId, calendar_id: email, timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: true, orderBy: 'startTime' },
        { max: MAX_EVENTS }
      )
      // Keep the times only, at once.
      busy[email] = events
        .filter((e) => blocks(e, email))
        .map((e) => span(e.start?.dateTime || e.start?.date, e.end?.dateTime || e.end?.date))
        .filter(Boolean)
    } catch (error) {
      // A calendar not shared with the connected account: Google answers 404 (or 403).
      if (error instanceof TrutoApiError && error.remote && (error.status === 404 || error.status === 403)) {
        unreadable.push(email)
        continue
      }
      throw error
    }
  }
  return { busy, unreadable, via: 'events' }
}

// Truto's answer when the account has no such Proxy resource or method.
const noSuchResource = (error) => error instanceof TrutoApiError && !error.remote && (error.status === 404 || error.status === 400)

export async function readBusy(truto, accountId, emails, { from, to, log = () => {} }) {
  const wanted = [...new Set(emails.map((e) => String(e).toLowerCase()))]
  try {
    return await freeBusy(truto, accountId, wanted, from, to)
  } catch (error) {
    if (!noSuchResource(error)) throw error
    log('Google Calendar: no free/busy resource on this account, reading events instead.')
    return eventsBusy(truto, accountId, wanted, from, to)
  }
}
