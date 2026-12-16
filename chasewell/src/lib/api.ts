// The browser talks only to Chasewell's own server, never to Truto.

export type AccountStatus = 'active' | 'reconnect' | string

export interface AppConnection {
  integration: 'hubspot' | 'quickbooks'
  label: string
  description: string
  account: { id: string; status: AccountStatus } | null
}

export interface AccountsResponse {
  // demo: the server runs on sample data (`npm run demo`), not real accounts.
  workspace: { name: string; tenantId: string; demo?: boolean }
  apps: AppConnection[]
}

export type BucketKey = 'current' | 'late_1_30' | 'late_31_60' | 'late_60_plus'
export type Tone = 'friendly' | 'firm' | 'final'

export interface Invoice {
  id: string
  number: string
  // What it was for, from its QuickBooks lines: "Zirconia crowns (6 units)".
  summary: string | null
  balance: number
  total: number
  issuedDate: string | null
  dueDate: string | null
  // QuickBooks' last update of the invoice (MetaData.LastUpdatedTime).
  updatedAt?: string | null
  // The currency of the invoice's amounts.
  currency: string
  // QuickBooks' exchange rate (home-currency units for one unit of `currency`), when multicurrency is on.
  exchangeRate?: number | null
  // The balance and total in the business's home currency; null when QuickBooks gives no rate.
  homeBalance?: number | null
  homeTotal?: number | null
  daysOverdue: number
  bucket: BucketKey
}

// What a customer owes in one currency.
export interface Balance {
  currency: string
  owed: number
  overdue: number
}

// Open invoices in one currency: their amount in that currency and how many.
export interface CurrencyTotal {
  currency: string
  outstanding: number
  invoices: number
}

export interface ReminderNote {
  id: string
  text: string
  at: string | null
}

export interface Customer {
  id: string
  name: string
  company: string | null
  email: string | null
  phone: string | null
  contact: { id: string; name: string; firstName: string | null; email: string | null; phone: string | null; jobTitle: string | null } | null
  invoices: Invoice[]
  // The customer's own currency, and what it owes in each currency it is billed in.
  currency: string
  balances: Balance[]
  // In the business's home currency: for sorting, shares and the totals.
  owed: number
  overdue: number
  openInvoices: number
  oldestDue: string | null
  daysOverdue: number
  tone: Tone
  score: number
  reminders: ReminderNote[]
  lastReminder: string | null
  // Some of the contact's notes could not be read: lastReminder may be older than the real one, or missing.
  historyUnavailable?: boolean
}

export interface Collections {
  today: string
  business: string
  // The business's home currency, which the totals, ageing and trend are in;
  // null when QuickBooks does not say which it is (every invoice is at another rate).
  currency: string | null
  summary: { outstanding: number; overdue: number; customers: number }
  ageing: { key: BucketKey; label: string; amount: number; invoices: number }[]
  // The outstanding balance a week apart over 8 weeks, today last, estimated
  // from invoice dates; `change` is today against 30 days ago (-0.12 is down 12%).
  trend?: { points: { date: string; amount: number }[]; change: number | null }
  // Open invoices in other currencies that the totals include, converted at QuickBooks' rates.
  otherCurrencies?: CurrencyTotal[]
  // Open invoices the totals leave out: QuickBooks gives no exchange rate for them.
  unconverted?: CurrencyTotal[]
  chaseFirst: string[]
  customers: Customer[]
  // Customers who owe money but share an email with another QuickBooks customer.
  leftOut: { email: string; customers: string[] }[]
  // The lists that stopped at maxRecords, such as "QuickBooks invoices".
  capped: string[]
  maxRecords: number
  // Customers whose reminder history could not be read this time; their data shows without it.
  remindersMissing?: number
  // Every invoice read, paid ones too: 0 means nothing is billed yet.
  invoicesRead?: number
}

export interface McpResult {
  servers: { key: string; integration: string; url: string }[]
  expiresAt: string
  expiresInDays: number
  snippets: { claudeCode: string; cursor: string }
}

// Under the hood: one Truto call, as the server recorded it (secrets hidden there).
export interface TrutoCall {
  method: string
  path: string
  query: Record<string, unknown>
  account: { id: string; app: string | null } | null
  status: number | 'network error'
  ok: boolean
  retry: boolean
  attempt: number
  idempotent: boolean
  ms: number
  records?: number
  more?: boolean
  sample: unknown
}

// The Truto calls behind one /api request.
export interface ApiRequestRecord {
  id: number
  route: string
  at: string
  ms: number
  status: number | null
  calls: TrutoCall[]
}

export class ApiError extends Error {
  status: number
  code?: string
  // The raw answer behind the plain message, shown under "Show details".
  details?: string
  constructor(status: number, message: string, code?: string, details?: string) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Chasewell\'s server is not reachable. Check that it is running.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.error || `The server answered ${response.status}.`, data.code, data.details)
  return data as T
}

export const api = {
  accounts: () => call<AccountsResponse>('GET', '/api/accounts'),
  // The server keeps the collections for 60 s; fresh reads the apps again.
  collections: (fresh = false) => call<Collections>('GET', fresh ? '/api/collections?fresh=1' : '/api/collections'),
  linkToken: (integratedAccountId?: string) =>
    call<{ link_token: string }>('POST', '/api/link-token', integratedAccountId ? { integrated_account_id: integratedAccountId } : {}),
  // Deletes the connected account through Truto; the app's data stays in the app.
  disconnect: (accountId: string) => call<{ disconnected: string }>('DELETE', `/api/accounts/${encodeURIComponent(accountId)}`),
  // `npm run demo` only: puts an app's sample account back (the demo has no Connect UI).
  demoConnect: (integration: string) => call<{ connected: string }>('POST', '/api/demo/connect', { integration }),
  markReminded: (customerId: string) =>
    call<{ note: ReminderNote; lastReminder: string }>('POST', `/api/customers/${encodeURIComponent(customerId)}/reminders`),
  createMcp: () => call<McpResult>('POST', '/api/mcp'),
  deleteMcp: () => call<{ deleted: number }>('DELETE', '/api/mcp'),
  underTheHood: () => call<{ requests: ApiRequestRecord[] }>('GET', '/api/under-the-hood'),
}
