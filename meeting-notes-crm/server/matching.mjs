// Which deal a meeting was about:
// 1. An attendee's email is a CRM contact: that contact's deals.
// 2. Otherwise an attendee's email domain is a deal's company domain.
// 3. With several, open deals before closed ones, then the latest activity
//    first. The others are listed, so the user can pick another.
// 4. With none: no deal, and the meeting says "No deal found for this meeting."
import { domainOf } from './calendar.mjs'

export const NO_DEAL = 'No deal found for this meeting.'

function rank(candidates, closedStages) {
  const time = (d) => Date.parse(d.lastActivity || '') || 0
  return [...candidates].sort((a, b) => {
    const closed = Number(closedStages.has(a.stage)) - Number(closedStages.has(b.stage))
    return closed || time(b) - time(a) || a.name.localeCompare(b.name)
  })
}

// `meeting.external` are the attendees from outside the user's domain.
// Answers { dealId, otherDealIds, matchedBy: 'contact' | 'domain' | null }.
export function matchMeeting(meeting, { deals, contacts, closedStages = new Set() }) {
  const emails = new Set((meeting.external || []).map((a) => a.email))
  const people = contacts.filter((c) => c.email && emails.has(c.email))
  const personIds = new Set(people.map((c) => c.id))
  const accountIds = new Set(people.map((c) => c.accountId).filter(Boolean))
  const dealIds = new Set(people.flatMap((c) => c.dealIds || []))

  let found = deals.filter((d) => dealIds.has(d.id) || d.contactIds?.some((id) => personIds.has(id)) || (d.accountId && accountIds.has(d.accountId)))
  let matchedBy = found.length ? 'contact' : null
  if (!found.length) {
    const domains = new Set([...emails].map(domainOf).filter(Boolean))
    found = deals.filter((d) => (d.domains || []).some((x) => domains.has(x)))
    matchedBy = found.length ? 'domain' : null
  }
  const ranked = rank(found, closedStages)
  return { dealId: ranked[0]?.id || null, otherDealIds: ranked.slice(1).map((d) => d.id), matchedBy }
}
