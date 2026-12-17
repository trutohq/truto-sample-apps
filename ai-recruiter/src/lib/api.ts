// Calls to the app's own server. The browser never calls Truto or Anthropic,
// and never holds the Truto token or the AI key.
import type { AccountsResponse, ApplicationResponse, FullScore, JobResponse, JobsResponse, ScoreRun, SlotsResponse, Stage } from './types'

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

const id = encodeURIComponent

export const api = {
  accounts: () => call<AccountsResponse>('GET', '/api/accounts'),
  jobs: () => call<JobsResponse>('GET', '/api/jobs'),
  job: (jobId: string) => call<JobResponse>('GET', `/api/jobs/${id(jobId)}`),
  saveMustHaves: (jobId: string, mustHaves: string[]) => call<{ mustHaves: string[] }>('PUT', `/api/jobs/${id(jobId)}/must-haves`, { mustHaves }),
  scoreJob: (jobId: string) => call<ScoreRun>('POST', `/api/jobs/${id(jobId)}/score`, {}),
  application: (applicationId: string) => call<ApplicationResponse>('GET', `/api/applications/${id(applicationId)}`),
  scoreOne: (applicationId: string) => call<{ score: FullScore }>('POST', `/api/applications/${id(applicationId)}/score`, {}),
  advance: (applicationId: string, stageId: string) =>
    call<{ stage: Stage; already?: boolean }>('POST', `/api/applications/${id(applicationId)}/advance`, { stageId }),
  // clickId: one per press of Save; a retry of the same press sends the same one.
  addNote: (applicationId: string, text: string, clickId: string) =>
    call<{ added: true }>('POST', `/api/applications/${id(applicationId)}/notes`, { text, clickId }),
  slots: (applicationId: string, body: { interviewers: string[]; minutes: number; timeZone: string }) =>
    call<SlotsResponse>('POST', `/api/applications/${id(applicationId)}/slots`, body),
  linkToken: (accountId?: string) => call<{ link_token: string }>('POST', '/api/link-token', accountId ? { integrated_account_id: accountId } : {}),
  disconnect: (accountId: string) => call<{ disconnected: string }>('DELETE', `/api/accounts/${id(accountId)}`),
  demoConnect: (integration: string) => call<{ connected: string }>('POST', '/api/demo/connect', { integration }),
}
