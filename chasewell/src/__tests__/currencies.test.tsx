import { describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { api, type Collections } from '@/lib/api'
import { noteForScreen } from '@/lib/remind'
import { otherCurrenciesLine } from '@/pages/Overview'
import { unconvertedNote } from '@/components/states'
import { reminderNoteText } from '../../shared/reminder.mjs'
import { collectionsFixture, renderApp, stubApi } from './fixtures'

// Pinecrest pays in yen and Riverside in euros. Owed and overdue stay in
// dollars (what they are worth at QuickBooks' rate); balances keep their own currency.
function multiCurrencyFixture(): Collections {
  const data = collectionsFixture()
  const pinecrest = data.customers.find((c) => c.name === 'Pinecrest Implants')!
  pinecrest.currency = 'JPY'
  pinecrest.invoices = [{ ...pinecrest.invoices[0], balance: 604500, total: 604500, currency: 'JPY', homeBalance: 4050, homeTotal: 4050, exchangeRate: 0.0067 }]
  pinecrest.balances = [{ currency: 'JPY', owed: 604500, overdue: 604500 }]
  const riverside = data.customers.find((c) => c.name === 'Riverside Dental')!
  riverside.currency = 'EUR'
  riverside.invoices = [{ ...riverside.invoices[0], balance: 1227.31, total: 1227.31, currency: 'EUR', homeBalance: 1325.5, homeTotal: 1325.5, exchangeRate: 1.08 }]
  riverside.balances = [{ currency: 'EUR', owed: 1227.31, overdue: 1227.31 }]
  data.otherCurrencies = [
    { currency: 'JPY', outstanding: 604500, invoices: 1 },
    { currency: 'EUR', outstanding: 1227.31, invoices: 1 },
  ]
  data.unconverted = [{ currency: 'GBP', outstanding: 3480, invoices: 2 }]
  return data
}

const rowOf = (name: string) => within(screen.getByRole('region', { name: 'Customers' })).getByText(name).closest('tr')!

describe('a business whose customers pay in more than one currency', () => {
  test('Overview names the other currencies and the invoices left out', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => multiCurrencyFixture())
    renderApp('/')
    expect(await screen.findByText("Includes ¥604,500 and €1,227.31 in other currencies, at QuickBooks' exchange rates.")).toBeTruthy()
    expect(screen.getByText(/Not in the totals: £3,480\.00 in 2 invoices/)).toBeTruthy()
  })

  test('Collections shows each customer in its own currency, with its own decimals', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => multiCurrencyFixture())
    renderApp('/collections')
    await screen.findByText('Pinecrest Implants')
    expect(rowOf('Pinecrest Implants').textContent).toContain('¥604,500')
    expect(rowOf('Pinecrest Implants').textContent).not.toContain('¥604,500.00')
    expect(rowOf('Riverside Dental').textContent).toContain('€1,227.31')
    expect(rowOf('Summit Smiles').textContent).toContain('$5,120.00')
  })

  test('the customer panel shows the yen invoice in yen', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => multiCurrencyFixture())
    renderApp('/collections?customer=2')
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getAllByText(/¥604,500/).length).toBeGreaterThan(0)
    expect(panel.textContent).not.toContain('$604,500')
  })
})

describe('the lines that name other currencies', () => {
  test('one currency only: no line', () => {
    expect(otherCurrenciesLine({ currency: 'USD', otherCurrencies: [] })).toBeNull()
  })
  test('more than three currencies: the first two, then a count', () => {
    const others = ['EUR', 'JPY', 'GBP', 'CAD'].map((currency) => ({ currency, outstanding: 10, invoices: 1 }))
    expect(otherCurrenciesLine({ currency: 'USD', otherCurrencies: others })).toBe("Includes €10.00, ¥10 and 2 more currencies in other currencies, at QuickBooks' exchange rates.")
  })
  test('home currency unknown: says the totals are in the home currency', () => {
    expect(otherCurrenciesLine({ currency: null, otherCurrencies: [{ currency: 'EUR', outstanding: 10, invoices: 1 }] })).toMatch(/^In your home currency, at QuickBooks' exchange rates\./)
  })
  test('one invoice with no rate', () => {
    expect(unconvertedNote({ unconverted: [{ currency: 'GBP', outstanding: 5, invoices: 1 }] })).toMatch(/in 1 invoice\. QuickBooks has no exchange rate for it\./)
  })
})

describe('reminder notes in the history', () => {
  const note = (invoices: { number: string; balance: number; currency?: string }[]) => reminderNoteText({ date: '2026-12-12', invoices })
  test('a note keeps each invoice currency, and shows it with its own decimals', () => {
    expect(note([{ number: '1018', balance: 604500, currency: 'JPY' }])).toMatch(/#1018 \(604500 JPY\)$/)
    expect(noteForScreen(note([{ number: '1018', balance: 604500, currency: 'JPY' }]), 'USD')).toBe('For invoice #1018 (¥604,500)')
    expect(noteForScreen(note([{ number: '1', balance: 10.5, currency: 'EUR' }, { number: '2', balance: 3, currency: 'JPY' }]))).toBe('For invoices #1 (€10.50), #2 (¥3)')
  })
  test('an older note with no currency code uses the customer currency', () => {
    const older = 'Payment reminder sent on 12 Dec 2026 for invoice #1018 (4050.00)'
    expect(noteForScreen(older, 'USD')).toBe('For invoice #1018 ($4,050.00)')
    expect(noteForScreen(older, 'EUR')).toBe('For invoice #1018 (€4,050.00)')
  })
})
