// Who owes money, how late they are, and who to chase first: QuickBooks
// customers and invoices joined to HubSpot contacts by email.
import { BUCKETS, bucketOf, chaseScore, daysOverdue } from '../shared/ageing.mjs'
import { toneOf } from '../shared/reminder.mjs'
import { buildTrend } from '../shared/trend.mjs'

// Joins by email, ignoring case. A QuickBooks customer whose email is shared
// by another QuickBooks customer is left out: the app cannot tell which of
// them a HubSpot contact is.
export function joinByEmail({ contacts, customers }) {
  const customersByEmail = new Map()
  for (const customer of customers) {
    if (!customer.email) continue
    customersByEmail.set(customer.email, [...(customersByEmail.get(customer.email) || []), customer])
  }
  const sharedEmails = [...customersByEmail].filter(([, list]) => list.length > 1)
  const shared = new Set(sharedEmails.flatMap(([, list]) => list.map((c) => c.id)))
  const contactByEmail = new Map()
  for (const contact of contacts) if (contact.email && !contactByEmail.has(contact.email)) contactByEmail.set(contact.email, contact)

  return {
    customers: customers.filter((c) => !shared.has(c.id)).map((customer) => ({ customer, contact: (customer.email && contactByEmail.get(customer.email)) || null })),
    leftOut: sharedEmails.map(([email, list]) => ({ email, customers: list })),
  }
}

// The open invoices of each joined customer, with their age.
export function openInvoicesByCustomer(invoices, today) {
  const byCustomer = new Map()
  for (const invoice of invoices) {
    if (!(invoice.balance > 0) || !invoice.customerId) continue
    const days = daysOverdue(invoice.dueDate, today)
    const row = { ...invoice, daysOverdue: days, bucket: bucketOf(days) }
    byCustomer.set(invoice.customerId, [...(byCustomer.get(invoice.customerId) || []), row])
  }
  for (const list of byCustomer.values()) list.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
  return byCustomer
}

const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0)

// Everything the Overview and Collections screens show.
// `joined` is joinByEmail's result; `remindersByContact` maps a contact id to its reminder notes, newest first.
// `historyMissing` holds the contact ids whose notes could not all be read:
// their rows say so (`historyUnavailable`), never "never reminded".
export function buildCollections({ joined, invoices, remindersByContact = new Map(), historyMissing = new Set(), today }) {
  const openByCustomer = openInvoicesByCustomer(invoices, today)
  const rows = []
  for (const { customer, contact } of joined.customers) {
    const open = openByCustomer.get(customer.id)
    if (!open?.length) continue
    const overdue = open.filter((i) => i.daysOverdue > 0)
    // The oldest invoice's days overdue; negative when nothing is due yet.
    const maxDays = Math.max(...open.map((i) => i.daysOverdue))
    const reminders = (contact && remindersByContact.get(contact.id)) || []
    rows.push({
      id: customer.id,
      name: customer.name,
      company: customer.company || contact?.company || null,
      email: customer.email,
      phone: customer.phone || contact?.phone || null,
      contact: contact && {
        id: contact.id,
        name: contact.name,
        firstName: contact.firstName,
        email: contact.email,
        phone: contact.phone,
        jobTitle: contact.jobTitle,
      },
      invoices: open,
      currency: open[0].currency,
      owed: sum(open, (i) => i.balance),
      overdue: sum(overdue, (i) => i.balance),
      openInvoices: open.length,
      oldestDue: open[0].dueDate,
      daysOverdue: maxDays,
      tone: toneOf(maxDays),
      score: chaseScore(open),
      reminders,
      lastReminder: reminders[0]?.at || null,
      historyUnavailable: Boolean(contact && historyMissing.has(contact.id)),
    })
  }
  rows.sort((a, b) => b.owed - a.owed)

  const allOpen = rows.flatMap((r) => r.invoices)
  // Every invoice of a joined customer, paid ones too: they were outstanding before.
  const joinedIds = new Set(joined.customers.map(({ customer }) => customer.id))
  const trendInvoices = invoices.filter((i) => joinedIds.has(i.customerId))
  return {
    currency: rows[0]?.currency || 'USD',
    summary: {
      outstanding: sum(rows, (r) => r.owed),
      overdue: sum(rows, (r) => r.overdue),
      customers: rows.length,
    },
    ageing: BUCKETS.map((b) => {
      const inBucket = allOpen.filter((i) => i.bucket === b.key)
      return { key: b.key, label: b.label, amount: sum(inBucket, (i) => i.balance), invoices: inBucket.length }
    }),
    trend: buildTrend(trendInvoices, today),
    chaseFirst: chaseFirst(rows).map((r) => r.id),
    customers: rows,
    // Left-out customers who owe money: the ones the screens would otherwise miss.
    leftOut: joined.leftOut
      .map(({ email, customers }) => ({ email, customers: customers.filter((c) => openByCustomer.get(c.id)?.length).map((c) => c.name) }))
      .filter((group) => group.customers.length),
  }
}

// The 5 customers to chase first: overdue amount, with older debt counting more.
export function chaseFirst(rows, count = 5) {
  return rows
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.daysOverdue - a.daysOverdue)
    .slice(0, count)
}
