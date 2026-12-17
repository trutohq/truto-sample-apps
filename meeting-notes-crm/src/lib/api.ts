// Calls to the app's own server. The browser never calls Truto or Claude, and
// never holds the Truto API token or the Anthropic key.
import type { AccountsResponse, ApplyResponse, DemoTranscript, MeetingView, MeetingsResponse } from './types'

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
    throw new ApiError(0, "The app's server isn't answering. Check that it is still running, then try again.", 'server_down', String(error))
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

const meetingPath = (id: string) => `/api/meetings/${encodeURIComponent(id)}`

export const api = {
  accounts: () => call<AccountsResponse>('GET', '/api/accounts'),
  meetings: () => call<MeetingsResponse>('GET', '/api/meetings'),
  meeting: (id: string) => call<MeetingView>('GET', meetingPath(id)),
  saveTranscript: (id: string, text: string, source: 'paste' | 'upload' | 'demo', name?: string) =>
    call<MeetingView>('PUT', `${meetingPath(id)}/transcript`, { text, source, name }),
  pickDeal: (id: string, dealId: string) => call<MeetingView>('PUT', `${meetingPath(id)}/deal`, { dealId }),
  summarize: (id: string) => call<MeetingView>('POST', `${meetingPath(id)}/summary`),
  apply: (id: string, changeIds: string[]) => call<ApplyResponse>('POST', `${meetingPath(id)}/apply`, { changeIds }),
  demoTranscripts: () => call<{ transcripts: DemoTranscript[] }>('GET', '/api/demo/transcripts'),
  linkToken: (accountId?: string) => call<{ link_token: string }>('POST', '/api/link-token', accountId ? { integrated_account_id: accountId } : {}),
  disconnect: (accountId: string) => call<{ disconnected: string }>('DELETE', `/api/accounts/${encodeURIComponent(accountId)}`),
  demoConnect: (integration: string) => call<{ connected: string }>('POST', '/api/demo/connect', { integration }),
}
