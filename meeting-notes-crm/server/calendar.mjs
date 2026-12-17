// Google Calendar through Truto's Proxy API (truto.one/integrations/detail/googlecalendar):
// - events, list: needs `calendar_id` ('primary' is the user's own calendar),
//   pages with next_cursor; timeMin, timeMax, singleEvents and orderBy pass on to Google.
// Each Calendar call counts as one call on Truto's free plan.

export const PAST_DAYS = 7
export const MAX_EVENTS = 500
const DAY = 86_400_000

const domainOf = (email) => (typeof email === 'string' && email.includes('@') ? email.split('@').pop().toLowerCase() : null)

// A Calendar event as the app keeps it:
// { id, title, start, end, cancelled, attendees: [{ email, name, self }], selfEmail }.
// Declined attendees are left out.
export function readEvent(event) {
  const start = event?.start?.dateTime || event?.start?.date || null
  const end = event?.end?.dateTime || event?.end?.date || null
  const attendees = (event?.attendees || [])
    .filter((a) => typeof a?.email === 'string' && a.responseStatus !== 'declined')
    .map((a) => ({ email: a.email.toLowerCase(), name: a.displayName || null, self: a.self === true }))
  const selfEmail =
    attendees.find((a) => a.self)?.email ||
    (event?.organizer?.self && event.organizer.email?.toLowerCase()) ||
    (event?.creator?.self && event.creator.email?.toLowerCase()) ||
    null
  return {
    id: String(event?.id ?? ''),
    title: event?.summary || '(no title)',
    start: start ? new Date(start).toISOString() : null,
    end: end ? new Date(end).toISOString() : null,
    cancelled: event?.status === 'cancelled',
    attendees,
    selfEmail,
  }
}

// The meetings of the past 7 days that had someone from outside the user's
// own email domain, newest first. Cancelled meetings and meetings still to
// come are left out. Answers { meetings, capped, ownDomain }.
export async function readMeetings(truto, accountId, { now = Date.now(), max = MAX_EVENTS } = {}) {
  const { items, more } = await truto.listPages(
    '/proxy/events',
    {
      integrated_account_id: accountId,
      calendar_id: 'primary',
      timeMin: new Date(now - PAST_DAYS * DAY).toISOString(),
      timeMax: new Date(now).toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
    },
    { max }
  )
  const events = items.map(readEvent).filter((e) => e.id && e.start && !e.cancelled && Date.parse(e.start) <= now)
  // The user's own domain: from any event that names the user.
  const ownDomain = domainOf(events.find((e) => e.selfEmail)?.selfEmail)
  const meetings = events
    .map((e) => ({ ...e, external: e.attendees.filter((a) => !a.self && domainOf(a.email) !== ownDomain) }))
    .filter((e) => e.external.length > 0)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  return { meetings, capped: more, ownDomain }
}

export { domainOf }
