// Calls to the app's own server. The browser never calls Truto, and never
// holds the API token.
import type { AccountsResponse, Deal, DealsResponse, Meta, PeopleResponse, Person, TodayResponse } from './types'

// A failed call, with the server's plain sentence and, behind "Show details", the raw text.
export class ApiError extends Error {
  status: number
  code: string | null
  details: string | null
  constructor(status: number, message: string, code: string | null = null, details: string | null = null) {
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
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new ApiError(0, 'The app\'s server isn\'t answering. Check that it is still running, then try again.', 'server_down', String(error))
  }
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const d = (data || {}) as { error?: string; code?: string; details?: string }
    throw new ApiError(response.status, d.error || 'Something went wrong. Try again.', d.code || null, d.details || (data ? null : text.slice(0, 500)) || null)
  }
  return data as T
}

export const api = {
  accounts: () => call<AccountsResponse>('GET', '/api/accounts'),
  today: () => call<TodayResponse>('GET', '/api/today'),
  people: () => call<PeopleResponse>('GET', '/api/people'),
  deals: () => call<DealsResponse>('GET', '/api/deals'),
  refresh: () => call<Meta>('POST', '/api/refresh'),
  addContact: (email: string) => call<{ contact: Person; already?: boolean }>('POST', '/api/contacts', { email }),
  addNote: (target: 'contact' | 'deal', id: string, text: string) => call<{ note: { id: string } }>('POST', '/api/notes', { target, id, text }),
  changeStage: (dealId: string, stage: string) => call<{ deal: Deal }>('PATCH', `/api/deals/${encodeURIComponent(dealId)}/stage`, { stage }),
  linkToken: (accountId?: string) => call<{ link_token: string }>('POST', '/api/link-token', accountId ? { integrated_account_id: accountId } : {}),
  disconnect: (accountId: string) => call<{ disconnected: string }>('DELETE', `/api/accounts/${encodeURIComponent(accountId)}`),
  demoConnect: (integration: string) => call<{ connected: string }>('POST', '/api/demo/connect', { integration }),
}
