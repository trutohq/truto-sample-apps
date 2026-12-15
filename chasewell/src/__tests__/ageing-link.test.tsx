import { describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, type Collections } from '@/lib/api'
import { collectionsFixture, currentLocation, renderApp, stubApi } from './fixtures'

// Summit owes on 2 invoices in 2 buckets: $5,000 at 75 days and $3,000 at
// 10 days. It counts once, with all $8,000, in the bucket of its oldest
// invoice (60+), as the Collections age filter does.
function twoBucketFixture(): Collections {
  const data = collectionsFixture()
  const summit = data.customers.find((c) => c.name === 'Summit Smiles')!
  summit.invoices = [
    { ...summit.invoices[0], id: 'a', balance: 5000, total: 5000, daysOverdue: 75, bucket: 'late_60_plus' },
    { ...summit.invoices[0], id: 'b', balance: 3000, total: 3000, daysOverdue: 10, bucket: 'late_1_30' },
  ]
  summit.owed = 8000
  summit.overdue = 8000
  summit.balances = [{ currency: 'USD', owed: 8000, overdue: 8000 }]
  summit.openInvoices = 2
  summit.daysOverdue = 75
  return data
}

const money = (text: string) => Number(text.replace(/[^0-9.]/g, ''))

describe('the ageing bar', () => {
  test.each([
    ['60+ days', 'late_60_plus', '$12,050.00', 2],
    ['1–30 days', 'late_1_30', '$1,560.00', 1],
  ])('the %s segment opens Collections with that age, and its amount and count match the rows', async (label, key, amount, count) => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => twoBucketFixture())
    const user = userEvent.setup()
    renderApp('/')
    const bar = await screen.findByRole('navigation', { name: 'Ageing' })
    const segment = within(bar).getByRole('link', { name: `${label}: ${amount}, ${count} ${count === 1 ? 'customer' : 'customers'}` })
    await user.click(segment)
    expect(currentLocation()).toBe(`/collections?age=${key}`)

    expect((await screen.findByRole('button', { name: new RegExp(label.replace('+', '\\+')) })).getAttribute('aria-pressed')).toBe('true')
    const rows = within(screen.getByRole('region', { name: 'Customers' })).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(count)
    const owed = rows.reduce((sum, row) => sum + money(within(row).getAllByRole('cell')[2].textContent || ''), 0)
    expect(owed.toFixed(2)).toBe(money(amount).toFixed(2))
  })

  test('an unknown age in the address shows every customer', async () => {
    stubApi()
    renderApp('/collections?age=everything')
    await screen.findByText('Summit Smiles')
    const rows = within(screen.getByRole('region', { name: 'Customers' })).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)
    for (const chip of within(screen.getByRole('group', { name: 'Filters' })).getAllByRole('button')) expect(chip.getAttribute('aria-pressed')).not.toBe('true')
  })
})
