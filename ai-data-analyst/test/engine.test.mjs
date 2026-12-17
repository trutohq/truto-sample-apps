// The query engine, the maths step and the number check.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bucketOf, calculate, createResultStore, MAX_RESULT_ROWS, QueryError, runQuery } from '../server/query.mjs'
import { buildAnswer, numbersIn, numbersNotInData } from '../server/answer.mjs'
import { MAX_TOOL_ROWS, toolView } from '../server/analyst.mjs'

const tables = {
  charges: [
    { id: 'ch1', customer_name: 'A', status: 'succeeded', amount: 100, amount_refunded: 0, net_amount: 100, currency: 'usd', created_date: '2026-11-03' },
    { id: 'ch2', customer_name: 'B', status: 'succeeded', amount: 250, amount_refunded: 50, net_amount: 200, currency: 'usd', created_date: '2026-11-20' },
    { id: 'ch3', customer_name: 'A', status: 'failed', amount: 80, amount_refunded: 0, net_amount: 0, currency: 'usd', created_date: '2026-12-01' },
    { id: 'ch4', customer_name: 'C', status: 'succeeded', amount: 300, amount_refunded: 0, net_amount: 300, currency: 'usd', created_date: '2026-12-05' },
  ],
  tickets: [
    { id: 't1', subject: 'x', status: 'open', is_open: true, company_domain: 'a.example', created_date: '2026-12-01' },
    { id: 't2', subject: 'y', status: 'solved', is_open: false, company_domain: 'b.example', created_date: '2026-12-02' },
    { id: 't3', subject: 'z', status: 'new', is_open: true, company_domain: null, created_date: '2026-12-03' },
  ],
  invoices: [
    { id: 'in1', company_domain: 'a.example', days_late: 10, currency: 'usd' },
    { id: 'in2', company_domain: 'b.example', days_late: 0, currency: 'usd' },
    { id: 'in3', company_domain: 'a.example', days_late: 20, currency: 'usd' },
    { id: 'in4', company_domain: null, days_late: 5, currency: 'usd' },
  ],
}

describe('runQuery', () => {
  test('sums per month bucket, in date order, and keeps the source rows', () => {
    const store = createResultStore()
    const r = runQuery(tables, { table: 'charges', filters: [{ column: 'status', op: 'eq', value: 'succeeded' }], group_by: [{ column: 'created_date', bucket: 'month' }], metrics: [{ op: 'sum', column: 'net_amount' }] }, store)
    assert.equal(r.id, 'r1')
    assert.deepEqual(r.rows, [
      { created_date_month: '2026-11', sum_net_amount: 300 },
      { created_date_month: '2026-12', sum_net_amount: 300 },
    ])
    assert.deepEqual(r.sources, [{ table: 'charges', ids: ['ch1', 'ch2', 'ch4'] }])
  })
  test('with no match, a metric still answers one row', () => {
    const r = runQuery(tables, { table: 'charges', filters: [{ column: 'status', op: 'eq', value: 'nope' }], metrics: [{ op: 'count' }, { op: 'sum', column: 'amount' }] }, createResultStore())
    assert.deepEqual(r.rows, [{ count: 0, sum_amount: null }])
  })
  test('in_result and not_in_result join on another result; empty values match neither', () => {
    const store = createResultStore()
    const open = runQuery(tables, { table: 'tickets', filters: [{ column: 'is_open', op: 'eq', value: true }], group_by: ['company_domain'] }, store)
    const inside = runQuery(tables, { table: 'invoices', filters: [{ column: 'company_domain', op: 'in_result', result_id: open.id }], metrics: [{ op: 'avg', column: 'days_late' }] }, store)
    const outside = runQuery(tables, { table: 'invoices', filters: [{ column: 'company_domain', op: 'not_in_result', result_id: open.id }], metrics: [{ op: 'count' }] }, store)
    assert.equal(inside.rows[0].avg_days_late, 15)
    assert.equal(outside.rows[0].count, 1)
  })
  test('a join uses every value of a result with more groups than it shows', () => {
    // 1,500 companies with an open ticket, one late invoice each: more than
    // the MAX_RESULT_ROWS a result shows.
    const n = MAX_RESULT_ROWS + 500
    const big = {
      tickets: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, is_open: true, company_domain: `c${i}.example` })),
      invoices: Array.from({ length: n }, (_, i) => ({ id: `in${i}`, company_domain: `c${i}.example`, days_late: 3, currency: 'usd' })),
    }
    const store = createResultStore()
    const open = runQuery(big, { table: 'tickets', group_by: ['company_domain'] }, store)
    assert.equal(open.row_count, n)
    assert.equal(open.rows.length, MAX_RESULT_ROWS)
    const inside = runQuery(big, { table: 'invoices', filters: [{ column: 'company_domain', op: 'in_result', result_id: open.id }], metrics: [{ op: 'count' }] }, store)
    const outside = runQuery(big, { table: 'invoices', filters: [{ column: 'company_domain', op: 'not_in_result', result_id: open.id }], metrics: [{ op: 'count' }] }, store)
    assert.equal(inside.rows[0].count, n)
    assert.equal(outside.rows[0].count, 0)
    // A row past the shown ones can still be picked by value.
    const last = calculate({ op: 'compare', values: [{ result_id: open.id, column: 'count', where: { column: 'company_domain', value: `c${n - 1}.example` } }] }, store)
    assert.equal(last.rows[0].value, 1)
  })
  test('a join on a result with a limit uses only the rows the limit keeps', () => {
    const store = createResultStore()
    const top = runQuery(tables, { table: 'invoices', filters: [{ column: 'company_domain', op: 'not_empty' }], columns: ['company_domain'], sort: [{ column: 'days_late', direction: 'desc' }], limit: 1 }, store)
    const inside = runQuery(tables, { table: 'invoices', filters: [{ column: 'company_domain', op: 'in_result', result_id: top.id }], metrics: [{ op: 'count' }] }, store)
    assert.equal(inside.rows[0].count, 2)
  })
  test('the note Claude reads gives the number of rows a join uses, after a limit too', () => {
    const many = { charges: Array.from({ length: 1500 }, (_, i) => ({ id: `ch${i}`, customer_name: `C${i}`, status: 'succeeded', amount: i, amount_refunded: 0, net_amount: i, currency: 'usd', created_date: '2026-12-01' })) }
    const store = createResultStore()
    const limited = toolView(runQuery(many, { table: 'charges', columns: ['customer_name'], limit: 300 }, store), store)
    assert.equal(limited.row_count, 1500)
    assert.equal(limited.rows.length, MAX_TOOL_ROWS)
    assert.match(limited.note, /The limit keeps 300 of the 1500 rows, so in_result and calculate use those 300\./)
    assert.doesNotMatch(limited.note, /use all/)
    const all = toolView(runQuery(many, { table: 'charges', columns: ['customer_name'] }, store), store)
    assert.match(all.note, /in_result and calculate use all 1500\./)
    // A limit under what is shown: every kept row is shown, and the note still says what a join uses.
    const small = toolView(runQuery(many, { table: 'charges', columns: ['customer_name'], limit: 5 }, store), store)
    assert.equal(small.rows.length, 5)
    assert.match(small.note, /The limit keeps 5 of the 1500 rows/)
    // No limit and few rows: no note.
    assert.equal(toolView(runQuery(tables, { table: 'charges' }, store), store).note, undefined)
  })
  test('refuses to add up amounts in different currencies', () => {
    const mixed = { charges: [...tables.charges, { id: 'ch5', status: 'succeeded', net_amount: 9, currency: 'eur', created_date: '2026-12-06' }] }
    assert.throws(() => runQuery(mixed, { table: 'charges', metrics: [{ op: 'sum', column: 'net_amount' }] }, createResultStore()), /mixes currencies/)
  })
  test('an unknown table, column, op or result is a QueryError Claude can read', () => {
    const store = createResultStore()
    assert.throws(() => runQuery(tables, { table: 'nope' }, store), QueryError)
    assert.throws(() => runQuery(tables, { table: 'deals' }, store), /not connected/)
    assert.throws(() => runQuery(tables, { table: 'charges', filters: [{ column: 'nope', op: 'eq', value: 1 }] }, store), /not a column/)
    assert.throws(() => runQuery(tables, { table: 'charges', filters: [{ column: 'amount', op: 'like', value: 1 }] }, store), /Unknown filter/)
    assert.throws(() => runQuery(tables, { table: 'charges', filters: [{ column: 'amount', op: 'in_result', result_id: 'r9' }] }, store), /no result/)
  })
  test('buckets', () => {
    assert.equal(bucketOf('2026-12-17', 'quarter'), '2026-Q4')
    assert.equal(bucketOf('2026-12-17', 'week'), '2026-12-14')
    assert.equal(bucketOf('2026-12-17', 'year'), '2026')
  })
})

describe('calculate', () => {
  const twoSums = () => {
    const store = createResultStore()
    const a = runQuery(tables, { table: 'charges', filters: [{ column: 'created_date', op: 'gte', value: '2026-12-01' }], metrics: [{ op: 'sum', column: 'net_amount', as: 'revenue' }] }, store)
    const b = runQuery(tables, { table: 'charges', filters: [{ column: 'created_date', op: 'lt', value: '2026-12-01' }], metrics: [{ op: 'sum', column: 'net_amount', as: 'revenue' }] }, store)
    return { store, a, b }
  }
  test('difference, ratio, percent change and share are stored as results', () => {
    const { store, a, b } = twoSums()
    const ref = (r) => ({ result_id: r.id, column: 'revenue' })
    assert.equal(calculate({ op: 'difference', a: ref(a), b: ref(b) }, store).rows[0].value, 0)
    const change = calculate({ op: 'percent_change', a: ref(a), b: { result_id: b.id, column: 'revenue' } }, store)
    assert.equal(change.id, 'r4')
    assert.equal(change.rows[0].value, 0)
    assert.equal(calculate({ op: 'share', a: ref(a), b: ref(b) }, store).rows[0].value, 100)
    assert.equal(calculate({ op: 'ratio', a: ref(a), b: ref(b) }, store).rows[0].value, 1)
    // The sources of both sides are kept.
    assert.deepEqual(change.sources[0].ids.sort(), ['ch1', 'ch2', 'ch3', 'ch4'])
  })
  test('compare puts values side by side for one chart', () => {
    const { store, a, b } = twoSums()
    const c = calculate({ op: 'compare', values: [{ result_id: a.id, column: 'revenue', label: 'December' }, { result_id: b.id, column: 'revenue', label: 'November' }] }, store)
    assert.deepEqual(c.rows, [{ label: 'December', value: 300 }, { label: 'November', value: 300 }])
  })
  test('a ratio over zero is empty, not infinite', () => {
    const store = createResultStore()
    const zero = runQuery(tables, { table: 'charges', filters: [{ column: 'status', op: 'eq', value: 'nope' }], metrics: [{ op: 'count' }] }, store)
    const all = runQuery(tables, { table: 'charges', metrics: [{ op: 'count' }] }, store)
    assert.equal(calculate({ op: 'percent_change', a: { result_id: all.id, column: 'count' }, b: { result_id: zero.id, column: 'count' } }, store).rows[0].value, null)
  })
})

describe('the number check', () => {
  test('reads money, percents, k and M', () => {
    assert.deepEqual(
      numbersIn('Revenue was $12,345.50, up 12.5%, from 40k and $1.2M.').map((n) => n.value),
      [12345.5, 12.5, 40000, 1200000],
    )
  })
  test('skips dates, years, quarters, durations and ordinals', () => {
    assert.deepEqual(numbersIn('On 2026-12-01, December 3, 3 March 2026, in Q4 2026, for 30 days, the 2nd time, in 2025.'), [])
  })
  test('a percent change from calculate is not flagged', () => {
    const store = createResultStore()
    const a = runQuery(tables, { table: 'charges', filters: [{ column: 'created_date', op: 'gte', value: '2026-12-01' }, { column: 'status', op: 'eq', value: 'succeeded' }], metrics: [{ op: 'sum', column: 'net_amount', as: 'revenue' }] }, store)
    const b = runQuery(tables, { table: 'charges', filters: [{ column: 'customer_name', op: 'eq', value: 'A' }], metrics: [{ op: 'sum', column: 'net_amount', as: 'revenue' }] }, store)
    calculate({ op: 'percent_change', a: { result_id: a.id, column: 'revenue' }, b: { result_id: b.id, column: 'revenue' } }, store)
    // 300 against 100: up 200%.
    assert.deepEqual(numbersNotInData('Revenue is $300 this month, up 200% on $100.', store.all()), [])
  })
  test('a number in no result is flagged; one from the question is not', () => {
    const store = createResultStore()
    runQuery(tables, { table: 'charges', metrics: [{ op: 'count' }] }, store)
    assert.deepEqual(numbersNotInData('There are 4 charges worth $9,999.', store.all()), ['$9,999'])
    assert.deepEqual(numbersNotInData('The top 7 of 4 charges.', store.all(), 'Show the top 7'), [])
  })
  test('rounding in the text is allowed', () => {
    const store = createResultStore()
    store.add({ kind: 'aggregate', columns: ['v'], rows: [{ v: 1234567 }], row_count: 1, sources: [] })
    assert.deepEqual(numbersNotInData('About $1.2M, or $1,234,567.', store.all()), [])
    assert.deepEqual(numbersNotInData('About $1.3M.', store.all()), ['$1.3M'])
  })
})

describe('buildAnswer', () => {
  test('refuses a chart on a result or a column that does not exist', () => {
    const store = createResultStore()
    const r = runQuery(tables, { table: 'charges', group_by: ['status'], metrics: [{ op: 'count' }] }, store)
    assert.throws(() => buildAnswer({ text: 'x', chart: { type: 'bar', result_id: 'r9', x: 'status', y: 'count' } }, { store, tables }), /no result/)
    assert.throws(() => buildAnswer({ text: 'x', chart: { type: 'bar', result_id: r.id, x: 'nope', y: 'count' } }, { store, tables }), /needs x/)
    assert.throws(() => buildAnswer({ text: 'x', chart: { type: 'pie', result_id: r.id } }, { store, tables }), /Unknown chart/)
    assert.throws(() => buildAnswer({ text: '', chart: { type: 'none' } }, { store, tables }), /needs a text/)
  })
  test('gives the chart rows and the source records', () => {
    const store = createResultStore()
    const r = runQuery(tables, { table: 'charges', group_by: ['status'], metrics: [{ op: 'count' }] }, store)
    const a = buildAnswer({ text: '3 succeeded and 1 failed.', chart: { type: 'bar', result_id: r.id, x: 'status', y: 'count' } }, { store, tables })
    assert.equal(a.chart.rows.length, 2)
    assert.equal(a.sources[0].table, 'charges')
    assert.equal(a.sources[0].row_count, 4)
    assert.deepEqual(a.unchecked, [])
  })
})
