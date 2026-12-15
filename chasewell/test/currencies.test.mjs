// Money in several currencies: QuickBooks keeps each invoice in its own
// currency, with its exchange rate and its balance in the home currency
// (ExchangeRate, HomeBalance, HomeTotalAmt) when multicurrency is on. The
// totals are in the home currency from those figures; each customer, invoice,
// email and note keeps its own currency, with that currency's decimals.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCollections, homeCurrencyOf, joinByEmail } from '../server/collections.mjs'
import { readQuickBooksCustomer, readQuickBooksInvoice } from '../server/quickbooks.mjs'
import { currencyDigits, formatBalances, formatMoney, plainAmount } from '../shared/format.mjs'
import { insightOf } from '../shared/insight.mjs'
import { reminderEmail, reminderNoteText } from '../shared/reminder.mjs'
import { northwindSeed } from './seed.mjs'

const TODAY = '2026-12-12'
const round2 = (n) => Math.round(n * 100) / 100

function collectionsOf(seedOptions) {
  const [, quickbooks] = northwindSeed({ today: TODAY, ...seedOptions })
  const customers = quickbooks.data.customers.map(readQuickBooksCustomer)
  const raw = quickbooks.data.invoices
  const result = buildCollections({ joined: joinByEmail({ contacts: [], customers }), invoices: raw.map(readQuickBooksInvoice), today: TODAY })
  // QuickBooks' own figures, read here apart from the app: the open invoices
  // of the customers the screens show, and what each is in the home currency.
  const shown = new Set(result.customers.map((c) => c.id))
  const open = raw.filter((i) => i.Balance > 0 && shown.has(i.CustomerRef.value))
  return { result, raw, open, byName: (name) => result.customers.find((c) => c.name === name) }
}

const homeOfRaw = (i, home) => (i.CurrencyRef.value === home ? i.Balance : i.HomeBalance)

describe('a business with invoices in dollars, euros and yen', () => {
  const { result, open, byName } = collectionsOf({ currencies: true })

  test('the home currency is the one QuickBooks does not convert', () => {
    assert.equal(result.currency, 'USD')
  })

  test("Outstanding and Overdue add up QuickBooks' home-currency balances, not the raw amounts", () => {
    const expected = round2(open.reduce((s, i) => s + homeOfRaw(i, 'USD'), 0))
    const rawSum = round2(open.reduce((s, i) => s + i.Balance, 0))
    assert.notEqual(expected, rawSum, 'the seed must have foreign amounts that differ from their home amounts')
    assert.equal(result.summary.outstanding, expected)
    const overdue = round2(open.filter((i) => i.DueDate < TODAY).reduce((s, i) => s + homeOfRaw(i, 'USD'), 0))
    assert.equal(result.summary.overdue, overdue)
    assert.equal(round2(result.ageing.reduce((s, b) => s + b.amount, 0)), expected)
  })

  test("today's trend point is Outstanding, and paid foreign invoices count at their home total before they were paid", () => {
    assert.equal(round2(result.trend.points.at(-1).amount), result.summary.outstanding)
    // 8 weeks ago every seeded invoice still open then counts in dollars: never ¥67,500 for Silverline's invoice.
    assert.ok(result.trend.points[0].amount < 60_000, `oldest point ${result.trend.points[0].amount}`)
  })

  test("a yen customer keeps its yen, with no decimals, and ranks by what it is worth in dollars", () => {
    const silverline = byName('Silverline Dental Studio')
    assert.deepEqual(silverline.balances, [{ currency: 'JPY', owed: 67500, overdue: 67500 }])
    assert.equal(formatBalances(silverline.balances), '¥67,500')
    assert.equal(silverline.owed, round2(67500 * 0.0067))
    assert.notEqual(result.customers[0].name, 'Silverline Dental Studio')
    assert.notEqual(result.chaseFirst[0], silverline.id)
    // The biggest debt in dollars leads.
    assert.equal(result.customers[0].name, 'Summit Smiles Dental Group')
  })

  test('a euro customer shows euros; its share of what is overdue uses the dollar amount', () => {
    const cedar = byName('Cedar Grove Orthodontics')
    assert.equal(formatBalances(cedar.balances, 'overdue'), '€3,480.00')
    assert.equal(cedar.overdue, round2(3480 * 1.08))
    const insight = insightOf({ ...result, today: TODAY })
    const percents = [...insight.lead.matchAll(/(\d+)%/g)].map((m) => Number(m[1]))
    assert.ok(percents.every((p) => p <= 100), insight.lead)
    const shares = result.customers.reduce((s, c) => s + c.overdue, 0) / result.summary.overdue
    assert.equal(round2(shares), 1)
  })

  test('the totals say which other currencies they include', () => {
    assert.deepEqual(result.otherCurrencies, [
      { currency: 'EUR', outstanding: 3480 + 1560, invoices: 2 },
      { currency: 'JPY', outstanding: 67500, invoices: 1 },
    ])
    assert.deepEqual(result.unconverted, [])
  })

  test('the reminder email and the HubSpot note use the invoice currency and its decimals', () => {
    const silverline = byName('Silverline Dental Studio')
    const email = reminderEmail({ customer: silverline, invoices: silverline.invoices, sender: 'Northwind Dental' })
    assert.match(email.subject, /^Final notice: ¥67,500 overdue to Northwind Dental$/)
    assert.match(email.body, /Invoice #1004 for .*: ¥67,500 \(/)
    assert.match(email.body, /Total due: ¥67,500\n/)
    assert.equal(reminderNoteText({ date: TODAY, invoices: silverline.invoices }), 'Payment reminder sent on 12 Dec 2026 for invoice #1004 (67500 JPY)')
  })
})

describe('the reminder email for invoices in two currencies', () => {
  test('totals each currency apart, never one sum', () => {
    const invoices = [
      { number: '1', balance: 1000, dueDate: '2026-12-01', daysOverdue: 11, currency: 'EUR' },
      { number: '2', balance: 200, dueDate: '2026-12-01', daysOverdue: 11, currency: 'USD' },
    ]
    const email = reminderEmail({ customer: { name: 'Mixed' }, invoices, sender: 'N' })
    assert.match(email.body, /Total due: €1,000\.00 and \$200\.00\n/)
    assert.match(email.subject, /^A friendly reminder: €1,000\.00 and \$200\.00 to N$/)
    assert.equal(reminderNoteText({ date: TODAY, invoices }), 'Payment reminder sent on 12 Dec 2026 for invoices #1 (1000.00 EUR), #2 (200.00 USD)')
  })
})

describe('an invoice QuickBooks gives no exchange rate for', () => {
  const currencies = { 'Cedar Grove Orthodontics': { currency: 'GBP', rate: null }, 'Silverline Dental Studio': { currency: 'JPY', rate: 0.0067, scale: 150 } }
  const { result, open, byName } = collectionsOf({ currencies })

  test('is left out of the totals and the trend, and listed', () => {
    const counted = open.filter((i) => i.CurrencyRef.value !== 'GBP')
    assert.equal(result.summary.outstanding, round2(counted.reduce((s, i) => s + homeOfRaw(i, 'USD'), 0)))
    assert.deepEqual(result.unconverted, [{ currency: 'GBP', outstanding: 3480, invoices: 1 }])
    assert.equal(round2(result.trend.points.at(-1).amount), result.summary.outstanding)
  })

  test('still shows on its customer in its own currency', () => {
    assert.equal(formatBalances(byName('Cedar Grove Orthodontics').balances), '£3,480.00')
  })
})

describe('the home currency', () => {
  const inv = (currency, exchangeRate = null) => ({ currency, exchangeRate })

  test('is never a currency QuickBooks converts, even when it has the most invoices', () => {
    assert.equal(homeCurrencyOf([inv('EUR', 1.08), inv('EUR', 1.08), inv('EUR', 1.08), inv('USD', 1)]), 'USD')
    assert.equal(homeCurrencyOf([inv('EUR', 1.08), inv('EUR', 1.08), inv('USD')]), 'USD')
  })

  test('is read from paid invoices too', () => {
    const { result } = collectionsOf({ currencies: { ...Object.fromEntries(['Brightside Family Dentistry'].map((n) => [n, { currency: 'EUR', rate: 1.08 }])) } })
    assert.equal(result.currency, 'USD')
  })

  test('is the single currency of a business without multicurrency', () => {
    assert.equal(homeCurrencyOf([inv('GBP'), inv('GBP')]), 'GBP')
  })

  test('is unknown when every invoice is converted: the totals are the home amounts with no currency', () => {
    const everyone = Object.fromEntries(northwindSeed({ today: TODAY })[1].data.customers.map((c) => [c.DisplayName, { currency: 'EUR', rate: 1.08 }]))
    const { result, open } = collectionsOf({ currencies: everyone })
    assert.equal(result.currency, null)
    assert.equal(result.summary.outstanding, round2(open.reduce((s, i) => s + i.HomeBalance, 0)))
    assert.equal(round2(result.trend.points.at(-1).amount), result.summary.outstanding)
    assert.equal(formatMoney(1234.5, result.currency), '1,234.50')
    assert.deepEqual(result.otherCurrencies.map((o) => o.currency), ['EUR'])
  })
})

describe('a business with one currency', () => {
  test('gets the same totals as before: the raw balances in that currency', () => {
    const { result, open } = collectionsOf({})
    assert.equal(result.currency, 'USD')
    assert.equal(result.summary.outstanding, round2(open.reduce((s, i) => s + i.Balance, 0)))
    assert.deepEqual(result.otherCurrencies, [])
    assert.deepEqual(result.unconverted, [])
  })
})

describe("each currency's own decimals", () => {
  test('from Intl: none for yen, 3 for Kuwaiti dinars, 2 for dollars', () => {
    assert.deepEqual(['JPY', 'KWD', 'USD', 'EUR'].map(currencyDigits), [0, 3, 2, 2])
    assert.equal(formatMoney(1200, 'JPY'), '¥1,200')
    assert.equal(formatMoney(1.5, 'KWD').replace(/\s/g, ' '), 'KWD 1.500')
    assert.equal(plainAmount(1200, 'JPY'), '1200')
    assert.equal(plainAmount(954.75, 'USD'), '954.75')
  })
})
