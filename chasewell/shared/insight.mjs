// The one-line insight at the top of Overview, worked out from the data
// (no AI): how concentrated the overdue money is, and who to start with.
import { daysBetween } from './ageing.mjs'

const percent = (part, whole) => Math.round((part / whole) * 100)

// { lead, start, customerId } or null when nobody owes money.
// lead: "3 customers hold 62% of what's overdue."
// start: "Start with Summit Smiles Dental Group, last reminded 12 days ago."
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
  const first = customers.find((c) => c.id === chaseFirst?.[0]) || byOverdue[0]
  const days = first.lastReminder ? daysBetween(first.lastReminder, today) : null
  const when = days === null ? 'never reminded' : days === 0 ? 'reminded today' : `last reminded ${days} ${days === 1 ? 'day' : 'days'} ago`
  return { lead, start: `Start with ${first.name}, ${when}.`, customerId: first.id }
}
