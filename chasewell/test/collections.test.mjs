import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bucketOf, chaseScore, daysOverdue, utcToday } from '../shared/ageing.mjs'
import { formatDate, formatMoney } from '../shared/format.mjs'
import { isReminderNote, reminderEmail, reminderNoteText, toneOf } from '../shared/reminder.mjs'
import { buildCollections, chaseFirst, joinByEmail, openInvoicesByCustomer } from '../server/collections.mjs'
import { newestNoteIds, readHubSpotContact } from '../server/hubspot.mjs'
import { insightOf } from '../shared/insight.mjs'
import { invoiceSummary, readQuickBooksCustomer, readQuickBooksInvoice } from '../server/quickbooks.mjs'

const TODAY = '2026-12-11'
const customer = (id, email, name = `Customer ${id}`) => readQuickBooksCustomer({ Id: id, DisplayName: name, ...(email ? { PrimaryEmailAddr: { Address: email } } : {}) })
const contact = (id, email) => readHubSpotContact({ id, properties: { email, firstname: 'Pat', lastname: `Contact ${id}` } })
const invoice = (id, customerId, balance, dueDate) => readQuickBooksInvoice({ Id: id, DocNumber: `10${id}`, Balance: balance, DueDate: dueDate, CustomerRef: { value: customerId } })

describe('joining HubSpot contacts and QuickBooks customers by email', () => {
  test('ignores case and spaces in emails', () => {
    const joined = joinByEmail({ contacts: [contact('501', 'Pat@Example.com ')], customers: [customer('1', ' PAT@example.COM')] })
    assert.equal(joined.customers[0].contact.id, '501')
  })

  test('leaves out QuickBooks customers who share an email, and reports them', () => {
    const joined = joinByEmail({
      contacts: [contact('501', 'billing@harbor.example'), contact('502', 'solo@example.com')],
      customers: [customer('1', 'billing@harbor.example', 'Harbor Downtown'), customer('2', 'BILLING@harbor.example', 'Harbor Eastside'), customer('3', 'solo@example.com')],
    })
    assert.deepEqual(joined.customers.map((j) => j.customer.id), ['3'])
    assert.deepEqual(joined.leftOut.map((g) => [g.email, g.customers.map((c) => c.name)]), [['billing@harbor.example', ['Harbor Downtown', 'Harbor Eastside']]])
  })

  test('the screens list only the left-out customers who owe money', () => {
    const joined = joinByEmail({
      contacts: [],
      customers: [customer('1', 'billing@harbor.example', 'Harbor Downtown'), customer('2', 'billing@harbor.example', 'Harbor Eastside'), customer('3', 'x@paid.example', 'Paid A'), customer('4', 'x@paid.example', 'Paid B')],
    })
    const result = buildCollections({ joined, invoices: [invoice('1', '2', 50, '2026-12-01'), invoice('2', '3', 0, '2026-12-01')], today: TODAY })
    assert.deepEqual(result.customers, [])
    assert.deepEqual(result.leftOut, [{ email: 'billing@harbor.example', customers: ['Harbor Eastside'] }])
  })

  test('keeps a customer with no email or no matching contact, with no contact', () => {
    const joined = joinByEmail({ contacts: [contact('501', 'a@example.com')], customers: [customer('1'), customer('2', 'b@example.com')] })
    assert.deepEqual(joined.customers.map((j) => j.contact), [null, null])
    assert.deepEqual(joined.leftOut, [])
  })
})

describe('ageing', () => {
  test('counts whole UTC days past the due date', () => {
    assert.equal(daysOverdue('2026-12-10', TODAY), 1)
    assert.equal(daysOverdue('2026-12-11', TODAY), 0)
    assert.equal(daysOverdue('2026-12-20', TODAY), -9)
    assert.equal(daysOverdue('2026-10-12', TODAY), 60)
    assert.equal(utcToday(Date.parse('2026-12-11T23:59:59Z')), '2026-12-11')
  })

  test('puts each invoice in its bucket at the edges', () => {
    const cases = { [-5]: 'current', 0: 'current', 1: 'late_1_30', 30: 'late_1_30', 31: 'late_31_60', 60: 'late_31_60', 61: 'late_60_plus', 400: 'late_60_plus' }
    for (const [days, bucket] of Object.entries(cases)) assert.equal(bucketOf(Number(days)), bucket, `${days} days`)
  })

  test('weights older debt more in the chase score, and ignores invoices not yet due', () => {
    assert.equal(chaseScore([{ balance: 100, daysOverdue: 10 }, { balance: 100, daysOverdue: 45 }, { balance: 100, daysOverdue: 90 }, { balance: 999, daysOverdue: -3 }]), 450)
  })
})

describe('the collections', () => {
  const customers = [customer('1', 'a@example.com', 'Alpha'), customer('2', 'b@example.com', 'Beta'), customer('3', 'c@example.com', 'Gamma'), customer('4', null, 'Delta')]
  const contacts = [contact('501', 'a@example.com'), contact('502', 'b@example.com')]
  const invoices = [
    invoice('1', '1', 100, '2026-12-01'), // 10 days late
    invoice('2', '1', 50, '2026-12-25'), // not yet due
    invoice('3', '2', 80, '2026-09-01'), // 101 days late
    invoice('4', '3', 0, '2026-09-01'), // paid
    invoice('5', '4', 200, '2026-11-01'), // 40 days late
  ]
  const reminders = new Map([['501', [{ id: 'n2', text: 'Payment reminder sent on 5 Dec 2026 for invoice #101 (100.00)', at: '2026-12-05T10:00:00Z' }]]])
  const result = buildCollections({ joined: joinByEmail({ contacts, customers }), invoices, remindersByContact: reminders, today: TODAY })

  test('lists only customers with an open balance, with their totals and age', () => {
    assert.deepEqual(result.customers.map((c) => c.name), ['Delta', 'Alpha', 'Beta'])
    const alpha = result.customers.find((c) => c.name === 'Alpha')
    assert.equal(alpha.owed, 150)
    assert.equal(alpha.overdue, 100)
    assert.equal(alpha.openInvoices, 2)
    assert.equal(alpha.oldestDue, '2026-12-01')
    assert.equal(alpha.daysOverdue, 10)
    assert.equal(alpha.lastReminder, '2026-12-05T10:00:00Z')
    assert.equal(result.customers.find((c) => c.name === 'Delta').contact, null)
  })

  test('sums the summary and the ageing buckets', () => {
    assert.deepEqual(result.summary, { outstanding: 430, overdue: 380, customers: 3 })
    assert.deepEqual(result.ageing.map((b) => [b.key, b.amount, b.invoices]), [
      ['current', 50, 1],
      ['late_1_30', 100, 1],
      ['late_31_60', 200, 1],
      ['late_60_plus', 80, 1],
    ])
  })

  test('a customer with nothing due yet shows how many days until it is due, not 0', () => {
    const only = buildCollections({ joined: joinByEmail({ contacts: [], customers: [customer('9', null)] }), invoices: [invoice('9', '9', 10, '2026-12-31')], today: TODAY })
    assert.equal(only.customers[0].daysOverdue, -20)
    assert.equal(only.customers[0].tone, 'friendly')
  })

  test('chases first by overdue amount weighted by age', () => {
    // Delta 200 × 1.5 = 300, Beta 80 × 2 = 160, Alpha 100 × 1 = 100.
    assert.deepEqual(result.chaseFirst.map((id) => result.customers.find((c) => c.id === id).name), ['Delta', 'Beta', 'Alpha'])
    assert.equal(chaseFirst([{ score: 0 }]).length, 0)
  })
})

describe('reminders', () => {
  test('the tone gets firmer with age', () => {
    assert.deepEqual([0, 30, 31, 60, 61].map(toneOf), ['friendly', 'friendly', 'firm', 'firm', 'final'])
  })

  test('the email names each invoice, its amount and due date, and the total', () => {
    const email = reminderEmail({
      customer: { name: 'Brightside Family Dentistry', firstName: 'Maya' },
      invoices: [
        { number: '1015', balance: 954.75, dueDate: '2026-09-30', daysOverdue: 72, currency: 'USD' },
        { number: '1031', balance: 1240, dueDate: '2026-11-23', daysOverdue: 18, currency: 'USD' },
      ],
      sender: 'Northwind Dental',
    })
    assert.equal(email.tone, 'final')
    assert.match(email.subject, /^Final notice: \$2,194\.75 overdue to Northwind Dental$/)
    assert.match(email.body, /^Hi Maya,/)
    assert.match(email.body, /Invoice #1015: \$954\.75 \(due 30 Sept? 2026, 72 days overdue\)/)
    assert.match(email.body, /Invoice #1031: \$1,240\.00 \(due 23 Nov 2026, 18 days overdue\)/)
    assert.match(email.body, /Total due: \$2,194\.75/)
  })

  test('a friendly reminder for one invoice not yet late', () => {
    const email = reminderEmail({ customer: { name: 'Willow Creek Dental' }, invoices: [{ number: '7', balance: 10, dueDate: '2026-12-20', daysOverdue: -9, currency: 'USD' }], sender: 'N' })
    assert.equal(email.tone, 'friendly')
    assert.match(email.body, /^Hi Willow Creek Dental,/)
    assert.match(email.body, /this invoice from N is still open/)
    assert.match(email.body, /\(due 20 Dec 2026\)/)
  })

  test('the note text is the card\'s format and is read back as a reminder, also as HTML', () => {
    const text = reminderNoteText({ date: TODAY, invoices: [{ number: '1015', balance: 954.75 }] })
    assert.equal(text, 'Payment reminder sent on 11 Dec 2026 for invoice #1015 (954.75 USD)')
    assert.equal(reminderNoteText({ date: TODAY, invoices: [{ number: '1', balance: 1 }, { number: '2', balance: 2.5 }] }), 'Payment reminder sent on 11 Dec 2026 for invoices #1 (1.00 USD), #2 (2.50 USD)')
    assert.ok(isReminderNote(text))
    assert.ok(isReminderNote(`<div><p>${text}</p></div>`))
    assert.ok(!isReminderNote('Called about a payment reminder'))
  })

  test('a chosen tone changes the email, never the HubSpot note', () => {
    const invoices = [{ number: '1009', balance: 5120, dueDate: '2026-09-06', daysOverdue: 96, currency: 'USD', summary: 'Zirconia crowns (6 units)' }]
    const emails = ['friendly', 'firm', 'final', 'unknown'].map((tone) => reminderEmail({ customer: { name: 'Summit', firstName: 'Priya' }, invoices, sender: 'Northwind Dental', tone }))
    assert.deepEqual(emails.map((e) => [e.tone, e.suggested]), [['friendly', 'final'], ['firm', 'final'], ['final', 'final'], ['final', 'final']])
    assert.match(emails[0].subject, /^A friendly reminder: \$5,120\.00 to Northwind Dental$/)
    assert.match(emails[1].subject, /^Overdue: /)
    assert.match(emails[0].body, /Invoice #1009 for Zirconia crowns \(6 units\): \$5,120\.00 \(due 6 Sept? 2026, 96 days overdue\)/)
    // The note has no tone and no line summary, so its text (and the key built beside it) is the same for every tone.
    assert.equal(reminderNoteText({ date: TODAY, invoices }), 'Payment reminder sent on 11 Dec 2026 for invoice #1009 (5120.00 USD)')
  })

  // The days are worked out here from the due date, apart from the app's own count.
  const dueDaysAgo = (days) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
  const openRows = (...days) =>
    openInvoicesByCustomer(
      days.map((d, i) => invoice(String(i + 1), '1', 100, dueDaysAgo(d))),
      TODAY
    ).get('1')
  const finalEmail = (...days) => reminderEmail({ customer: { name: 'Barnett Design' }, invoices: openRows(...days), sender: 'Northwind Dental', tone: 'final' })

  test('a final notice states the invoice\'s real days overdue, never "more than 60"', () => {
    for (const days of [1, 14, 45, 75]) {
      const email = finalEmail(days)
      const unit = days === 1 ? 'day' : 'days'
      assert.equal(email.tone, 'final')
      assert.equal(email.suggested, days > 60 ? 'final' : days > 30 ? 'firm' : 'friendly', 'the suggested tone stays as it was')
      assert.match(email.body, new RegExp(`\\nThis invoice from Northwind Dental is now ${days} ${unit} overdue and still unpaid:\\n`))
      assert.match(email.body, new RegExp(`\\(due [^)]+, ${days} ${unit} overdue\\)`))
      assert.doesNotMatch(email.body, /more than 60/)
      assert.match(email.subject, /^Final notice: \$100\.00 overdue to Northwind Dental$/)
    }
  })

  test('a final notice for several invoices names the oldest one\'s real age', () => {
    for (const [days, oldest] of [[[1, 1], 1], [[14, 3], 14], [[2, 45, 20], 45], [[75, 10], 75]]) {
      const email = finalEmail(...days)
      assert.match(email.body, new RegExp(`\\nThese invoices from Northwind Dental are still unpaid\\. The oldest is now ${oldest} ${oldest === 1 ? 'day' : 'days'} overdue:\\n`))
      assert.doesNotMatch(email.body, /more than 60/)
    }
  })

  test('a final notice before anything is overdue claims no age', () => {
    const one = finalEmail(-5)
    assert.match(one.body, /\nThis invoice from Northwind Dental is still unpaid:\n/)
    assert.match(one.subject, /^Final notice: \$100\.00 due to Northwind Dental$/)
    assert.doesNotMatch(`${one.subject}\n${one.body}`, /overdue/)
    assert.match(finalEmail(0, -3).body, /\nThese invoices from Northwind Dental are still unpaid:\n/)
  })

  test('newest note ids first, as whole numbers', () => {
    assert.deepEqual(newestNoteIds(['9', '100', '12', '99999999999'], 3), ['99999999999', '100', '12'])
  })
})

describe('the insight line', () => {
  const c = (id, overdue, lastReminder = null) => ({ id, name: `C${id}`, overdue, owed: overdue, daysOverdue: overdue ? 10 : -5, lastReminder })
  const of = (customers, chaseFirst) => insightOf({ customers, chaseFirst, summary: { overdue: customers.reduce((s, x) => s + x.overdue, 0) }, today: TODAY })

  test('names the fewest customers who hold half of what is overdue, and who to start with', () => {
    const i = of([c('1', 500, '2026-11-29T10:00:00Z'), c('2', 300), c('3', 100), c('4', 100)], ['1'])
    assert.equal(i.lead, 'C1 holds 50% of what\'s overdue.')
    assert.equal(i.start, 'Start with C1, last reminded 12 days ago.')
    assert.equal(i.customerId, '1')
    assert.equal(of([c('1', 400), c('2', 300), c('3', 200), c('4', 100)], ['2']).lead, '2 customers hold 70% of what\'s overdue.')
    assert.equal(of([c('1', 400), c('2', 300), c('3', 200), c('4', 100)], ['2']).start, 'Start with C2, never reminded.')
    assert.equal(of([c('1', 100), c('2', 100), c('3', 100)], ['1']).lead, '2 customers hold 67% of what\'s overdue.')
    assert.equal(of([c('1', 100), c('2', 150)], ['2']).lead, 'C2 holds 60% of what\'s overdue.')
  })

  test('skips customers reminded today, in Chase first order, then the other overdue customers', () => {
    const today = `${TODAY}T09:15:00.000Z`
    const scored = (id, overdue, score, lastReminder = null) => ({ ...c(id, overdue, lastReminder), score })
    // Chase first is 1 then 2; 1 was reminded today.
    const i = of([scored('1', 500, 900, today), scored('2', 300, 450, '2026-12-01T10:00:00Z'), scored('3', 100, 100)], ['1', '2'])
    assert.equal(i.start, 'Start with C2, last reminded 10 days ago.')
    assert.equal(i.customerId, '2')
    // Everyone in Chase first was reminded today: the next overdue customer by score comes next, not the one who owes most.
    const past = of([scored('1', 500, 900, today), scored('2', 400, 400), scored('3', 300, 600, '2026-12-10T08:00:00Z'), scored('4', 0, 0)], ['1'])
    assert.equal(past.start, 'Start with C3, last reminded 1 day ago.')
  })

  test('starts with a customer whose history is known, and never calls an unreadable one "never reminded"', () => {
    const unread = (id, overdue, lastReminder = null) => ({ ...c(id, overdue, lastReminder), historyUnavailable: true })
    // C1 is first in Chase first, but its notes could not be read: start with C2.
    const i = of([unread('1', 500), c('2', 300), c('3', 100)], ['1', '2'])
    assert.equal(i.start, 'Start with C2, never reminded.')
    assert.equal(i.customerId, '2')
    // Only unreadable customers are left: name one, and say its history is unavailable.
    const only = of([unread('1', 500, '2026-12-01T10:00:00Z'), c('2', 300, `${TODAY}T09:00:00.000Z`)], ['1', '2'])
    assert.equal(only.start, 'Start with C1, reminder history unavailable.')
    assert.equal(only.customerId, '1')
  })

  test('says so when everyone overdue was reminded today', () => {
    const today = `${TODAY}T16:00:00.000Z`
    const i = of([c('1', 500, today), c('2', 300, `${TODAY}T08:00:00.000Z`), c('3', 0)], ['1', '2'])
    assert.equal(i.start, 'Everyone overdue was reminded today.')
    assert.equal(i.customerId, null)
  })

  test('says so when nothing is overdue, and is empty with no customers', () => {
    assert.equal(of([c('1', 0)], []).lead, 'Nothing is overdue yet.')
    assert.equal(of([], []), null)
  })
})

describe('what an invoice was for', () => {
  const sale = (Description, name) => ({ DetailType: 'SalesItemLineDetail', Amount: 1, ...(Description ? { Description } : {}), SalesItemLineDetail: { ItemRef: { value: '1', name } } })
  const subtotal = { DetailType: 'SubTotalLineDetail', Amount: 3, SubTotalLineDetail: {} }
  const discount = { DetailType: 'DiscountLineDetail', Amount: 1, Description: '10% off', DiscountLineDetail: { PercentBased: true } }

  test('item lines give their description, or the item\'s name', () => {
    assert.equal(invoiceSummary([sale('Zirconia crowns (4 units)', 'Crown'), subtotal]), 'Zirconia crowns (4 units)')
    assert.equal(invoiceSummary([sale(null, 'Clear aligner case')]), 'Clear aligner case')
  })

  test('a bundle gives its own name, or its inner lines', () => {
    assert.equal(invoiceSummary([{ DetailType: 'GroupLineDetail', GroupLineDetail: { GroupItemRef: { name: 'Implant bridge kit' }, Line: [sale('Bar')] } }]), 'Implant bridge kit')
    assert.equal(invoiceSummary([{ DetailType: 'GroupLineDetail', GroupLineDetail: { Line: [sale('Implant bar'), sale('Screws')] } }]), 'Implant bar and Screws')
  })

  test('text lines count; subtotal and discount lines do not', () => {
    assert.equal(invoiceSummary([{ DetailType: 'DescriptionOnly', Description: 'Remake at no charge' }, discount, subtotal]), 'Remake at no charge')
    assert.equal(invoiceSummary([discount, subtotal]), null)
    assert.equal(invoiceSummary(undefined), null)
  })

  test('three or more items are shortened, and repeats are dropped', () => {
    assert.equal(invoiceSummary([sale('A'), sale('B'), sale('A'), sale('C'), sale('D')]), 'A, B and 2 more')
    assert.equal(readQuickBooksInvoice({ Id: '1', Line: [sale('x'.repeat(80))] }).summary.length, 60)
  })
})

test('money and dates', () => {
  assert.equal(formatMoney(1234.5), '$1,234.50')
  assert.equal(formatMoney(1234.5, 'EUR'), '€1,234.50')
  assert.equal(formatDate('2026-12-11'), '11 Dec 2026')
  assert.equal(formatDate('2026-12-11T23:30:00Z'), '11 Dec 2026')
})
