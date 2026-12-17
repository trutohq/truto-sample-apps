import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { repeatedCompany, RowsTable, sharedCurrency } from '@/components/RowsTable'

const deals = [
  { id: 'd1', name: 'Halvorsen Freight – Enterprise platform', company_name: 'Halvorsen Freight', stage: 'Appointment scheduled', amount: 48000, created_date: '2026-07-20' },
  { id: 'd2', name: 'Fernhill Studios – Expansion', company_name: 'Fernhill Studios', stage: 'Contract sent', amount: 12000, created_date: '2026-07-02' },
]
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent)

describe('Rows table', () => {
  it('leaves out a company name that starts every deal name in an answer table', () => {
    render(<RowsTable columns={['name', 'company_name', 'stage', 'amount']} rows={deals} total={2} answer />)
    expect(headers()).toEqual(['Name', 'Stage', 'Amount'])
    expect(screen.getByText('Halvorsen Freight – Enterprise platform')).toBeTruthy()
  })

  it('shows every column in source rows', () => {
    render(<RowsTable columns={['id', 'name', 'company_name', 'amount', 'currency']} rows={deals.map((d) => ({ ...d, currency: 'usd' }))} total={2} />)
    expect(headers()).toEqual(['Id', 'Name', 'Company name', 'Amount', 'Currency'])
  })

  it('keeps a column that only looks repeated', () => {
    // A one-row ticket whose subject starts with its status.
    render(<RowsTable columns={['id', 'subject', 'status']} rows={[{ id: 't1', subject: 'Open invoices will not export', status: 'open' }]} total={1} answer />)
    expect(headers()).toEqual(['Id', 'Subject', 'Status'])
    // Customer names that start their domains.
    expect(repeatedCompany(['customer_name', 'company_domain'], [{ customer_name: 'Linear', company_domain: 'linear.app' }])).toBe(false)
    // A company without a separator after it, one deal that says something new, no rows.
    expect(repeatedCompany(['name', 'company_name'], [{ name: 'Acmetronics renewal', company_name: 'Acme' }])).toBe(false)
    expect(repeatedCompany(['name', 'company_name'], [...deals, { name: 'Renewal 2027', company_name: 'Larchmont Bank' }])).toBe(false)
    expect(repeatedCompany(['name', 'company_name'], [])).toBe(false)
    expect(repeatedCompany(['name', 'company_name'], [{ name: 'Acme: Pilot', company_name: 'Acme' }, { name: 'Acme - Renewal', company_name: 'acme' }])).toBe(true)
  })

  it('keeps the company of a deal that has no name', () => {
    const rows = [deals[0], { id: 'd9', name: null, company_name: 'Larchmont Bank', stage: 'Contract sent', amount: 1 }]
    render(<RowsTable columns={['name', 'company_name', 'stage', 'amount']} rows={rows} total={2} answer />)
    expect(headers()).toEqual(['Name', 'Company name', 'Stage', 'Amount'])
    expect(screen.getByText('Larchmont Bank')).toBeTruthy()
  })

  it('puts one shared currency in the amount headings of an answer table', () => {
    const rows = [
      { customer_name: 'Northpeak Logistics', monthly_amount: 1200, currency: 'usd' },
      { customer_name: 'Ostrander Media', monthly_amount: 900, currency: 'usd' },
    ]
    render(<RowsTable columns={['customer_name', 'monthly_amount', 'currency']} rows={rows} total={2} answer />)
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
