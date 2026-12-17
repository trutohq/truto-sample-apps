import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { repeatedColumns, RowsTable, sharedCurrency } from '@/components/RowsTable'

const deals = [
  { id: 'd1', name: 'Halvorsen Freight – Enterprise platform', company_name: 'Halvorsen Freight', stage: 'Appointment scheduled', amount: 48000, created_date: '2026-07-20' },
  { id: 'd2', name: 'Fernhill Studios – Expansion', company_name: 'Fernhill Studios', stage: 'Contract sent', amount: 12000, created_date: '2026-07-02' },
]
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent)

describe('Rows table', () => {
  it('leaves out a company name that starts every deal name', () => {
    render(<RowsTable columns={['name', 'company_name', 'stage', 'amount']} rows={deals} total={2} />)
    expect(headers()).toEqual(['Name', 'Stage', 'Amount'])
    expect(screen.getByText('Halvorsen Freight – Enterprise platform')).toBeTruthy()
  })

  it('keeps a column when one row says something new', () => {
    const rows = [...deals, { id: 'd3', name: 'Renewal 2027', company_name: 'Larchmont Bank', stage: 'Contract sent', amount: 1 }]
    expect([...repeatedColumns(['name', 'company_name'], rows)]).toEqual([])
    expect([...repeatedColumns(['name', 'company_name'], [])]).toEqual([])
    // Two equal columns: one of them stays.
    expect([...repeatedColumns(['a', 'b'], [{ a: 'x', b: 'x' }])]).toEqual(['a'])
  })

  it('puts one shared currency in the amount headings', () => {
    const rows = [
      { customer_name: 'Northpeak Logistics', monthly_amount: 1200, currency: 'usd' },
      { customer_name: 'Ostrander Media', monthly_amount: 900, currency: 'usd' },
    ]
    render(<RowsTable columns={['customer_name', 'monthly_amount', 'currency']} rows={rows} total={2} />)
    expect(headers()).toEqual(['Customer name', 'Monthly amount (USD)'])
    expect(sharedCurrency(['monthly_amount', 'currency'], [...rows, { monthly_amount: 5, currency: 'eur' }])).toBeNull()
    expect(sharedCurrency(['customer_name', 'currency'], rows)).toBeNull()
  })

  it('never splits a word: text wraps at spaces, a value without spaces stays on one line', () => {
    const { container } = render(<RowsTable columns={['name', 'stage', 'amount', 'created_date']} rows={deals} total={2} />)
    expect(container.innerHTML).not.toMatch(/wrap-anywhere|break-all|hyphens-auto/)
    const row = within(container.querySelector('tbody tr') as HTMLElement)
    expect(row.getByText('2026-07-20').className).toContain('whitespace-nowrap')
    expect(row.getByText('Appointment scheduled').className).not.toContain('whitespace-nowrap')
    expect(row.getByText('48,000').className).toContain('whitespace-nowrap')
  })
})
