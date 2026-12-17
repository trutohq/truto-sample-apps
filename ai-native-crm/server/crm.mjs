// Joins HubSpot, Gmail and Google Calendar into one picture: each person
// with their emails and meetings, the people worth adding to HubSpot, each
// deal's last touch and next meeting, and the deals going cold.
// Pure functions: the tests call them with plain data.
import { DEFAULT_CLOSED_STAGES, DEFAULT_OPEN_STAGES } from './hubspot.mjs'

const DAY = 86_400_000
export const COLD_DAYS = 14
export const NEXT_DAYS = 7

// Email providers anyone can sign up to. Their domain is never read as the
// founder's company, nor matched to a HubSpot company.
export const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'msn.com',
  'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
  'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'mail.com', 'zoho.com', 'yandex.com', 'fastmail.com', 'hey.com',
])

// Addresses that send mail on a machine's behalf: never a person to add.
const AUTOMATED = /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster|bounces?|alerts?|support|billing|calendar-notification|newsletter|news|team|hello|info)([+.-].*)?@/i

export const domainOf = (email) => String(email || '').split('@')[1] || ''
export const isPublicDomain = (domain) => PUBLIC_DOMAINS.has(String(domain).toLowerCase())
export const isAutomated = (email) => AUTOMATED.test(String(email || '')) || /@(calendar\.google\.com|resource\.calendar\.google\.com)$/.test(email)

// "12 Dec 2026", in UTC.
export const formatDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// The founder's own addresses: the Gmail and Calendar sign-ins, and attendees Google marks `self`.
export function ownerAddresses({ gmail, calendar }) {
  const own = new Set([gmail?.owner, calendar?.owner].filter(Boolean))
  // Mail Gmail labels SENT is the founder's, so its From is theirs too (a "send as" alias).
  for (const m of Object.values(gmail?.messages || {})) if (m.sent && m.from?.email) own.add(m.from.email)
  for (const event of calendar?.events || []) for (const a of event.attendees) if (a.self) own.add(a.email)
  return own
}

// Is the deal's stage open? true, false, or null when nobody can tell.
export function stageIsOpen(deal, pipelines) {
  if (!deal.stage) return null
  if (pipelines) {
    const stage = pipelines.find((p) => p.id === deal.pipeline)?.stages.find((s) => s.id === deal.stage)
    return stage ? !stage.isClosed : null
  }
  if (DEFAULT_OPEN_STAGES.has(deal.stage)) return true
  if (DEFAULT_CLOSED_STAGES.has(deal.stage)) return false
  return null
}

// Can a missing email or meeting be read as "no contact"? Only when both
// Gmail and Calendar are read, the email read covers the last COLD_DAYS, and
// the past meetings were read in full.
export function coldCheck({ gmail, calendar, now }) {
  if (!gmail || !calendar) return { ok: false, reason: 'Connect Gmail and Google Calendar to see which deals are going cold.' }
  if (calendar.pastCapped) {
    return { ok: false, reason: 'Your calendar has too many past meetings to read them all, so no deal is marked as going cold.' }
  }
  if (Date.parse(gmail.windowStart) > now - COLD_DAYS * DAY) {
    return {
      ok: false,
      reason: `Emails read back to ${formatDay(gmail.windowStart)} only, which is less than ${COLD_DAYS} days, so no deal is marked as going cold.`,
    }
  }
  return { ok: true, reason: null }
}

export function buildCrm({ hubspot, gmail, calendar, now = Date.now() }) {
  const own = ownerAddresses({ gmail, calendar })
  const ownDomains = new Set([...own].map(domainOf).filter((d) => d && !isPublicDomain(d)))
  const contacts = hubspot?.contacts || []
  const companies = hubspot?.companies || []
  const companyById = new Map(companies.map((c) => [c.id, c]))
  const companyByDomain = new Map(companies.filter((c) => c.domain && !isPublicDomain(c.domain)).map((c) => [c.domain, c]))
  const contactByEmail = new Map(contacts.filter((c) => c.email).map((c) => [c.email, c]))

  // Everyone the founder wrote to, heard from or met, by email.
  const seen = new Map()
  const entry = (email) => {
    if (!seen.has(email)) seen.set(email, { email, names: new Set(), emails: [], meetings: [] })
    return seen.get(email)
  }
  const isOther = (email) => email && !own.has(email)

  for (const m of Object.values(gmail?.messages || {})) {
    if (!m.at) continue
    const sent = m.sent === true || Boolean(m.from && own.has(m.from.email))
    const others = sent ? m.to : m.from ? [m.from] : []
    for (const who of others) {
      if (!isOther(who.email)) continue
      const e = entry(who.email)
      if (who.name) e.names.add(who.name)
      e.emails.push({ id: m.id, subject: m.subject, at: m.at, direction: sent ? 'sent' : 'received' })
    }
  }
  for (const ev of calendar?.events || []) {
    // A meeting with only the founder in it is not a touch with anyone.
    for (const a of ev.attendees) {
      if (a.self || !isOther(a.email)) continue
      const e = entry(a.email)
      if (a.name) e.names.add(a.name)
      e.meetings.push({ id: ev.id, title: ev.title, start: ev.start })
    }
  }
  for (const e of seen.values()) {
    e.emails.sort((a, b) => b.at.localeCompare(a.at))
    e.meetings.sort((a, b) => a.start.localeCompare(b.start))
  }

  const nowIso = new Date(now).toISOString()
  const horizon = new Date(now + NEXT_DAYS * DAY).toISOString()
  const pastMeetings = (e) => e.meetings.filter((m) => m.start <= nowIso)
  const nextMeeting = (meetings) => meetings.find((m) => m.start > nowIso && m.start <= horizon) || null
  const lastTouchOf = (emails, meetings) =>
    [emails[0]?.at, ...meetings.filter((m) => m.start <= nowIso).map((m) => m.start)].filter(Boolean).sort().at(-1) || null

  const companyNameFor = (email, contact) => {
    if (contact) {
      const linked = contact.companyIds.map((id) => companyById.get(id)).find(Boolean)
      if (linked) return linked.name
      if (contact.companyName) return contact.companyName
    }
    return companyByDomain.get(domainOf(email))?.name || null
  }

  const person = (email, contact, e) => {
    const emails = e?.emails || []
    const meetings = e?.meetings || []
    return {
      key: contact ? `hubspot-${contact.id}` : `email-${email}`,
      contactId: contact?.id || null,
      name: contact?.name || [...(e?.names || [])][0] || email,
      email: email || null,
      company: companyNameFor(email, contact),
      inHubSpot: Boolean(contact),
      emails,
      meetings,
      lastEmail: emails[0]?.at || null,
      nextMeeting: nextMeeting(meetings),
      lastTouch: lastTouchOf(emails, meetings),
    }
  }

  // People worth adding to HubSpot: not in it, a person (not a machine), not
  // a colleague at the founder's own company, and someone the founder wrote
  // to or met. Mail that only came in is left out: much of it is cold outreach.
  const suggested = []
  for (const e of seen.values()) {
    if (contactByEmail.has(e.email) || isAutomated(e.email)) continue
    if (ownDomains.has(domainOf(e.email))) continue
    const sentCount = e.emails.filter((m) => m.direction === 'sent').length
    if (!sentCount && !e.meetings.length) continue
    const p = person(e.email, null, e)
    const parts = []
    if (e.emails.length) parts.push(`${e.emails.length} ${e.emails.length === 1 ? 'email' : 'emails'}`)
    if (e.meetings.length) parts.push(`${e.meetings.length} ${e.meetings.length === 1 ? 'meeting' : 'meetings'}`)
    suggested.push({ ...p, why: `${parts.join(' and ')} in the last 30 days` })
  }
  suggested.sort((a, b) => (b.lastTouch || '').localeCompare(a.lastTouch || '') || a.email.localeCompare(b.email))

  const people = [
    ...contacts.map((c) => person(c.email, c, c.email ? seen.get(c.email) : null)),
    ...suggested,
  ].sort((a, b) => a.name.localeCompare(b.name))

  const check = coldCheck({ gmail, calendar, now })
  const pipelines = hubspot?.pipelines || null
  const deals = (hubspot?.deals || []).map((d) => {
    // The deal's people: its own contacts, its companies' contacts, and anyone at its companies' domains.
    const dealCompanies = d.companyIds.map((id) => companyById.get(id)).filter(Boolean)
    const domains = new Set(dealCompanies.map((c) => c.domain).filter((x) => x && !isPublicDomain(x)))
    const emailsOfDeal = new Set()
    for (const c of contacts) {
      if (!c.email) continue
      if (d.contactIds.includes(c.id) || c.companyIds.some((id) => d.companyIds.includes(id))) emailsOfDeal.add(c.email)
    }
    for (const email of seen.keys()) if (domains.has(domainOf(email))) emailsOfDeal.add(email)
    const emails = []
    const meetings = new Map()
    for (const email of emailsOfDeal) {
      const e = seen.get(email)
      if (!e) continue
      emails.push(...e.emails)
      for (const m of e.meetings) meetings.set(m.id, m)
    }
    emails.sort((a, b) => b.at.localeCompare(a.at))
    const meetingList = [...meetings.values()].sort((a, b) => a.start.localeCompare(b.start))
    const lastTouch = lastTouchOf(emails, meetingList)
    const pipeline = pipelines?.find((p) => p.id === d.pipeline) || null
    const stage = pipeline?.stages.find((s) => s.id === d.stage) || null
    const open = stageIsOpen(d, pipelines)
    const daysQuiet = lastTouch ? Math.floor((now - Date.parse(lastTouch)) / DAY) : null
    const contactNames = contacts.filter((c) => d.contactIds.includes(c.id)).map((c) => c.name)
    return {
      id: d.id,
      name: d.name,
      company: dealCompanies[0]?.name || null,
      contacts: contactNames,
      contactIds: d.contactIds,
      stage: d.stage,
      stageLabel: stage?.label || d.stage || 'No stage',
      pipeline: d.pipeline,
      // The stages the select may offer: only the deal's own pipeline's.
      stages: pipeline ? pipeline.stages.map((s) => ({ id: s.id, label: s.label })) : null,
      amount: d.amount,
      open,
      lastTouch,
      daysQuiet,
      nextMeeting: nextMeeting(meetingList),
      goingCold: check.ok && open === true && (daysQuiet === null || daysQuiet >= COLD_DAYS),
    }
  })
  deals.sort((a, b) => a.name.localeCompare(b.name))

  const peopleByEmail = new Map(people.filter((p) => p.email).map((p) => [p.email, p]))
  const meetingsNext = (calendar?.events || [])
    .filter((ev) => ev.start > nowIso && ev.start <= horizon)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((ev) => ({
      id: ev.id,
      title: ev.title,
      start: ev.start,
      with: ev.attendees
        .filter((a) => !a.self && !own.has(a.email))
        .map((a) => ({ name: peopleByEmail.get(a.email)?.name || a.name || a.email, email: a.email })),
    }))

  return {
    people,
    suggested,
    deals,
    goingCold: deals.filter((d) => d.goingCold).sort((a, b) => (b.daysQuiet ?? Infinity) - (a.daysQuiet ?? Infinity)),
    meetingsNext,
    coldCheck: check,
    emailWindowStart: gmail?.windowStart || null,
    pipelinesRead: Boolean(pipelines),
  }
}

// Who to follow up with today, most pressing first: meetings today, people
// waiting for a reply, then the people on deals going cold.
export function followUpsToday(crm, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10)
  const weekAgo = new Date(now - 7 * DAY).toISOString()
  const out = []
  const added = new Set()
  const add = (item) => {
    const key = `${item.email || item.name}|${item.reason}`
    if (added.has(key)) return
    added.add(key)
    out.push(item)
  }
  for (const m of crm.meetingsNext) {
    if (m.start.slice(0, 10) !== today) continue
    for (const who of m.with) add({ name: who.name, email: who.email, reason: 'meeting_today', why: `You meet today: ${m.title}.` })
  }
  for (const p of crm.people) {
    const last = p.emails[0]
    if (last && last.direction === 'received' && last.at >= weekAgo) {
      add({ name: p.name, email: p.email, reason: 'waiting_for_reply', why: `Emailed you on ${formatDay(last.at)} ("${last.subject}") and has no reply yet.` })
    }
  }
  for (const d of crm.goingCold) {
    const quiet = d.daysQuiet === null ? 'has no email or meeting in the last 30 days' : `has been quiet for ${d.daysQuiet} days`
    const names = d.contacts.length ? d.contacts : [d.company || d.name]
    for (const name of names) add({ name, email: crm.people.find((p) => p.name === name)?.email || null, reason: 'deal_going_cold', why: `Deal "${d.name}" (${d.stageLabel}) ${quiet}.` })
  }
  return out
}
