// The one-line insight at the top of Overview, worked out from the data
// (no AI): how concentrated the overdue money is, and who to start with.
import { daysBetween } from './ageing.mjs'

const percent = (part, whole) => Math.round((part / whole) * 100)

// { lead, start, customerId } or null when nobody owes money.
// lead: "3 customers hold 62% of what's overdue."
// start: "Start with Summit Smiles Dental Group, last reminded 12 days ago.",
// or "Everyone overdue was reminded today." with customerId null.
export function insightOf({ customers, chaseFirst, summary, today }) {
  if (!customers?.length) return null
  const overdue = summary.overdue
  if (!(overdue > 0)) {
    const next = [...customers].sort((a, b) => b.daysOverdue - a.daysOverdue)[0]
    return { lead: 'Nothing is overdue yet.', start: `${next.name} is next due.`, customerId: next.id }
  }
  const byOverdue = [...customers].filter((c) => c.overdue > 0).sort((a, b) => b.overdue - a.overdue)
  // The fewest customers who together hold at least half of what is overdue.
  let held = 0
  let count = 0
  for (const c of byOverdue) {
    held += c.overdue
    count++
    if (held >= overdue / 2) break
  }
  const lead =
    count === 1
      ? `${byOverdue[0].name} holds ${percent(byOverdue[0].overdue, overdue)}% of what's overdue.`
      : `${count} customers hold ${percent(held, overdue)}% of what's overdue.`
  // Chase first's order, then the other overdue customers in the same order
  // (score, then days overdue), skipping anyone already reminded today.
  const byId = new Map(customers.map((c) => [c.id, c]))
  const listed = (chaseFirst || []).map((id) => byId.get(id)).filter(Boolean)
  const rest = byOverdue.filter((c) => !listed.includes(c)).sort((a, b) => (b.score ?? b.overdue) - (a.score ?? a.overdue) || b.daysOverdue - a.daysOverdue)
  const daysSince = (c) => (c.lastReminder ? daysBetween(c.lastReminder, today) : null)
  const candidates = [...listed, ...rest].filter((c) => daysSince(c) !== 0)
  // A customer whose reminder notes could not all be read may have been
  // reminded already: start with one whose history is known, and name the
  // others only when nobody else is left, saying the history is unavailable.
  const first = candidates.find((c) => !c.historyUnavailable) || candidates[0]
  if (!first) return { lead, start: 'Everyone overdue was reminded today.', customerId: null }
  const days = daysSince(first)
  const when = first.historyUnavailable
    ? 'reminder history unavailable'
    : days === null
      ? 'never reminded'
      : `last reminded ${days} ${days === 1 ? 'day' : 'days'} ago`
  return { lead, start: `Start with ${first.name}, ${when}.`, customerId: first.id }
}
