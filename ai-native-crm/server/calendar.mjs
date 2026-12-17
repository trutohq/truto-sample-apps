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
// Two reads, so a long past (listed oldest first) never pushes out the next
// 7 days: { events, pastCapped, nextCapped }. A meeting under way now is in
// both reads and kept once.
export async function readEvents(truto, accountId, { now = Date.now(), max = MAX_EVENTS } = {}) {
  const read = (timeMin, timeMax) =>
    truto.listPages(
      '/proxy/events',
      {
        integrated_account_id: accountId,
        calendar_id: 'primary',
        timeMin: new Date(timeMin).toISOString(),
        timeMax: new Date(timeMax).toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
      },
      { max }
    )
  const next = await read(now, now + NEXT_DAYS * DAY)
  const past = await read(now - PAST_DAYS * DAY, now)
  const byId = new Map()
  for (const event of [...past.items, ...next.items].map(readEvent)) {
    if (event.id && event.start && !event.cancelled) byId.set(event.id, event)
  }
  return { events: [...byId.values()], pastCapped: past.more, nextCapped: next.more }
}
