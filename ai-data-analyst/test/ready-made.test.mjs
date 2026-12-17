// Each ready-made answer, checked against numbers worked out here straight
// from the raw seed records, in plain JavaScript: not through the readers'
// rows, the query engine or the calculate tool the answers use.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { analystSeed, HUBSPOT_ACCOUNT_ID, STRIPE_ACCOUNT_ID, ZENDESK_ACCOUNT_ID } from './seed.mjs'
import { createTrutoClient } from '../server/truto.mjs'
import { readHubSpot } from '../server/sources/hubspot.mjs'
import { readStripe } from '../server/sources/stripe.mjs'
import { readZendesk } from '../server/sources/zendesk.mjs'
import { answerReadyMade, READY_MADE } from '../server/readyMade.mjs'

const today = '2026-12-17'
const seed = analystSeed({ today })
const raw = Object.fromEntries(seed.map((a) => [a.integration.name, a.data]))

// Plain helpers, written again here on purpose.
const day = (v) => (typeof v === 'number' ? new Date(v * 1000) : new Date(v)).toISOString().slice(0, 10)
const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
const round1 = (x) => Math.round(x * 10) / 10
const usd = (x) => `$${Math.round(x).toLocaleString('en-US')}`
const FREE = new Set(['gmail.com', 'outlook.com', 'yahoo.com', 'hotmail.com', 'icloud.com', 'proton.me', 'protonmail.com'])
const domainOf = (email) => {
  const d = email.toLowerCase().split('@')[1]
  return FREE.has(d) ? null : d
}

let tables
before(async () => {
  const fake = await startFakeTruto({ accounts: seed, today })
  const truto = createTrutoClient({ token: VALID_TOKEN, apiUrl: fake.url, log: () => {}, sleep: async () => {} })
  const parts = await Promise.all([
    readHubSpot(truto, HUBSPOT_ACCOUNT_ID, { today }),
    readStripe(truto, STRIPE_ACCOUNT_ID, { today }),
    readZendesk(truto, ZENDESK_ACCOUNT_ID, { today }),
  ])
  tables = Object.assign({}, ...parts.map((p) => p.tables))
  await fake.close()
})

const ask = (id, connected = ['hubspot', 'stripe', 'zendesk']) => answerReadyMade(id, { tables, today, connected })

describe('ready-made answers match the seed', () => {
  test('revenue this month against the same days last month', () => {
    const net = (from, to) =>
      raw.stripe.charges
        .filter((c) => c.status === 'succeeded' && day(c.created) >= from && day(c.created) <= to)
        .reduce((s, c) => s + (c.amount - c.amount_refunded) / 100, 0)
    const now = net('2026-12-01', today)
    const before = net('2026-11-01', '2026-11-17')
    const full = net('2026-11-01', '2026-11-30')
    const pct = round1(((now - before) / before) * 100)
    const answer = ask('revenue')
    assert.match(answer.text, new RegExp(`is \\${usd(now)}, against \\${usd(before)}`))
    assert.ok(answer.text.includes(`${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}%`), answer.text)
    assert.ok(answer.text.includes(`in full brought in ${usd(full)}`), answer.text)
    assert.equal(answer.chart.type, 'line')
    assert.equal(answer.chart.rows.length, 12)
  })

  test('open deals stuck for more than 30 days', () => {
    const stuck = raw.hubspot.deals
      .map((d) => d.properties)
      .filter((p) => p.hs_is_closed === 'false')
      .filter((p) => days(day(p.hs_v2_date_entered_current_stage || p.hs_lastmodifieddate), today) > 30)
      .sort((a, b) => Number(b.amount) - Number(a.amount))
    const total = stuck.reduce((s, p) => s + Number(p.amount), 0)
    const top = stuck[0]
    const answer = ask('stuck-deals')
    assert.ok(answer.text.startsWith(`${stuck.length} open deals have`), answer.text)
    assert.ok(answer.text.includes(`worth ${usd(total)} in all`), answer.text)
    assert.ok(answer.text.includes(`${top.dealname}, at ${usd(Number(top.amount))}`), answer.text)
    assert.equal(top.dealname, 'Halvorsen Freight – Enterprise platform')
    assert.ok(answer.text.includes('for 74 days'), answer.text)
    assert.equal(answer.chart.rows.length, stuck.length)
  })

  test('customers with open tickets and how late they pay', () => {
    const OPEN = new Set(['new', 'open', 'pending', 'hold'])
    const orgDomain = new Map(raw.zendesk.organizations.map((o) => [o.id, o.domain_names.map((d) => (FREE.has(d) ? null : d)).find(Boolean) || null]))
    const withTickets = new Set(raw.zendesk.tickets.filter((t) => OPEN.has(t.status) && orgDomain.get(t.organization_id)).map((t) => orgDomain.get(t.organization_id)))
    const customerDomain = new Map(raw.stripe.customers.map((c) => [c.id, domainOf(c.email)]))
    const late = raw.stripe.invoices
      .map((inv) => {
        const due = day(inv.due_date)
        const paid = inv.status_transitions.paid_at ? day(inv.status_transitions.paid_at) : null
        const value = paid ? days(due, paid) : inv.status === 'open' && due < today ? days(due, today) : null
        return { value, domain: customerDomain.get(inv.customer) }
      })
      .filter((x) => x.value !== null)
    const avg = (xs) => round1(xs.reduce((s, x) => s + x.value, 0) / xs.length)
    const inside = avg(late.filter((x) => x.domain && withTickets.has(x.domain)))
    // Invoices that match no company are in neither group: the text says they are left out.
    const outside = avg(late.filter((x) => x.domain && !withTickets.has(x.domain)))
    const unmatched = late.filter((x) => !x.domain).length
    const answer = ask('tickets-late-payment')
    assert.ok(answer.text.includes(`(${withTickets.size} companies) paid ${round1(inside - outside)} days later`), answer.text)
    assert.ok(answer.text.includes(`${inside} days after the due date, against ${outside} days`), answer.text)
    // Personal email addresses join no company (free-mail finding).
    assert.ok(unmatched > 0)
    assert.ok(answer.text.includes(`${unmatched} invoices from personal email addresses could not be matched`), answer.text)
  })

  test('customers who cancelled in the last 6 months', () => {
    const cancelled = raw.stripe.subscriptions
      .filter((s) => s.status === 'canceled' && day(s.canceled_at) >= '2026-06-17')
      .map((s) => {
        const price = s.items.data[0].price
        const monthly = price.unit_amount / 100 / (price.recurring.interval === 'year' ? 12 : 1)
        return { monthly, customer: raw.stripe.customers.find((c) => c.id === s.customer) }
      })
      .sort((a, b) => b.monthly - a.monthly)
    const total = cancelled.reduce((s, x) => s + x.monthly, 0)
    const top = cancelled[0]
    const org = raw.zendesk.organizations.find((o) => o.domain_names.includes(domainOf(top.customer.email)))
    const tickets = raw.zendesk.tickets.filter((t) => t.organization_id === org.id).length
    const answer = ask('churn')
    assert.ok(answer.text.startsWith(`${cancelled.length} customers cancelled`), answer.text)
    assert.ok(answer.text.includes(`worth ${usd(total)} a month`), answer.text)
    assert.ok(answer.text.includes(`The largest was ${top.customer.name}, at ${usd(top.monthly)} a month. They had opened ${tickets} support tickets.`), answer.text)
    assert.equal(top.customer.name, 'Northpeak Logistics')
  })

  test('open pipeline by stage', () => {
    const open = raw.hubspot.deals.map((d) => d.properties).filter((p) => p.hs_is_closed === 'false')
    const byStage = new Map()
    for (const p of open) {
      const s = byStage.get(p.dealstage) || { amount: 0, deals: 0 }
      s.amount += Number(p.amount)
      s.deals += 1
      byStage.set(p.dealstage, s)
    }
    const [bigId, big] = [...byStage].sort((a, b) => b[1].amount - a[1].amount)[0]
    const label = raw.hubspot.pipelines[0].stages.find((s) => s.id === bigId).label
    const answer = ask('pipeline')
    assert.ok(answer.text.includes(`holds ${usd(open.reduce((s, p) => s + Number(p.amount), 0))} across ${open.length} deals`), answer.text)
    assert.ok(answer.text.includes(`"${label}", with ${usd(big.amount)} in ${big.deals} deals`), answer.text)
    assert.equal(answer.chart.rows.length, byStage.size)
  })

  test('companies with the most tickets this quarter', () => {
    const quarter = raw.zendesk.tickets.filter((t) => day(t.created_at) >= '2026-10-01' && day(t.created_at) <= today)
    const counts = new Map()
    for (const t of quarter) if (t.organization_id) counts.set(t.organization_id, (counts.get(t.organization_id) || 0) + 1)
    const [orgId, n] = [...counts].sort((a, b) => b[1] - a[1])[0]
    const name = raw.zendesk.organizations.find((o) => o.id === orgId).name
    const answer = ask('top-tickets')
    assert.equal(answer.text, `${name} opened the most support tickets this quarter: ${n} of ${quarter.length} tickets in all.`)
  })
})

describe('every ready-made answer', () => {
  for (const q of READY_MADE) {
    test(`${q.id}: every number in the text is in its source rows`, () => {
      const answer = ask(q.id)
      assert.deepEqual(answer.unchecked, [])
      assert.ok(answer.sources.length > 0)
      assert.ok(answer.sources.every((s) => s.rows.length > 0))
    })
    test(`${q.id}: names the app to connect when one it needs is missing`, () => {
      const answer = ask(q.id, [])
      assert.match(answer.text, /^Connect (HubSpot|Stripe|Zendesk)( and (Stripe|Zendesk))? to answer this\.$/)
      assert.equal(answer.chart, null)
    })
  }
})

describe('ready-made answers with more rows than a result shows', () => {
  test('late payment compares every company, also past the rows a result shows', () => {
    // 1,500 companies with open tickets pay 10 days late; 1,500 without pay
    // 2 days late. A join that saw only the first 1,000 companies would put
    // 500 of them on the wrong side.
    const n = 1500
    const big = {
      tickets: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, is_open: true, company_domain: `c${i}.example` })),
      invoices: [
        ...Array.from({ length: n }, (_, i) => ({ id: `a${i}`, company_domain: `c${i}.example`, days_late: 10 })),
        ...Array.from({ length: n }, (_, i) => ({ id: `b${i}`, company_domain: `d${i}.example`, days_late: 2 })),
      ],
    }
    const answer = answerReadyMade('tickets-late-payment', { tables: big, today, connected: ['stripe', 'zendesk'] })
    assert.ok(answer.text.includes('(1,500 companies) paid 8 days later'), answer.text)
    assert.ok(answer.text.includes('10 days after the due date, against 2 days'), answer.text)
  })
})
