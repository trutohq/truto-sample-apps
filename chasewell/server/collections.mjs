// Who owes money, how late they are, and who to chase first: QuickBooks
// customers and invoices joined to HubSpot contacts by email.
import { BUCKETS, bucketOf, chaseScore, daysOverdue } from '../shared/ageing.mjs'
import { roundMoney } from '../shared/format.mjs'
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

// The business's own (home) currency, read from every fetched invoice, paid
// ones too. QuickBooks writes an exchange rate only on invoices of a company
// with multicurrency on, and the home currency's rate is always 1, so a
// currency with any invoice at another rate is never the home one. Of the
// rest, one whose invoices carry a rate of 1 wins, then the one with the most
// invoices. Null when every invoice is at a rate other than 1: the home
// currency is then unknown, and the totals show without a currency symbol.
export function homeCurrencyOf(invoices) {
  const stats = new Map()
  for (const invoice of invoices) {
    const s = stats.get(invoice.currency) || { count: 0, one: false, other: false }
    s.count++
    if (invoice.exchangeRate === 1) s.one = true
    else if (invoice.exchangeRate != null) s.other = true
    stats.set(invoice.currency, s)
  }
  const candidates = [...stats].filter(([, s]) => !s.other)
  candidates.sort(([, a], [, b]) => Number(b.one) - Number(a.one) || b.count - a.count)
  return candidates[0]?.[0] || null
}

// One amount of an invoice (its balance or its total) in the home currency:
// the amount itself in the home currency, else QuickBooks' own home amount,
// else the amount at QuickBooks' exchange rate. Null when QuickBooks gives
// neither: the invoice cannot be added to the totals.
function inHome(invoice, home, amount, given) {
  if (home && invoice.currency === home) return amount
  if (given != null) return given
  if (invoice.exchangeRate != null) return roundMoney(amount * invoice.exchangeRate, home)
  return null
}

export function withHomeAmounts(invoice, home) {
  return {
    ...invoice,
    homeBalance: inHome(invoice, home, invoice.balance, invoice.homeBalance),
    homeTotal: inHome(invoice, home, invoice.total, invoice.homeTotal),
  }
}

// A customer's open balances, one for each currency its invoices are in
// (QuickBooks bills a customer in one currency, so usually one), in the
// order its invoices fall due.
export function balancesOf(open) {
  const byCurrency = new Map()
  for (const invoice of open) {
    const b = byCurrency.get(invoice.currency) || { currency: invoice.currency, owed: 0, overdue: 0 }
    b.owed += invoice.balance
    if (invoice.daysOverdue > 0) b.overdue += invoice.balance
    byCurrency.set(invoice.currency, b)
  }
  return [...byCurrency.values()].map((b) => ({ ...b, owed: roundMoney(b.owed, b.currency), overdue: roundMoney(b.overdue, b.currency) }))
}

// Open amounts grouped by currency: [{ currency, outstanding, invoices }].
function byCurrency(invoices) {
  const groups = new Map()
  for (const invoice of invoices) {
    const g = groups.get(invoice.currency) || { currency: invoice.currency, outstanding: 0, invoices: 0 }
    g.outstanding += invoice.balance
    g.invoices++
    groups.set(invoice.currency, g)
  }
  return [...groups.values()].map((g) => ({ ...g, outstanding: roundMoney(g.outstanding, g.currency) })).sort((a, b) => b.invoices - a.invoices)
}

const homeOf = (invoice) => invoice.homeBalance ?? 0

// Everything the Overview and Collections screens show.
// `joined` is joinByEmail's result; `remindersByContact` maps a contact id to its reminder notes, newest first.
// `historyMissing` holds the contact ids whose notes could not all be read:
// their rows say so (`historyUnavailable`), never "never reminded".
//
// Money: each invoice and customer keeps its own currency. Totals, ageing,
// the trend, the ranking and the scores are in the home currency, at
// QuickBooks' own rates, as QuickBooks' A/R ageing report does. An open
// invoice QuickBooks gives no rate for is left out of them and listed in
// `unconverted`.
export function buildCollections({ joined, invoices: read, remindersByContact = new Map(), historyMissing = new Set(), today }) {
  const home = homeCurrencyOf(read)
  const invoices = read.map((i) => withHomeAmounts(i, home))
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
      // The customer's own currency (of its first invoice due), and its
      // balances in each currency it is billed in.
      currency: open[0].currency,
      balances: balancesOf(open),
      // In the home currency: for sorting, shares and the totals.
      owed: roundMoney(sum(open, homeOf), home),
      overdue: roundMoney(sum(overdue, homeOf), home),
      openInvoices: open.length,
      oldestDue: open[0].dueDate,
      daysOverdue: maxDays,
      tone: toneOf(maxDays),
      score: chaseScore(open.map((i) => ({ ...i, balance: homeOf(i) }))),
      reminders,
      lastReminder: reminders[0]?.at || null,
      historyUnavailable: Boolean(contact && historyMissing.has(contact.id)),
    })
  }
  rows.sort((a, b) => b.owed - a.owed)

  const allOpen = rows.flatMap((r) => r.invoices)
  // Every invoice of a joined customer, paid ones too: they were outstanding before.
  const joinedIds = new Set(joined.customers.map(({ customer }) => customer.id))
  // In the home currency, and only invoices that have a home amount, so
  // today's point is Outstanding.
  const trendInvoices = invoices
    .filter((i) => joinedIds.has(i.customerId) && i.homeBalance != null && i.homeTotal != null)
    .map((i) => ({ ...i, balance: i.homeBalance, total: i.homeTotal }))
  const converted = allOpen.filter((i) => i.homeBalance != null)
  return {
    // The home currency; null when QuickBooks does not say which it is.
    currency: home,
    summary: {
      outstanding: roundMoney(sum(converted, homeOf), home),
      overdue: roundMoney(sum(converted.filter((i) => i.daysOverdue > 0), homeOf), home),
      customers: rows.length,
    },
    ageing: BUCKETS.map((b) => {
      const inBucket = converted.filter((i) => i.bucket === b.key)
      return { key: b.key, label: b.label, amount: roundMoney(sum(inBucket, homeOf), home), invoices: inBucket.length }
    }),
    // Open invoices in other currencies that the totals include, in their own currency.
    otherCurrencies: byCurrency(converted.filter((i) => i.currency !== home)),
    // Open invoices the totals leave out: QuickBooks gives no exchange rate for them.
    unconverted: byCurrency(allOpen.filter((i) => i.homeBalance == null)),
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
