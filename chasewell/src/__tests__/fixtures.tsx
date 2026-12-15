import { useEffect } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { App } from '@/App'
import { api, type AccountsResponse, type Collections, type Customer } from '@/lib/api'
import { makeQueryClient, Providers } from '@/providers'

const TODAY = new Date().toISOString().slice(0, 10)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

function customer(id: string, name: string, owed: number, days: number, extra: Partial<Customer> = {}): Customer {
  return {
    id,
    name,
    company: `${name} LLC`,
    email: `${id}@clinic.example`,
    phone: null,
    contact: { id: `c${id}`, name: `Pat ${name}`, firstName: 'Pat', email: `${id}@clinic.example`, phone: null, jobTitle: 'Owner' },
    invoices: [
      { id: `i${id}`, number: `10${id}`, summary: 'Zirconia crowns (2 units)', balance: owed, total: owed, issuedDate: null, dueDate: '2026-10-01', currency: 'USD', daysOverdue: days, bucket: 'late_60_plus' },
    ],
    currency: 'USD',
    balances: [{ currency: 'USD', owed, overdue: days > 0 ? owed : 0 }],
    owed,
    overdue: days > 0 ? owed : 0,
    openInvoices: 1,
    oldestDue: '2026-10-01',
    daysOverdue: days,
    tone: days > 60 ? 'final' : days > 30 ? 'firm' : 'friendly',
    score: owed,
    reminders: [],
    lastReminder: null,
    ...extra,
  }
}

// Four customers, sorted by what they owe: Summit, Pinecrest, Riverside (no
// HubSpot contact), Bayview (reminded today).
export function collectionsFixture(): Collections {
  const customers = [
    customer('1', 'Summit Smiles', 5120, 96),
    customer('2', 'Pinecrest Implants', 4050, 64),
    customer('3', 'Riverside Dental', 1325.5, 33, { contact: null }),
    customer('4', 'Bayview Cosmetic', 1560, 3, { lastReminder: daysAgo(0), reminders: [{ id: 'n1', text: 'Payment reminder sent on today', at: daysAgo(0) }] }),
  ]
  customers.sort((a, b) => b.owed - a.owed)
  return {
    today: TODAY,
    business: 'Northwind Dental',
    currency: 'USD',
    summary: { outstanding: 12055.5, overdue: 12055.5, customers: 4 },
    ageing: [
      { key: 'current', label: 'Not yet due', amount: 0, invoices: 0 },
      { key: 'late_1_30', label: '1–30 days', amount: 1560, invoices: 1 },
      { key: 'late_31_60', label: '31–60 days', amount: 1325.5, invoices: 1 },
      { key: 'late_60_plus', label: '60+ days', amount: 9170, invoices: 2 },
    ],
    chaseFirst: ['1', '2', '3'],
    customers,
    leftOut: [],
    capped: [],
    maxRecords: 1000,
  }
}

export const accountsFixture: AccountsResponse = {
  workspace: { name: 'Northwind Dental', tenantId: 'northwind-dental' },
  apps: [
    { integration: 'hubspot', label: 'HubSpot', description: 'Contacts and reminder notes', account: { id: 'acc-hubspot', status: 'active' } },
    { integration: 'quickbooks', label: 'QuickBooks Online', description: 'Customers and invoices', account: { id: 'acc-qbo', status: 'active' } },
  ],
}

export function stubApi() {
  vi.restoreAllMocks()
  vi.spyOn(api, 'collections').mockImplementation(async () => collectionsFixture())
  vi.spyOn(api, 'accounts').mockResolvedValue(accountsFixture)
  vi.spyOn(api, 'underTheHood').mockResolvedValue({ requests: [] })
  return {
    markReminded: vi
      .spyOn(api, 'markReminded')
      .mockImplementation(async (id: string) => ({ note: { id: `note-${id}`, text: `Payment reminder sent on today for invoice #10${id}`, at: new Date().toISOString() }, lastReminder: new Date().toISOString() })),
  }
}

// user-event puts its own clipboard on navigator: spy on it after setup.
export function setupUser() {
  const user = userEvent.setup()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText')
  return { user, writeText }
}

const seen: { location: string; back: () => void } = { location: '', back: () => {} }
function LocationProbe() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    seen.location = pathname + search
    seen.back = () => navigate(-1)
  })
  return null
}
export const currentLocation = () => seen.location
// The browser's Back button.
export const goBack = () => act(() => seen.back())

export function renderApp(path = '/') {
  const client = makeQueryClient()
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <Providers client={client}>
        <App />
        <LocationProbe />
      </Providers>
    </MemoryRouter>
  )
  return { ...utils, client }
}
