import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { balanceAt, balanceOn, shiftDay, trendChange, trendPoints, utcDay } from '../shared/trend.mjs'
import { buildCollections, joinByEmail } from '../server/collections.mjs'
import { readQuickBooksCustomer, readQuickBooksInvoice } from '../server/quickbooks.mjs'
import { northwindSeed } from './seed.mjs'

const TODAY = '2026-12-12'
const inv = (fields) => ({ total: 0, balance: 0, issuedDate: null, updatedAt: null, ...fields })

describe('trend maths', () => {
  it('counts an invoice paid in full at its total until the day it was paid', () => {
    const paid = inv({ total: 1000, balance: 0, issuedDate: '2026-10-01', updatedAt: '2026-11-20T10:00:00-08:00' })
    assert.equal(balanceOn(paid, '2026-09-30'), 0, 'nothing before it was issued')
    assert.equal(balanceOn(paid, '2026-10-01'), 1000)
    assert.equal(balanceOn(paid, '2026-11-19'), 1000)
    assert.equal(balanceOn(paid, '2026-11-20'), 0)
    assert.equal(balanceOn(paid, TODAY), 0)
  })

  it('counts a partly paid invoice at its total, then its balance', () => {
    const part = inv({ total: 1000, balance: 400, issuedDate: '2026-10-01', updatedAt: '2026-12-01T12:00:00Z' })
    assert.equal(balanceOn(part, '2026-11-30'), 1000)
    assert.equal(balanceOn(part, '2026-12-01'), 400)
  })

  it('reads the last update in UTC', () => {
    // 10 pm in California on 30 Nov is 1 Dec in UTC.
    assert.equal(utcDay('2026-11-30T22:00:00-08:00'), '2026-12-01')
    assert.equal(utcDay('not a time'), null)
    assert.equal(utcDay(null), null)
  })

  it('without a last update, counts the balance only from the issue date', () => {
    const noUpdate = inv({ total: 900, balance: 900, issuedDate: '2026-12-05' })
    assert.equal(balanceOn(noUpdate, '2026-12-04'), 0)
    assert.equal(balanceOn(noUpdate, '2026-12-05'), 900)
    const points = trendPoints([noUpdate], TODAY)
    // The points are 7 days apart, so 5 Dec is the second-last one.
    assert.deepEqual(points.map((p) => p.amount), [0, 0, 0, 0, 0, 0, 0, 900, 900])
  })

  it('counts an invoice edited after it was paid as unpaid until the edit (a known limit of the estimate)', () => {
    // Paid 60 days ago, emailed again yesterday: QuickBooks moves LastUpdatedTime to yesterday.
    const edited = inv({ total: 2000, balance: 0, issuedDate: shiftDay(TODAY, -90), updatedAt: `${shiftDay(TODAY, -1)}T09:00:00Z` })
    assert.equal(balanceOn(edited, shiftDay(TODAY, -30)), 2000, 'still counted 30 days ago, though it was paid then')
    assert.equal(trendChange([edited, inv({ total: 1000, balance: 1000, issuedDate: shiftDay(TODAY, -90) })], TODAY), -2 / 3)
  })

  it('gives 9 weekly points, today last, and the change against 30 days ago', () => {
    const invoices = [
      inv({ total: 1000, balance: 0, issuedDate: '2026-10-01', updatedAt: '2026-11-25T00:00:00Z' }),
      inv({ total: 500, balance: 500, issuedDate: '2026-10-15', updatedAt: '2026-10-15T00:00:00Z' }),
    ]
    const points = trendPoints(invoices, TODAY)
    assert.equal(points.length, 9)
    assert.equal(points[0].date, '2026-10-17')
    assert.equal(points.at(-1).date, TODAY)
    assert.deepEqual(points.map((p) => p.amount), [1500, 1500, 1500, 1500, 1500, 1500, 500, 500, 500])
    // 30 days ago (12 Nov): 1500; today: 500. Down two thirds.
    assert.equal(balanceAt(invoices, '2026-11-12'), 1500)
    assert.equal(trendChange(invoices, TODAY), -2 / 3)
  })

  it('has no change when nothing was outstanding 30 days ago', () => {
    assert.equal(trendChange([inv({ total: 300, balance: 300, issuedDate: '2026-12-01' })], TODAY), null)
    assert.equal(trendChange([], TODAY), null)
  })
})

describe('the trend on the demo data', () => {
  const [, quickbooks] = northwindSeed({ today: TODAY })
  const customers = quickbooks.data.customers.map(readQuickBooksCustomer)
  const invoices = quickbooks.data.invoices.map(readQuickBooksInvoice)
  const result = buildCollections({ joined: joinByEmail({ contacts: [], customers }), invoices, today: TODAY })

  it('ends at today\'s outstanding balance', () => {
    assert.equal(result.trend.points.at(-1).amount, result.summary.outstanding)
  })

  it('counts an invoice dated after today at today, as Outstanding does', () => {
    const ahead = inv({ total: 500, balance: 500, issuedDate: shiftDay(TODAY, 8), updatedAt: `${TODAY}T09:00:00Z` })
    assert.equal(trendPoints([ahead], TODAY).at(-1).amount, 500)
    assert.equal(balanceOn(ahead, shiftDay(TODAY, -1), TODAY), 0, 'nothing before today')

    const customerId = invoices.find((i) => i.balance > 0 && result.customers.some((r) => r.id === i.customerId)).customerId
    const billedAhead = { ...ahead, currency: 'USD', id: 'ahead-1', number: 'AHEAD-1', dueDate: shiftDay(TODAY, 38), customerId }
    const withAhead = buildCollections({ joined: joinByEmail({ contacts: [], customers }), invoices: [...invoices, billedAhead], today: TODAY })
    assert.equal(withAhead.summary.outstanding, result.summary.outstanding + 500)
    assert.equal(withAhead.trend.points.at(-1).amount, withAhead.summary.outstanding)
  })

  it('leaves out customers who are not joined', () => {
    // Harbor Smiles Downtown and Eastside share an email: left out today, and from the trend.
    const harbor = invoices.filter((i) => ['5', '6'].includes(i.customerId))
    assert.ok(harbor.length > 0)
    const withHarbor = balanceAt(invoices.filter((i) => i.customerId), TODAY)
    assert.equal(Math.round((withHarbor - result.trend.points.at(-1).amount) * 100) / 100, Math.round(harbor.reduce((s, i) => s + i.balance, 0) * 100) / 100)
  })

  it('shows the balance going down over the last 30 days', () => {
    assert.ok(result.trend.change < 0, `change ${result.trend.change}`)
  })
})
