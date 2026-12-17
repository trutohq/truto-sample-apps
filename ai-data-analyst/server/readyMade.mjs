// Six ready-made questions. Each runs the same query engine Claude uses
// (runQuery and calculate) and builds its answer with the same code, so
// `npm run demo` shows the real path without an Anthropic key.
import { buildAnswer } from './answer.mjs'
import { appLabel } from './dataset.mjs'
import { calculate, createResultStore, runQuery } from './query.mjs'

const DAY_MS = 86_400_000
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const monthStart = (day) => `${day.slice(0, 7)}-01`
function addMonths(day, n) {
  const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 10)
}
// The same day `n` months ago, or that month's last day when it is shorter.
export function sameDayMonthsAgo(day, n) {
  const start = addMonths(day, -n)
  const end = addDays(addMonths(day, -n + 1), -1)
  const same = `${start.slice(0, 8)}${day.slice(8, 10)}`
  return same < end ? same : end
}
export const quarterStart =(day) => `${day.slice(0, 4)}-${String(Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`

export function money(amount, currency = 'usd') {
  if (amount === null || amount === undefined) return 'nothing'
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 0 }).format(amount)
  } catch {
    return `${Math.round(amount).toLocaleString('en-US')} ${currency.toUpperCase()}`
  }
}
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

// The currency most charges are in.
function mainCurrency(rows) {
  const counts = new Map()
  for (const r of rows) if (r.currency) counts.set(r.currency, (counts.get(r.currency) || 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || 'usd'
}

export const READY_MADE = [
  {
    id: 'revenue',
    question: 'How is revenue this month compared with last month?',
    needs: ['stripe'],
    run({ tables, store, today }) {
      const currency = mainCurrency(tables.charges)
      const paid = [
        { column: 'status', op: 'eq', value: 'succeeded' },
        { column: 'currency', op: 'eq', value: currency },
      ]
      const sum = [{ op: 'sum', column: 'net_amount', as: 'revenue' }]
      const thisMonth = monthStart(today)
      const lastMonth = addMonths(today, -1)
      // The same days of last month: up to today's day, or the month's end.
      const lastMonthEnd = addDays(thisMonth, -1)
      const sameDaysEnd = sameDayMonthsAgo(today, 1)
      const now = runQuery(tables, { table: 'charges', filters: [...paid, { column: 'created_date', op: 'gte', value: thisMonth }, { column: 'created_date', op: 'lte', value: today }], metrics: sum }, store)
      const before = runQuery(tables, { table: 'charges', filters: [...paid, { column: 'created_date', op: 'gte', value: lastMonth }, { column: 'created_date', op: 'lte', value: sameDaysEnd }], metrics: sum }, store)
      const full = runQuery(tables, { table: 'charges', filters: [...paid, { column: 'created_date', op: 'gte', value: lastMonth }, { column: 'created_date', op: 'lte', value: lastMonthEnd }], metrics: sum }, store)
      const trend = runQuery(
        tables,
        { table: 'charges', filters: [...paid, { column: 'created_date', op: 'gte', value: addMonths(today, -11) }, { column: 'created_date', op: 'lte', value: today }], group_by: [{ column: 'created_date', bucket: 'month' }], metrics: sum },
        store,
      )
      const a = now.rows[0].revenue ?? 0
      const b = before.rows[0].revenue ?? 0
      let change = ''
      if (b) {
        const pct = calculate({ op: 'percent_change', a: { result_id: now.id, column: 'revenue' }, b: { result_id: before.id, column: 'revenue' } }, store).rows[0].value
        change = pct === 0 ? ', the same' : `, ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}%`
      }
      return {
        text: `Revenue so far this month is ${money(a, currency)}, against ${money(b, currency)} over the same days last month${change}. Last month in full brought in ${money(full.rows[0].revenue ?? 0, currency)}.`,
        chart: { type: 'line', result_id: trend.id, x: 'created_date_month', y: 'revenue', title: `Revenue by month (${currency.toUpperCase()})` },
        source_result_ids: [now.id, before.id, full.id],
      }
    },
  },
  {
    id: 'stuck-deals',
    question: 'Which open deals are stuck in the same stage for more than 30 days?',
    needs: ['hubspot'],
    run({ tables, store }) {
      const filters = [
        { column: 'is_closed', op: 'eq', value: false },
        { column: 'days_in_stage', op: 'gt', value: 30 },
      ]
      const list = runQuery(tables, { table: 'deals', filters, columns: ['name', 'company_name', 'stage', 'amount', 'days_in_stage'], sort: [{ column: 'amount', direction: 'desc' }] }, store)
      const total = runQuery(tables, { table: 'deals', filters, metrics: [{ op: 'count' }, { op: 'sum', column: 'amount', as: 'amount' }] }, store)
      if (!list.row_count) {
        return { text: 'No open deal has been in the same stage for more than 30 days.', chart: { type: 'none' }, source_result_ids: [total.id] }
      }
      const top = list.rows[0]
      return {
        text: `${count(total.rows[0].count, 'open deal has', 'open deals have')} sat in the same stage for more than 30 days, worth ${money(total.rows[0].amount)} in all. The largest is ${top.name}, at ${money(top.amount)}, in "${top.stage}" for ${top.days_in_stage} days.`,
        chart: { type: 'table', result_id: list.id, title: 'Open deals in the same stage for more than 30 days' },
        source_result_ids: [list.id, total.id],
      }
    },
  },
  {
    id: 'tickets-late-payment',
    question: 'Do customers with open support tickets pay their invoices later?',
    needs: ['stripe', 'zendesk'],
    run({ tables, store }) {
      const withTickets = runQuery(tables, { table: 'tickets', filters: [{ column: 'is_open', op: 'eq', value: true }, { column: 'company_domain', op: 'not_empty' }], group_by: ['company_domain'], metrics: [{ op: 'count', as: 'open_tickets' }] }, store)
      const late = [{ column: 'days_late', op: 'not_empty' }]
      const avg = [{ op: 'avg', column: 'days_late', as: 'avg_days_late' }, { op: 'count', as: 'invoices' }]
      const inside = runQuery(tables, { table: 'invoices', filters: [...late, { column: 'company_domain', op: 'in_result', result_id: withTickets.id }], metrics: avg }, store)
      const outside = runQuery(tables, { table: 'invoices', filters: [...late, { column: 'company_domain', op: 'not_in_result', result_id: withTickets.id }], metrics: avg }, store)
      const unmatched = runQuery(tables, { table: 'invoices', filters: [...late, { column: 'company_domain', op: 'is_empty' }], metrics: [{ op: 'count', as: 'invoices' }] }, store)
      const x = inside.rows[0].avg_days_late
      const y = outside.rows[0].avg_days_late
      if (x === null || y === null) {
        return { text: 'There are not enough due invoices on both sides to compare: one group has none.', chart: { type: 'none' }, source_result_ids: [inside.id, outside.id] }
      }
      const diff = calculate({ op: 'difference', a: { result_id: inside.id, column: 'avg_days_late' }, b: { result_id: outside.id, column: 'avg_days_late' } }, store).rows[0].value
      const side = calculate(
        {
          op: 'compare',
          values: [
            { result_id: inside.id, column: 'avg_days_late', label: 'With open tickets' },
            { result_id: outside.id, column: 'avg_days_late', label: 'Without open tickets' },
          ],
        },
        store,
      )
      const n = unmatched.rows[0].invoices
      const verdict = diff > 0 ? `${Math.abs(diff)} days later` : diff < 0 ? `${Math.abs(diff)} days earlier` : 'at the same time'
      return {
        text: `Customers with open tickets (${count(withTickets.row_count, 'company', 'companies')}) paid ${verdict} on average: ${x} days after the due date, against ${y} days for the others.${n ? ` ${count(n, 'invoice')} from personal email addresses could not be matched to a company and ${n === 1 ? 'is' : 'are'} left out.` : ''}`,
        chart: { type: 'bar', result_id: side.id, x: 'label', y: 'value', title: 'Average days paid after the due date' },
        source_result_ids: [withTickets.id, inside.id, outside.id, unmatched.id],
      }
    },
  },
  {
    id: 'churn',
    question: 'Who cancelled in the last 6 months, and how much did we lose?',
    needs: ['stripe'],
    run({ tables, store, today }) {
      const filters = [
        { column: 'status', op: 'eq', value: 'canceled' },
        { column: 'canceled_date', op: 'gte', value: sameDayMonthsAgo(today, 6) },
      ]
      const list = runQuery(tables, { table: 'subscriptions', filters, columns: ['customer_name', 'company_domain', 'monthly_amount', 'currency', 'canceled_date'], sort: [{ column: 'monthly_amount', direction: 'desc' }] }, store)
      if (!list.row_count) return { text: 'No subscription was cancelled in the last 6 months.', chart: { type: 'none' }, source_result_ids: [list.id] }
      const currency = list.rows[0].currency || 'usd'
      const total = runQuery(tables, { table: 'subscriptions', filters: [...filters, { column: 'currency', op: 'eq', value: currency }], metrics: [{ op: 'count' }, { op: 'sum', column: 'monthly_amount', as: 'monthly_amount' }] }, store)
      const top = list.rows[0]
      let tickets = ''
      const ids = [list.id, total.id]
      if (tables.tickets && top.company_domain) {
        const t = runQuery(tables, { table: 'tickets', filters: [{ column: 'company_domain', op: 'eq', value: top.company_domain }], metrics: [{ op: 'count' }] }, store)
        ids.push(t.id)
        tickets = ` They had opened ${count(t.rows[0].count, 'support ticket')}.`
      }
      return {
        text: `${count(list.row_count, 'customer')} cancelled in the last 6 months, worth ${money(total.rows[0].monthly_amount, currency)} a month in ${currency.toUpperCase()}. The largest was ${top.customer_name}, at ${money(top.monthly_amount, currency)} a month.${tickets}`,
        chart: { type: 'table', result_id: list.id, title: 'Subscriptions cancelled in the last 6 months' },
        source_result_ids: ids,
      }
    },
  },
  {
    id: 'pipeline',
    question: 'How much is in the open pipeline, stage by stage?',
    needs: ['hubspot'],
    run({ tables, store }) {
      const open = [{ column: 'is_closed', op: 'eq', value: false }]
      const byStage = runQuery(tables, { table: 'deals', filters: open, group_by: ['stage_order', 'stage'], metrics: [{ op: 'sum', column: 'amount', as: 'amount' }, { op: 'count', as: 'deals' }], sort: [{ column: 'stage_order' }] }, store)
      const total = runQuery(tables, { table: 'deals', filters: open, metrics: [{ op: 'sum', column: 'amount', as: 'amount' }, { op: 'count', as: 'deals' }] }, store)
      if (!total.rows[0].deals) return { text: 'There are no open deals.', chart: { type: 'none' }, source_result_ids: [total.id] }
      const biggest = [...byStage.rows].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))[0]
      return {
        text: `The open pipeline holds ${money(total.rows[0].amount)} across ${count(total.rows[0].deals, 'deal')}. The largest stage is "${biggest.stage}", with ${money(biggest.amount)} in ${count(biggest.deals, 'deal')}.`,
        chart: { type: 'bar', result_id: byStage.id, x: 'stage', y: 'amount', title: 'Open pipeline by stage' },
        source_result_ids: [byStage.id, total.id],
      }
    },
  },
  {
    id: 'top-tickets',
    question: 'Which companies opened the most support tickets this quarter?',
    needs: ['zendesk'],
    run({ tables, store, today }) {
      const quarter = [{ column: 'created_date', op: 'gte', value: quarterStart(today) }, { column: 'created_date', op: 'lte', value: today }]
      const top = runQuery(tables, { table: 'tickets', filters: [...quarter, { column: 'organization_name', op: 'not_empty' }], group_by: ['organization_name'], metrics: [{ op: 'count', as: 'tickets' }], sort: [{ column: 'tickets', direction: 'desc' }, { column: 'organization_name' }], limit: 10 }, store)
      const all = runQuery(tables, { table: 'tickets', filters: quarter, metrics: [{ op: 'count', as: 'tickets' }] }, store)
      if (!top.rows.length) return { text: 'No company opened a support ticket this quarter.', chart: { type: 'none' }, source_result_ids: [all.id] }
      const first = top.rows[0]
      return {
        text: `${first.organization_name} opened the most support tickets this quarter: ${first.tickets} of ${count(all.rows[0].tickets, 'ticket')} in all.`,
        chart: { type: 'bar', result_id: top.id, x: 'organization_name', y: 'tickets', title: 'Support tickets this quarter, top 10 companies' },
        source_result_ids: [top.id, all.id],
      }
    },
  },
]

// The answer to one ready-made question; `missing` when an app it needs is
// not connected.
export function answerReadyMade(id, { tables, today, connected }) {
  const q = READY_MADE.find((r) => r.id === id)
  if (!q) return null
  const missing = q.needs.filter((app) => !connected.includes(app))
  if (missing.length) {
    return { question: q.question, missing, text: `Connect ${missing.map(appLabel).join(' and ')} to answer this.`, chart: null, sources: [], unchecked: [] }
  }
  const store = createResultStore()
  const answer = buildAnswer(q.run({ tables, store, today }), { store, tables, question: q.question })
  return { question: q.question, missing: [], ...answer }
}
