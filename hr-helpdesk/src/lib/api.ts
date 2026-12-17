// Calls to the helpdesk's own server. The browser never calls Truto or the AI,
// and never holds the Truto token or the AI key.
import type { AccountsResponse, Answer, EmployeesResponse, InboxResponse } from './types'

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
    throw new ApiError(0, 'The helpdesk\'s server isn\'t answering. Check that it is still running, then try again.', 'server_down', String(error))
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
  employees: () => call<EmployeesResponse>('GET', '/api/employees'),
  ask: (employeeId: string, question: string) => call<Answer>('POST', '/api/ask', { employeeId, question }),
  inbox: () => call<InboxResponse>('GET', '/api/inbox'),
  linkToken: (integration: string, accountId?: string) =>
    call<{ link_token: string }>('POST', '/api/link-token', accountId ? { integration, integrated_account_id: accountId } : { integration }),
  disconnect: (accountId: string) => call<{ disconnected: string }>('DELETE', `/api/accounts/${encodeURIComponent(accountId)}`),
  demoConnect: (integration: string) => call<{ connected: string }>('POST', '/api/demo/connect', { integration }),
}
