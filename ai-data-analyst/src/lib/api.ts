// The browser talks only to the app's own server. The server holds the Truto
// token and the Anthropic key; no answer from it carries either.

export type App = { integration: string; label: string; description: string }
export type Status = { demo: boolean; free_questions: boolean; apps: App[] }

export type PlainError = { error: string; code?: string; details?: string }

export type Account = {
  id: string
  status: string
  read_at: string | null
  counts: Record<string, number> | null
  truncated: string[]
  error: PlainError | null
}
export type Connection = App & { account: Account | null }

export type Question = { id: string; question: string; needs: string[] }

export type Row = Record<string, string | number | boolean | null>
export type Chart =
  | { type: 'number'; title: string; result_id: string; y: string; value: number | null }
  | { type: 'bar' | 'line'; title: string; result_id: string; x: string; y: string; rows: Row[]; row_count: number }
  | { type: 'table'; title: string; result_id: string; columns: string[]; rows: Row[]; row_count: number }

export type Source = { table: string; label: string; columns: string[]; rows: Row[]; row_count: number }

export type Answer = {
  question: string
  missing: string[]
  text: string
  chart: Chart | null
  sources: Source[]
  unchecked: string[]
  notes: string[]
}

export class ApiError extends Error {
  code: string
  details: string
  constructor(message: string, code = '', details = '') {
    super(message)
    this.code = code
    this.details = details
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch (error) {
    throw new ApiError("The app's server can't be reached. Check that it is running.", 'offline', String(error))
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const e = (data || {}) as PlainError
    throw new ApiError(e.error || `The app's server answered ${response.status}.`, e.code || '', e.details || '')
  }
  return data as T
}

export const api = {
  status: () => call<Status>('/api/status'),
  connections: () => call<{ connections: Connection[] }>('/api/connections').then((r) => r.connections),
  refresh: () => call<{ connections: Connection[] }>('/api/refresh', {}).then((r) => r.connections),
  linkToken: (accountId?: string) => call<{ link_token: string }>('/api/link-token', accountId ? { integrated_account_id: accountId } : {}),
  questions: () => call<{ questions: Question[] }>('/api/questions').then((r) => r.questions),
  ask: (input: { ready_made_id: string } | { question: string }) => call<{ answer: Answer }>('/api/ask', input).then((r) => r.answer),
}
