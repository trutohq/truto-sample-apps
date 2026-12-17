// Stripe through Truto's Proxy API: customers, charges, refunds, invoices and
// subscriptions. Read-only. Amounts come in the currency's smallest unit and
// are turned into whole units here.
import { companyDomain, daysBetween, fromMinorUnits, isoDay, lower, MAX_RECORDS } from './common.mjs'

export async function readStripe(truto, accountId, { today, max = MAX_RECORDS } = {}) {
  // Stripe lists at most 100 a page (docs.stripe.com/api/pagination).
  const query = { integrated_account_id: accountId, limit: 100 }
  const list = (resource, extra = {}) => truto.listAll(`/proxy/${resource}`, { ...query, ...extra }, { max })
  const [customers, charges, refunds, invoices, subscriptions] = await Promise.all([
    list('customers'),
    list('charges'),
    list('refunds'),
    list('invoices'),
    // Without status=all Stripe leaves out cancelled subscriptions (docs.stripe.com/api/subscriptions/list).
    list('subscriptions', { status: 'all' }),
  ])
  const raw = { customers, charges, refunds, invoices, subscriptions }
  return {
    tables: stripeTables({ ...raw, today }),
    truncated: Object.entries(raw)
      .filter(([, items]) => items.truncated)
      .map(([name]) => name),
  }
}

export function stripeTables({ customers, charges, refunds, invoices, subscriptions, today }) {
  const customerRows = customers.map(customerRow)
  const byId = new Map(customerRows.map((c) => [c.id, c]))
  const chargeById = new Map(charges.map((ch) => [ch.id, ch]))
  const who = (id) => {
    const c = byId.get(String(id ?? ''))
    return { customer_id: id ? String(id) : null, customer_name: c?.name || null, company_domain: c?.company_domain || null }
  }
  return {
    customers: customerRows,
    charges: charges.map((ch) => chargeRow(ch, who)),
    refunds: refunds.map((r) => refundRow(r, chargeById, who)),
    invoices: invoices.map((inv) => invoiceRow(inv, who, today)),
    subscriptions: subscriptions.map((s) => subscriptionRow(s, who)),
  }
}

export function customerRow(c) {
  return {
    id: String(c?.id ?? ''),
    name: c?.name || c?.email || null,
    email: lower(c?.email),
    // Null for a personal address (gmail.com and the like): it names no company.
    company_domain: companyDomain(c?.email),
    created_date: isoDay(c?.created),
  }
}

export function chargeRow(ch, who = () => ({})) {
  const currency = lower(ch?.currency) || null
  const amount = fromMinorUnits(ch?.amount, currency)
  const refunded = fromMinorUnits(ch?.amount_refunded ?? 0, currency)
  return {
    id: String(ch?.id ?? ''),
    ...who(ch?.customer),
    status: ch?.status || null,
    amount,
    amount_refunded: refunded,
    // What the charge brought in after refunds; 0 for a charge that did not succeed.
    net_amount: ch?.status === 'succeeded' && amount !== null ? round2(amount - (refunded || 0)) : 0,
    currency,
    created_date: isoDay(ch?.created),
    invoice_id: ch?.invoice ? String(ch.invoice) : null,
    description: ch?.description || null,
  }
}

export function refundRow(r, chargeById = new Map(), who = () => ({})) {
  const currency = lower(r?.currency) || null
  const charge = chargeById.get(r?.charge)
  return {
    id: String(r?.id ?? ''),
    ...who(charge?.customer),
    charge_id: r?.charge ? String(r.charge) : null,
    status: r?.status || null,
    amount: fromMinorUnits(r?.amount, currency),
    currency,
    created_date: isoDay(r?.created),
  }
}

export function invoiceRow(inv, who = () => ({}), today) {
  const currency = lower(inv?.currency) || null
  const due = isoDay(inv?.due_date)
  const paid = isoDay(inv?.status_transitions?.paid_at)
  // Days after the due date it was paid (negative: early). Still unpaid and
  // past due: the days late so far. Not yet due, or no due date: null.
  let daysLate = null
  if (due && paid) daysLate = daysBetween(due, paid)
  else if (due && inv?.status === 'open' && today && due < today) daysLate = daysBetween(due, today)
  return {
    id: String(inv?.id ?? ''),
    number: inv?.number || null,
    ...who(inv?.customer),
    status: inv?.status || null,
    amount_due: fromMinorUnits(inv?.amount_due, currency),
    amount_paid: fromMinorUnits(inv?.amount_paid, currency),
    currency,
    created_date: isoDay(inv?.created),
    due_date: due,
    paid_date: paid,
    days_late: daysLate,
  }
}

export function subscriptionRow(s, who = () => ({})) {
  const currency = lower(s?.currency) || null
  // What it bills a month: each item's price times its quantity, yearly prices divided by 12.
  let monthly = 0
  for (const item of s?.items?.data || []) {
    const price = item?.price || item?.plan || {}
    const unit = fromMinorUnits(price.unit_amount ?? price.amount ?? 0, price.currency || currency) || 0
    const recurring = price.recurring || { interval: price.interval, interval_count: price.interval_count }
    const count = Number(recurring?.interval_count) || 1
    const perMonth = { day: 30, week: 52 / 12, month: 1, year: 1 / 12 }[recurring?.interval] ?? 1
    monthly += (unit * (Number(item?.quantity) || 1) * perMonth) / count
  }
  return {
    id: String(s?.id ?? ''),
    ...who(s?.customer),
    status: s?.status || null,
    monthly_amount: round2(monthly),
    currency,
    started_date: isoDay(s?.start_date ?? s?.created),
    canceled_date: isoDay(s?.canceled_at),
    ended_date: isoDay(s?.ended_at),
  }
}

const round2 = (n) => Math.round(n * 100) / 100
