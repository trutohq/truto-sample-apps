// Google Calendar through Truto's Proxy API (truto.one/integrations/detail/googlecalendar):
// - events, list: needs `calendar_id` ('primary' is the user's own calendar),
//   pages with next_cursor; timeMin, timeMax, singleEvents and orderBy pass on to Google.
// Each Calendar call counts as one call on Truto's free plan.

export const PAST_DAYS = 30
export const NEXT_DAYS = 7
export const MAX_EVENTS = 500
const DAY = 86_400_000

// A Calendar event as the app keeps it: { id, title, start, end, attendees: [{ email, name, self }] }.
export function readEvent(event) {
  const start = event?.start?.dateTime || event?.start?.date || null
  const end = event?.end?.dateTime || event?.end?.date || null
  return {
    id: String(event?.id ?? ''),
    title: event?.summary || '(no title)',
    start: start ? new Date(start).toISOString() : null,
    end: end ? new Date(end).toISOString() : null,
    cancelled: event?.status === 'cancelled',
    attendees: (event?.attendees || [])
      .filter((a) => typeof a?.email === 'string' && a.responseStatus !== 'declined')
      .map((a) => ({ email: a.email.toLowerCase(), name: a.displayName || null, self: a.self === true })),
  }
}

// The meetings of the last 30 days and the next 7, cancelled ones left out.
export async function readEvents(truto, accountId, { now = Date.now() } = {}) {
  const { items, more } = await truto.listPages(
    '/proxy/events',
    {
      integrated_account_id: accountId,
      calendar_id: 'primary',
      timeMin: new Date(now - PAST_DAYS * DAY).toISOString(),
      timeMax: new Date(now + NEXT_DAYS * DAY).toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
    },
    { max: MAX_EVENTS }
  )
  return { events: items.map(readEvent).filter((e) => e.id && e.start && !e.cancelled), capped: more }
}
